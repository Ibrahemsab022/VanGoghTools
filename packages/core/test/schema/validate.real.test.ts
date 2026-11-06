/***************************************************************************************************
 * @file:           validate.real.test.ts
 * @brief:          Validates our fixtures against the real R22-11 schema, runs only when it's in the cache
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     08:10 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { checkReferences } from '../../src/model/references.js';
import { findSchema, schemaCacheDir } from '../../src/schema/fetch.js';
import { loadSubtypes } from '../../src/schema/subtypes.js';
import { validateAgainstSchema } from '../../src/schema/validate.js';
import { fixture, where } from '../model/helpers.js';


/******************* Setup *******************/

/*we can't ship AUTOSAR's schema, so this only runs after "vgt schema fetch" (or with VGT_CACHE_DIR pointing at one)*/
const dir = schemaCacheDir(process.env, process.platform, homedir());
const xsdPath = findSchema(dir);

/*CI sets VGT_REQUIRE_SCHEMA=1: there a missing schema is a failure, never a quiet skip*/
if ((xsdPath === undefined) && (process.env['VGT_REQUIRE_SCHEMA'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${dir}. The CI "schema fetch" step must run before the tests.`);
}

if (xsdPath === undefined)
{
	console.warn(`[validate.real.test] skipped: no verified R22-11 schema in ${dir}. Run "vgt schema fetch" to enable it.`);
}

const SCHEMA = { xsdPath: xsdPath ?? '', preload: [join(dir, 'xml.xsd')] };
const MODEL_FIXTURES = ['swc-sender-receiver.arxml', 'ecuc-can.arxml', 'split-a.arxml', 'split-b.arxml', 'broken-refs.arxml'];


/******************* Tests *******************/

describe.skipIf(xsdPath === undefined)('validateAgainstSchema - real R22-11 schema', () =>
{
	it('accepts every model fixture (broken-refs is only semantically broken)', async () =>
	{
		expect(await validateAgainstSchema(MODEL_FIXTURES.map(fixture), SCHEMA)).toEqual([]);
	});


	it('accepts the vehicle-speed example (behavior included)', async () =>
	{
		const example = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard'].map((name) =>
			({ name, text: readFileSync(new URL(`../../../../examples/vehicle-speed/${name}.arxml`, import.meta.url), 'utf8') }));

		expect(await validateAgainstSchema(example, SCHEMA)).toEqual([]);
	});


	it('catches an element the schema doesn\'t allow, at the right spot', async () =>
	{
		const file = fixture('swc-sender-receiver.arxml');
		const text = file.text.replace('<CATEGORY>VALUE</CATEGORY>', '<CATEGORY>VALUE</CATEGORY>\n          <BOGUS/>');
		const issues = await validateAgainstSchema([{ name: file.name, text }], SCHEMA);

		expect(issues).toEqual([expect.objectContaining({ file: file.name, ...where(text, '<BOGUS/>') })]);
	});


	it('flags the formatting fixture, which puts an ECUC value straight into ELEMENTS', async () =>
	{
		const file = fixture('formatting-zoo.arxml');
		const issues = await validateAgainstSchema([file], SCHEMA);

		expect(issues).toEqual([expect.objectContaining({ ...where(file.text, '<ECUC-NUMERICAL-PARAM-VALUE>') })]);
	});
}, 60_000);


describe.skipIf(xsdPath === undefined)('exact DEST check - real R22-11 schema', () =>
{
	const subtypes = (xsdPath === undefined) ? new Map<string, Set<string>>() : loadSubtypes(xsdPath);


	it('knows that S/R and C/S interfaces are both port interfaces, but not each other', () =>
	{
		expect(subtypes.get('PORT-INTERFACE')?.has('SENDER-RECEIVER-INTERFACE')).toBe(true);
		expect(subtypes.get('PORT-INTERFACE')?.has('CLIENT-SERVER-INTERFACE')).toBe(true);
		expect(subtypes.get('CLIENT-SERVER-INTERFACE')?.has('SENDER-RECEIVER-INTERFACE')).toBe(false);
	});


	it('turns the wrong DEST in broken-refs into an error, and the valid fixtures stay clean', () =>
	{
		const broken = fixture('broken-refs.arxml');
		const issues = checkReferences(loadModel([broken]).model, subtypes);

		expect(issues.find((issue) => issue.message.includes('DEST="CLIENT-SERVER-INTERFACE"')))
			.toMatchObject({ severity: 'error', ...where(broken.text, '<PROVIDED-INTERFACE-TREF DEST="CLIENT-SERVER-INTERFACE">') });

		for (const name of ['swc-sender-receiver.arxml', 'ecuc-can.arxml'])
		{
			expect(checkReferences(loadModel([fixture(name)]).model, subtypes)).toEqual([]);
		}

		expect(checkReferences(loadModel([fixture('split-a.arxml'), fixture('split-b.arxml')]).model, subtypes)).toEqual([]);
	});
});
