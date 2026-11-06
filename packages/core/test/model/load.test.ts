/***************************************************************************************************
 * @file:           load.test.ts
 * @brief:          Tests for loading ARXML files into the model: root checks, path index, short-name rules
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:15 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { fixture, where } from './helpers.js';


/******************* Helpers *******************/

const ROOT_OPEN = '<AUTOSAR xmlns="http://autosar.org/schema/r4.0">';


/*a tiny ARXML file around some package content*/
function arxml(body: string): string
{
	return `${ROOT_OPEN}<AR-PACKAGES>${body}</AR-PACKAGES></AUTOSAR>`;
}


/******************* Path index *******************/

describe('loadModel - path index', () =>
{
	it('builds absolute short-name paths for every identifiable element (TPS_GST_00169)', () =>
	{
		const { model, issues } = loadModel([fixture('swc-sender-receiver.arxml')]);

		expect(issues).toEqual([]);
		expect(model.byPath.get('/Swcs/SpeedSensor/SpeedOut')?.[0]?.element.name).toBe('P-PORT-PROTOTYPE');
		expect(model.byPath.get('/Interfaces/VehicleSpeed_If/Speed')?.[0]?.element.name).toBe('VARIABLE-DATA-PROTOTYPE');
		expect(model.byPath.has('/DataTypes/uint16')).toBe(true);
	});


	it('merges a package that is split across files (TPS_GST_00417, TPS_GST_00420)', () =>
	{
		const { model, issues } = loadModel([fixture('split-a.arxml'), fixture('split-b.arxml')]);

		expect(issues).toEqual([]);
		expect(model.byPath.get('/Interfaces')?.map((entry) => entry.file.name)).toEqual(['split-a.arxml', 'split-b.arxml']);
		expect(model.byPath.has('/Interfaces/Gear_If')).toBe(true);
		expect(model.byPath.has('/Interfaces/Rpm_If')).toBe(true);
	});
});


/******************* Short-name rules *******************/

describe('loadModel - short-name uniqueness', () =>
{
	it('flags names that differ only in case (constr_2508, TPS_GST_00021)', () =>
	{
		const file = fixture('broken-refs.arxml');
		const { issues } = loadModel([file]);

		expect(issues).toEqual([expect.objectContaining({
			severity: 'error',
			file: 'broken-refs.arxml',
			...where(file.text, '<P-PORT-PROTOTYPE>', 1),
			message: expect.stringContaining('constr_2508') as unknown,
		})]);
	});


	it('flags an exact duplicate in the same file (constr_2508)', () =>
	{
		const text = arxml('<AR-PACKAGE><SHORT-NAME>P</SHORT-NAME><ELEMENTS>'
			+ '<IMPLEMENTATION-DATA-TYPE><SHORT-NAME>T</SHORT-NAME></IMPLEMENTATION-DATA-TYPE>'
			+ '<IMPLEMENTATION-DATA-TYPE><SHORT-NAME>T</SHORT-NAME></IMPLEMENTATION-DATA-TYPE>'
			+ '</ELEMENTS></AR-PACKAGE>');

		const { issues } = loadModel([{ name: 'dup.arxml', text }]);

		expect(issues).toHaveLength(1);
		expect(issues[0]).toMatchObject({ severity: 'error', ...where(text, '<IMPLEMENTATION-DATA-TYPE>', 1) });
		expect(issues[0]?.message).toContain('used twice');
	});


	it('only warns when a non-package element repeats across files (constr_2525)', () =>
	{
		const text = arxml('<AR-PACKAGE><SHORT-NAME>P</SHORT-NAME><ELEMENTS>'
			+ '<IMPLEMENTATION-DATA-TYPE><SHORT-NAME>T</SHORT-NAME></IMPLEMENTATION-DATA-TYPE>'
			+ '</ELEMENTS></AR-PACKAGE>');

		const { issues } = loadModel([{ name: 'one.arxml', text }, { name: 'two.arxml', text }]);

		expect(issues).toHaveLength(1);
		expect(issues[0]).toMatchObject({ severity: 'warning', file: 'two.arxml' });
		expect(issues[0]?.message).toContain('constr_2525');
	});
});


/******************* Root checks *******************/

describe('loadModel - root element', () =>
{
	it('rejects a root that is not <AUTOSAR>', () =>
	{
		const { issues } = loadModel([{ name: 'x.arxml', text: '<FOO/>' }]);

		expect(issues[0]?.message).toContain('<AUTOSAR>');
	});


	it('rejects a missing or prefixed AUTOSAR namespace (TPS_ASR_00017)', () =>
	{
		const missing = loadModel([{ name: 'a.arxml', text: '<AUTOSAR/>' }]).issues;
		const prefixed = loadModel([{ name: 'b.arxml', text: '<AR:AUTOSAR xmlns:AR="http://autosar.org/schema/r4.0"/>' }]).issues;

		expect(missing[0]?.message).toContain('TPS_ASR_00017');
		expect(prefixed[0]?.message).toContain('TPS_ASR_00017');
	});


	it('rejects a namespace other than R22-11\'s r4.0 (TPS_ASR_00011)', () =>
	{
		const { issues } = loadModel([{ name: 'x.arxml', text: '<AUTOSAR xmlns="http://autosar.org/3.1.4"/>' }]);

		expect(issues[0]?.message).toContain('TPS_ASR_00011');
	});
});


/******************* Robustness *******************/

describe('loadModel - keeps going', () =>
{
	it('turns a parse error into an issue and still loads the other files', () =>
	{
		const { model, issues } = loadModel([{ name: 'bad.arxml', text: '<AUTOSAR>\n  <A>\n</AUTOSAR>' }, fixture('swc-sender-receiver.arxml')]);

		expect(issues).toEqual([expect.objectContaining({ severity: 'error', file: 'bad.arxml', line: 3, column: 1 })]);
		expect(issues[0]?.message).not.toMatch(/^Line/);
		expect(model.byPath.has('/Swcs/SpeedSensor')).toBe(true);
	});
});
