/***************************************************************************************************
 * @file:           validate.test.ts
 * @brief:          Tests for turning XSD validation errors into issues, against our own tiny test schema
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:15 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { validateAgainstSchema } from '../../src/schema/validate.js';
import { where } from '../model/helpers.js';


/******************* Helpers *******************/

const MINI = {
	xsdPath: fileURLToPath(new URL('../fixtures/schema/mini.xsd', import.meta.url)),
	preload: [fileURLToPath(new URL('../fixtures/schema/mini-xml.xsd', import.meta.url))],
};


/*a small document for the mini schema, body goes inside AR-PACKAGES*/
function doc(body: string): string
{
	return `<?xml version="1.0" encoding="UTF-8"?>\n<AUTOSAR xmlns="http://autosar.org/schema/r4.0" xml:lang="en">\n  <AR-PACKAGES>\n${body}  </AR-PACKAGES>\n</AUTOSAR>\n`;
}


const VALID = doc('    <AR-PACKAGE>\n      <SHORT-NAME>Good</SHORT-NAME>\n      <ELEMENTS>\n        <T01>x</T01>\n      </ELEMENTS>\n    </AR-PACKAGE>\n');


/******************* Tests *******************/

describe('validateAgainstSchema', () =>
{
	it('finds nothing wrong in a valid file (and uses the preloaded import)', async () =>
	{
		expect(await validateAgainstSchema([{ name: 'ok.arxml', text: VALID }], MINI)).toEqual([]);
	});


	it('points an unexpected element at its start tag and drops the namespace noise', async () =>
	{
		const text = VALID.replace('<SHORT-NAME>Good</SHORT-NAME>', '<SHORT-NAME>Good</SHORT-NAME>\n      <BOGUS/>');
		const issues = await validateAgainstSchema([{ name: 'bad.arxml', text }], MINI);

		expect(issues).toEqual([expect.objectContaining({ severity: 'error', file: 'bad.arxml', ...where(text, '<BOGUS/>') })]);
		expect(issues[0]?.message).toContain('BOGUS');
		expect(issues[0]?.message).not.toContain('{http');
		expect(issues[0]?.message).toContain('(R22-11 schema AUTOSAR_00051.xsd)');
	});


	it('reports a SHORT-NAME that breaks the pattern at the SHORT-NAME tag', async () =>
	{
		const text = VALID.replace('<SHORT-NAME>Good</SHORT-NAME>', '<SHORT-NAME>Not Good</SHORT-NAME>');
		const issues = await validateAgainstSchema([{ name: 'name.arxml', text }], MINI);

		expect(issues).toEqual([expect.objectContaining({ file: 'name.arxml', ...where(text, '<SHORT-NAME>') })]);
		expect(issues[0]?.message).toContain('Not Good');
	});


	it('validates several files in one go and keeps each error with its file', async () =>
	{
		const bad = VALID.replace('<T01>x</T01>', '<T01>x</T01>\n        <ZZZ/>');
		const issues = await validateAgainstSchema([
			{ name: 'a.arxml', text: VALID },
			{ name: 'b.arxml', text: bad },
			{ name: 'c.arxml', text: VALID },
		], MINI);

		/*the "b.arxml fails to validate" summary line is gone, only the real error is left*/
		expect(issues.map((issue) => issue.file)).toEqual(['b.arxml']);
		expect(issues[0]).toMatchObject(where(bad, '<ZZZ/>'));
	});


	it('shortens a long "expected one of" list without claiming a count', async () =>
	{
		const text = VALID.replace('<T01>x</T01>', '<NOPE/>');
		const [issue] = await validateAgainstSchema([{ name: 'list.arxml', text }], MINI);

		/*libxml2 silently stops listing after 10 names, so the real total is unknown and we don't print one*/
		expect(issue?.message).toContain('Expected is one of: T01, T02, T03, T04, T05, T06, T07, T08, ... and more.');
		expect(issue?.message).not.toContain('T09');
	});


	it('explains a schema file that can\'t be read instead of crashing', async () =>
	{
		await expect(validateAgainstSchema([{ name: 'x.arxml', text: VALID }], { xsdPath: '/nope/AUTOSAR_00051.xsd', preload: [] }))
			.rejects.toThrow(/can't read the schema[\s\S]*vgt schema fetch/);
	});
});
