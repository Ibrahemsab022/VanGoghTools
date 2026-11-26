/***************************************************************************************************
 * @file:           validate.real.test.ts
 * @brief:          Validates our fixtures against the real R22-11 schema, runs only when it's in the cache
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:14 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { checkBehaviors } from '../../src/model/behavior.js';
import { checkReferences } from '../../src/model/references.js';
import { findSchema, schemaCacheDir } from '../../src/schema/fetch.js';
import { loadSchemaIndex, type SchemaIndex } from '../../src/schema/order.js';
import { loadSubtypes } from '../../src/schema/subtypes.js';
import { validateAgainstSchema } from '../../src/schema/validate.js';
import { insertElement, removeElement } from '../../src/xml/edit.js';
import { parseXml } from '../../src/xml/parse.js';
import { childElements, findChild, serializeXml } from '../../src/xml/serialize.js';
import type { XmlElement } from '../../src/xml/types.js';
import { definitionFiles } from '../defs/helpers.js';
import { at, fixture, where } from '../model/helpers.js';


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
const MODEL_FIXTURES = ['swc-sender-receiver.arxml', 'ecuc-can.arxml', 'split-a.arxml', 'split-b.arxml', 'broken-refs.arxml', 'mapping.arxml', 'ecuc-values.arxml'];

const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard'].map((name) =>
	({ name, text: readFileSync(new URL(`../../../../examples/vehicle-speed/${name}.arxml`, import.meta.url), 'utf8') }));


/******************* Tests *******************/

describe.skipIf(xsdPath === undefined)('validateAgainstSchema - real R22-11 schema', () =>
{
	it('accepts every model fixture (broken-refs is only semantically broken)', async () =>
	{
		expect(await validateAgainstSchema(MODEL_FIXTURES.map(fixture), SCHEMA)).toEqual([]);
	});


	it('accepts our own ECUC definitions (packages/core/defs/R22-11)', async () =>
	{
		expect(await validateAgainstSchema(definitionFiles(), SCHEMA)).toEqual([]);
	});


	it('accepts the vehicle-speed example (behavior included)', async () =>
	{
		expect(await validateAgainstSchema(EXAMPLE, SCHEMA)).toEqual([]);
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


describe.skipIf(xsdPath === undefined)('editing - real R22-11 schema, on copies of the vehicle-speed example', () =>
{
	let schema: SchemaIndex;
	let subtypes: Map<string, Set<string>>;

	/*about half a second, once for the whole block (and never when it's skipped)*/
	beforeAll(() =>
	{
		schema = loadSchemaIndex(xsdPath ?? '');
		subtypes = loadSubtypes(xsdPath ?? '');
	});
	const SWC = ['AR-PACKAGES', 'AR-PACKAGE', 'ELEMENTS', 'APPLICATION-SW-COMPONENT-TYPE'];
	const RUNNABLES = [...SWC, 'INTERNAL-BEHAVIORS', 'SWC-INTERNAL-BEHAVIOR', 'RUNNABLES'];

	/*edits one example file, then checks the whole example: real XSD, load, references and behavior rules*/
	async function edited(name: string, edit: (doc: ReturnType<typeof parseXml>) => void): Promise<{ before: string; after: string }>
	{
		const before = EXAMPLE.find((file) => file.name === name)?.text ?? '';
		const doc = parseXml(before);
		edit(doc);

		const after = serializeXml(doc);
		const files = EXAMPLE.map((file) => ((file.name === name) ? { name, text: after } : file));
		const { model, issues } = loadModel(files);

		expect(await validateAgainstSchema(files, SCHEMA)).toEqual([]);
		expect([...issues, ...checkReferences(model, subtypes), ...checkBehaviors(model)]).toEqual([]);

		return { before, after };
	}

	/*the original with text put in right after anchor, by slicing: proves nothing else moved*/
	function insertedAfter(source: string, anchor: string, text: string): string
	{
		const index = source.lastIndexOf(anchor);

		expect(index).toBeGreaterThanOrEqual(0);
		return source.slice(0, index + anchor.length) + text + source.slice(index + anchor.length);
	}


	it('ranks RUNNABLE-ENTITY\'s children in the real inheritance order', () =>
	{
		const ranks = schema.modelAt(['AUTOSAR', 'AR-PACKAGES', 'AR-PACKAGE', 'ELEMENTS', 'APPLICATION-SW-COMPONENT-TYPE',
			'INTERNAL-BEHAVIORS', 'SWC-INTERNAL-BEHAVIOR', 'RUNNABLES', 'RUNNABLE-ENTITY']).ranks;
		const order = ['SHORT-NAME', 'CATEGORY', 'MINIMUM-START-INTERVAL', 'CAN-BE-INVOKED-CONCURRENTLY', 'DATA-READ-ACCESSS', 'DATA-SEND-POINTS', 'SYMBOL'];

		expect(order.map((tag) => ranks.get(tag) ?? -1)).toEqual(order.map((tag) => ranks.get(tag) ?? -1).sort((a, b) => a - b));
		expect(order.every((tag) => ranks.has(tag))).toBe(true);
	});


	it('adds an R-port next to the P-port, only the new lines appear', async () =>
	{
		const { before, after } = await edited('SpeedSensor', (doc) => insertElement(doc, at(doc, ...SWC, 'PORTS'), {
			name: 'R-PORT-PROTOTYPE',
			children: [
				{ name: 'REQUIRED-INTERFACE-TREF', attributes: { DEST: 'SENDER-RECEIVER-INTERFACE' }, text: '/Interfaces/VehicleSpeed_If' },
				{ name: 'SHORT-NAME', text: 'SpeedLoop' },
			],
		}, schema));

		expect(after).toBe(insertedAfter(before, '</P-PORT-PROTOTYPE>', [
			'',
			'            <R-PORT-PROTOTYPE>',
			'              <SHORT-NAME>SpeedLoop</SHORT-NAME>',
			'              <REQUIRED-INTERFACE-TREF DEST="SENDER-RECEIVER-INTERFACE">/Interfaces/VehicleSpeed_If</REQUIRED-INTERFACE-TREF>',
			'            </R-PORT-PROTOTYPE>',
		].join('\n')));
	});


	it('adds a runnable with a data read access, children given in any order', async () =>
	{
		const { before, after } = await edited('Dashboard', (doc) => insertElement(doc, at(doc, ...RUNNABLES), {
			name: 'RUNNABLE-ENTITY',
			children: [
				{ name: 'SYMBOL', text: 'Dashboard_Check' },
				{
					name: 'DATA-READ-ACCESSS',
					children: [{
						name: 'VARIABLE-ACCESS',
						children: [
							{
								name: 'ACCESSED-VARIABLE',
								children: [{
									name: 'AUTOSAR-VARIABLE-IREF',
									children: [
										{ name: 'TARGET-DATA-PROTOTYPE-REF', attributes: { DEST: 'VARIABLE-DATA-PROTOTYPE' }, text: '/Interfaces/VehicleSpeed_If/Speed' },
										{ name: 'PORT-PROTOTYPE-REF', attributes: { DEST: 'R-PORT-PROTOTYPE' }, text: '/Swcs/Dashboard/SpeedIn' },
									],
								}],
							},
							{ name: 'SHORT-NAME', text: 'Read_Speed' },
						],
					}],
				},
				{ name: 'CAN-BE-INVOKED-CONCURRENTLY', text: 'false' },
				{ name: 'MINIMUM-START-INTERVAL', text: '0' },
				{ name: 'SHORT-NAME', text: 'Dashboard_Check' },
			],
		}, schema));

		expect(after).toBe(insertedAfter(before, '</RUNNABLE-ENTITY>', [
			'',
			'                <RUNNABLE-ENTITY>',
			'                  <SHORT-NAME>Dashboard_Check</SHORT-NAME>',
			'                  <MINIMUM-START-INTERVAL>0</MINIMUM-START-INTERVAL>',
			'                  <CAN-BE-INVOKED-CONCURRENTLY>false</CAN-BE-INVOKED-CONCURRENTLY>',
			'                  <DATA-READ-ACCESSS>',
			'                    <VARIABLE-ACCESS>',
			'                      <SHORT-NAME>Read_Speed</SHORT-NAME>',
			'                      <ACCESSED-VARIABLE>',
			'                        <AUTOSAR-VARIABLE-IREF>',
			'                          <PORT-PROTOTYPE-REF DEST="R-PORT-PROTOTYPE">/Swcs/Dashboard/SpeedIn</PORT-PROTOTYPE-REF>',
			'                          <TARGET-DATA-PROTOTYPE-REF DEST="VARIABLE-DATA-PROTOTYPE">/Interfaces/VehicleSpeed_If/Speed</TARGET-DATA-PROTOTYPE-REF>',
			'                        </AUTOSAR-VARIABLE-IREF>',
			'                      </ACCESSED-VARIABLE>',
			'                    </VARIABLE-ACCESS>',
			'                  </DATA-READ-ACCESSS>',
			'                  <SYMBOL>Dashboard_Check</SYMBOL>',
			'                </RUNNABLE-ENTITY>',
		].join('\n')));
	});


	it('puts a CATEGORY right after the SHORT-NAME of a new data type', async () =>
	{
		const { before, after } = await edited('DataTypes', (doc) =>
		{
			const added = insertElement(doc, at(doc, 'AR-PACKAGES', 'AR-PACKAGE', 'ELEMENTS'),
				{ name: 'IMPLEMENTATION-DATA-TYPE', children: [{ name: 'SHORT-NAME', text: 'uint32' }] }, schema);
			insertElement(doc, added, { name: 'CATEGORY', text: 'VALUE' }, schema);
		});

		expect(after).toBe(insertedAfter(before, '</IMPLEMENTATION-DATA-TYPE>', [
			'',
			'        <IMPLEMENTATION-DATA-TYPE>',
			'          <SHORT-NAME>uint32</SHORT-NAME>',
			'          <CATEGORY>VALUE</CATEGORY>',
			'        </IMPLEMENTATION-DATA-TYPE>',
		].join('\n')));
	});


	it('removes the only port and its send point, and the emptied PORTS / DATA-SEND-POINTS go too', async () =>
	{
		const { before, after } = await edited('SpeedSensor', (doc) =>
		{
			/*the second runnable, SpeedSensor_Run, is the one sending through the port*/
			const runnable = childElements(at(doc, ...RUNNABLES))[1] as XmlElement;
			const send = findChild(findChild(runnable, 'DATA-SEND-POINTS') as XmlElement, 'VARIABLE-ACCESS') as XmlElement;

			removeElement(doc, at(doc, ...SWC, 'PORTS', 'P-PORT-PROTOTYPE'), schema);
			removeElement(doc, send, schema);
		});

		const ports = before.slice(before.indexOf('\n          <PORTS>'), before.indexOf('</PORTS>') + '</PORTS>'.length);
		const sends = before.slice(before.indexOf('\n                  <DATA-SEND-POINTS>'), before.indexOf('</DATA-SEND-POINTS>') + '</DATA-SEND-POINTS>'.length);

		expect(after).toBe(before.replace(ports, '').replace(sends, ''));
	});
}, 60_000);
