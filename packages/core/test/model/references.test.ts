/***************************************************************************************************
 * @file:           references.test.ts
 * @brief:          Tests for reference checking: dangling, wrong case, relative and wrong DEST references
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:34 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { checkReferences } from '../../src/model/references.js';
import { fixture, where } from './helpers.js';


/******************* Clean models *******************/

describe('checkReferences - clean models', () =>
{
	it('finds nothing wrong in a model whose references all resolve', () =>
	{
		expect(checkReferences(loadModel([fixture('swc-sender-receiver.arxml')]).model)).toEqual([]);
	});


	it('resolves references that point into another file', () =>
	{
		expect(checkReferences(loadModel([fixture('split-a.arxml'), fixture('split-b.arxml')]).model)).toEqual([]);
	});


	it('leaves ECUC DEFINITION-REFs alone, the standard definitions aren\'t loaded', () =>
	{
		expect(checkReferences(loadModel([fixture('ecuc-can.arxml')]).model)).toEqual([]);
	});
});


/******************* Broken references *******************/

describe('checkReferences - broken references', () =>
{
	const file = fixture('broken-refs.arxml');
	const issues = checkReferences(loadModel([file]).model);


	/*finds the issue reported at the given snippet, fails the test if there isn't exactly one*/
	function issueAt(snippet: string, nth = 0): (typeof issues)[number]
	{
		const { line, column } = where(file.text, snippet, nth);
		const found = issues.filter((issue) => (issue.line === line) && (issue.column === column));

		expect(found).toHaveLength(1);

		const [issue] = found;

		if (issue === undefined)
		{
			throw new Error(`no issue at ${snippet}`);
		}

		return issue;
	}


	it('reports exactly the four planted reference problems', () =>
	{
		expect(issues).toHaveLength(4);
	});


	it('flags a reference to a path that doesn\'t exist (TPS_GST_00169)', () =>
	{
		const issue = issueAt('<TYPE-TREF DEST="IMPLEMENTATION-DATA-TYPE">/DataTypes/uint32');

		expect(issue.severity).toBe('error');
		expect(issue.message).toContain('/DataTypes/uint32');
		expect(issue.message).toContain('TPS_GST_00169');
	});


	it('suggests the right spelling when only the case is wrong (TPS_GST_00167)', () =>
	{
		const issue = issueAt('<TYPE-TREF DEST="IMPLEMENTATION-DATA-TYPE">/datatypes/UINT16');

		expect(issue.severity).toBe('error');
		expect(issue.message).toContain('did you mean "/DataTypes/uint16"');
		expect(issue.message).toContain('TPS_GST_00167');
	});


	it('warns that relative references aren\'t supported yet (TPS_GST_00170)', () =>
	{
		const issue = issueAt('<TYPE-TREF BASE="DT"');

		expect(issue.severity).toBe('warning');
		expect(issue.message).toContain('TPS_GST_00170');
	});


	it('warns when DEST doesn\'t match the target type (TPS_GST_00173)', () =>
	{
		const issue = issueAt('<PROVIDED-INTERFACE-TREF DEST="CLIENT-SERVER-INTERFACE">');

		expect(issue.severity).toBe('warning');
		expect(issue.message).toContain('SENDER-RECEIVER-INTERFACE');
		expect(issue.message).toContain('TPS_GST_00173');
	});
});


/******************* With the schema's subtype table *******************/

describe('checkReferences - with a subtype table (exact DEST check)', () =>
{
	/*hand-made, shaped like what readSubtypes() gets from the real schema*/
	const SUBTYPES = new Map([
		['PORT-INTERFACE', new Set(['CLIENT-SERVER-INTERFACE', 'PORT-INTERFACE', 'SENDER-RECEIVER-INTERFACE'])],
		['CLIENT-SERVER-INTERFACE', new Set(['CLIENT-SERVER-INTERFACE'])],
		['SENDER-RECEIVER-INTERFACE', new Set(['SENDER-RECEIVER-INTERFACE'])],
		['IMPLEMENTATION-DATA-TYPE', new Set(['IMPLEMENTATION-DATA-TYPE'])],
	]);


	/*one SWC port pointing at an S/R interface, with whatever DEST the test wants*/
	function portWithDest(dest: string): { name: string; text: string }
	{
		return {
			name: 'dest.arxml',
			text: '<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES><AR-PACKAGE><SHORT-NAME>P</SHORT-NAME><ELEMENTS>'
				+ '<SENDER-RECEIVER-INTERFACE><SHORT-NAME>If</SHORT-NAME></SENDER-RECEIVER-INTERFACE>'
				+ '<APPLICATION-SW-COMPONENT-TYPE><SHORT-NAME>Swc</SHORT-NAME><PORTS><P-PORT-PROTOTYPE><SHORT-NAME>Out</SHORT-NAME>'
				+ `<PROVIDED-INTERFACE-TREF DEST="${dest}">/P/If</PROVIDED-INTERFACE-TREF>`
				+ '</P-PORT-PROTOTYPE></PORTS></APPLICATION-SW-COMPONENT-TYPE></ELEMENTS></AR-PACKAGE></AR-PACKAGES></AUTOSAR>',
		};
	}


	it('turns a wrong-type DEST into an error with a suggestion (TPS_GST_00173)', () =>
	{
		const file = fixture('broken-refs.arxml');
		const issues = checkReferences(loadModel([file]).model, SUBTYPES);
		const destIssue = issues.find((issue) => issue.message.includes('DEST="CLIENT-SERVER-INTERFACE"'));

		expect(destIssue).toMatchObject({ severity: 'error', ...where(file.text, '<PROVIDED-INTERFACE-TREF DEST="CLIENT-SERVER-INTERFACE">') });
		expect(destIssue?.message).toContain('isn\'t a CLIENT-SERVER-INTERFACE');
		expect(destIssue?.message).toContain('TPS_GST_00173');
		expect(destIssue?.message).toContain('Did you mean DEST="SENDER-RECEIVER-INTERFACE"?');
	});


	it('accepts an abstract base class as DEST, which used to be a false warning', () =>
	{
		const file = portWithDest('PORT-INTERFACE');

		expect(checkReferences(loadModel([file]).model)).toHaveLength(1);
		expect(checkReferences(loadModel([file]).model, SUBTYPES)).toEqual([]);
	});


	it('accepts the exact type', () =>
	{
		expect(checkReferences(loadModel([portWithDest('SENDER-RECEIVER-INTERFACE')]).model, SUBTYPES)).toEqual([]);
	});


	it('falls back to the warning for a DEST the table doesn\'t know', () =>
	{
		const [issue] = checkReferences(loadModel([portWithDest('SOME-FREE-TEXT-DEST')]).model, SUBTYPES);

		expect(issue?.severity).toBe('warning');
		expect(issue?.message).toContain('TPS_GST_00173');
	});
});
