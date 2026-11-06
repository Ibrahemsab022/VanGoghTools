/***************************************************************************************************
 * @file:           validate.real.test.ts
 * @brief:          Validates our fixtures against the real R22-11 schema, runs only when it's in the cache
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:11 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { findSchema, schemaCacheDir } from '../../src/schema/fetch.js';
import { validateAgainstSchema } from '../../src/schema/validate.js';
import { fixture, where } from '../model/helpers.js';


/******************* Setup *******************/

/*we can't ship AUTOSAR's schema, so this only runs after "vgt schema fetch" (or with VGT_CACHE_DIR pointing at one)*/
const dir = schemaCacheDir(process.env, process.platform, homedir());
const xsdPath = findSchema(dir);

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
