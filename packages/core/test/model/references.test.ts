/***************************************************************************************************
 * @file:           references.test.ts
 * @brief:          Tests for reference checking: dangling, wrong case, relative and wrong DEST references
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:11 PM, Friday, November 6, 2026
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
