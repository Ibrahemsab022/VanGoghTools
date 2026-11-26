/***************************************************************************************************
 * @file:           contract.test.ts
 * @brief:          Tests for the RTE contract-phase generator: golden files, determinism, explained refusals
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     07:08 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { generateContract } from '../../src/generate/contract.js';
import { VERSION } from '../../src/index.js';
import { where } from '../model/helpers.js';


/******************* Helpers *******************/

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const NAMES = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml', 'Composition.arxml', 'Network.arxml'];
const EXAMPLE = NAMES.map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));

/*the example with one file changed by a text replacement*/
function withChange(name: string, from: string, to: string): { name: string; text: string }[]
{
	return EXAMPLE.map((file) =>
	{
		if (file.name !== name)
		{
			return file;
		}

		expect(file.text).toContain(from);
		return { name, text: file.text.replace(from, to) };
	});
}

/*an extra data type file, for the typedef tests*/
function withTypes(types: string): { name: string; text: string }[]
{
	const text = `<?xml version="1.0" encoding="UTF-8"?>
<AUTOSAR xmlns="http://autosar.org/schema/r4.0">
  <AR-PACKAGES>
    <AR-PACKAGE>
      <SHORT-NAME>Extra</SHORT-NAME>
      <ELEMENTS>
${types}
      </ELEMENTS>
    </AR-PACKAGE>
  </AR-PACKAGES>
</AUTOSAR>
`;

	return [...EXAMPLE, { name: 'Extra.arxml', text }];
}

function redefinition(name: string, target: string): string
{
	return `        <IMPLEMENTATION-DATA-TYPE>
          <SHORT-NAME>${name}</SHORT-NAME>
          <CATEGORY>TYPE_REFERENCE</CATEGORY>
          <SW-DATA-DEF-PROPS>
            <SW-DATA-DEF-PROPS-VARIANTS>
              <SW-DATA-DEF-PROPS-CONDITIONAL>
                <IMPLEMENTATION-DATA-TYPE-REF DEST="IMPLEMENTATION-DATA-TYPE">${target}</IMPLEMENTATION-DATA-TYPE-REF>
              </SW-DATA-DEF-PROPS-CONDITIONAL>
            </SW-DATA-DEF-PROPS-VARIANTS>
          </SW-DATA-DEF-PROPS>
        </IMPLEMENTATION-DATA-TYPE>`;
}

function rteType(inputs: { name: string; text: string }[]): string
{
	return generateContract(inputs, VERSION).files.find((file) => file.name === 'Rte_Type.h')?.text ?? '';
}


/******************* Tests *******************/

describe('generateContract on the vehicle-speed example', () =>
{
	it('generates exactly the committed headers in examples/vehicle-speed/gen', () =>
	{
		const result = generateContract(EXAMPLE, VERSION);
		const golden = readdirSync(new URL('gen/', EXAMPLE_URL)).sort();

		expect(result.issues).toEqual([]);
		expect(result.files.map((file) => file.name)).toEqual(golden);

		for (const file of result.files)
		{
			expect(file.text, file.name).toBe(readFileSync(new URL(`gen/${file.name}`, EXAMPLE_URL), 'utf8'));
		}
	});


	it('is byte-identical every time, whatever order the files come in (rule 11)', () =>
	{
		const once = generateContract(EXAMPLE, VERSION);

		expect(generateContract(EXAMPLE, VERSION)).toEqual(once);
		expect(generateContract([...EXAMPLE].reverse(), VERSION)).toEqual(once);
		expect(once.files.every((file) => !file.text.includes('\r') && !/\d{2}-\d{2}-\d{4}/.test(file.text))).toBe(true);
	});


	it('writes one application header per atomic SWC and none for the composition [SWS_Rte_01000]', () =>
	{
		const names = generateContract(EXAMPLE, VERSION).files.map((file) => file.name);

		expect(names).toEqual(expect.arrayContaining(['Rte_SpeedSensor.h', 'Rte_Dashboard.h', 'Rte_SpeedSensor_Type.h', 'SpeedSensor_MemMap.h']));
		expect(names.some((name) => name.includes('VehicleSpeed'))).toBe(false);
	});
});


describe('generateContract refusals', () =>
{
	it('refuses a model with check errors and passes those errors on', () =>
	{
		const result = generateContract(withChange('SpeedSensor.arxml', '<SYMBOL>SpeedSensor_Run</SYMBOL>', ''), VERSION);

		expect(result.files).toEqual([]);
		expect(result.issues).toEqual([expect.objectContaining({ file: 'SpeedSensor.arxml', message: expect.stringContaining('[constr_1936]') })]);
	});


	it('explains a data type it can\'t turn into C yet [SWS_Rte_07104, SWS_Rte_07109]', () =>
	{
		const inputs = withChange('DataTypes.arxml', '<SHORT-NAME>uint16</SHORT-NAME>', '<SHORT-NAME>Speed_Raw</SHORT-NAME>');
		const text = inputs.find((file) => file.name === 'DataTypes.arxml')?.text ?? '';
		const result = generateContract(inputs.map((file) => ({ ...file, text: file.text.replaceAll('/DataTypes/uint16', '/DataTypes/Speed_Raw') })), VERSION);

		expect(result.files).toEqual([]);
		expect(result.issues).toEqual([expect.objectContaining({
			file: 'DataTypes.arxml',
			...where(text, '<IMPLEMENTATION-DATA-TYPE>'),
			message: expect.stringContaining('"/DataTypes/Speed_Raw" has CATEGORY VALUE, and VanGoghTools can only generate C types for data types named like a platform type'),
		})]);
	});


	it('explains implicit accesses, only explicit Rte_Write / Rte_Read are generated so far', () =>
	{
		const inputs = withChange('SpeedSensor.arxml', 'DATA-SEND-POINTS>', 'DATA-WRITE-ACCESSS>');
		const result = generateContract(inputs.map((file) => ((file.name === 'SpeedSensor.arxml') ? { ...file, text: file.text.replace('</DATA-SEND-POINTS>', '</DATA-WRITE-ACCESSS>') } : file)), VERSION);

		expect(result.files).toEqual([]);
		expect(result.issues).toEqual([expect.objectContaining({
			file: 'SpeedSensor.arxml',
			message: '"Send_Speed" of "SpeedSensor_Run" is an implicit or by-value access, and VanGoghTools only generates the explicit Rte_Write (--sends) and Rte_Read (--receives) APIs so far.',
		})]);
	});
});


describe('Rte_Type.h typedefs', () =>
{
	it('puts a redefined type before the types redefining it, whatever the file order [SWS_Rte_07109]', () =>
	{
		const text = rteType(withTypes([redefinition('A_T', '/Extra/B_T'), redefinition('B_T', '/DataTypes/uint16')].join('\n')));

		/*sorted by path: /DataTypes/VehicleSpeed_T, then /Extra/A_T, which pulls in /Extra/B_T first*/
		expect(text).toContain('typedef uint16 VehicleSpeed_T;\ntypedef uint16 B_T;\ntypedef B_T A_T;\n');
	});


	it('rejects a type that redefines itself, and a TYPE_REFERENCE without a target', () =>
	{
		const loop = generateContract(withTypes([redefinition('A_T', '/Extra/B_T'), redefinition('B_T', '/Extra/A_T')].join('\n')), VERSION);

		expect(loop.files).toEqual([]);
		expect(loop.issues[0]?.message).toContain('ends up redefining itself (/Extra/A_T → /Extra/B_T)');

		const bare = generateContract(withTypes('        <IMPLEMENTATION-DATA-TYPE>\n          <SHORT-NAME>C_T</SHORT-NAME>\n          <CATEGORY>TYPE_REFERENCE</CATEGORY>\n        </IMPLEMENTATION-DATA-TYPE>'), VERSION);

		expect(bare.issues).toEqual([expect.objectContaining({ file: 'Extra.arxml', message: expect.stringContaining('[TPS_SWCT_01442]') })]);
	});


	it('writes a typedef once for the same name and target, and rejects the same name for two types [SWS_Rte_07167, SWS_Rte_06719]', () =>
	{
		const twin = rteType(withTypes(redefinition('VehicleSpeed_T', '/DataTypes/uint16')));

		expect(twin.match(/typedef uint16 VehicleSpeed_T;/g)).toHaveLength(1);

		const clash = generateContract(withTypes(redefinition('VehicleSpeed_T', '/Extra/Byte_T') + '\n' + redefinition('Byte_T', '/DataTypes/uint16')), VERSION);

		expect(clash.issues[0]?.message).toContain('[SWS_Rte_06719]');
	});
});
