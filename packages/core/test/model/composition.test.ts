/***************************************************************************************************
 * @file:           composition.test.ts
 * @brief:          Tests for reading compositions and checking their prototypes and assembly connectors
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     01:48 PM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { checkCompositions, readCompositions } from '../../src/model/composition.js';
import { loadModel } from '../../src/model/load.js';
import { checkReferences } from '../../src/model/references.js';
import type { ModelIssue } from '../../src/model/types.js';
import { lineColumnOf } from '../../src/xml/parse.js';
import { fixture } from './helpers.js';


/******************* Helpers *******************/

const SOURCE = fixture('composition.arxml').text;

function issuesOf(text: string): ModelIssue[]
{
	const { model } = loadModel([{ name: 'composition.arxml', text }]);
	return checkCompositions(model);
}

/*replaces the first "from" that comes after anchor, so a change lands inside one connector or prototype*/
function changeAfter(text: string, anchor: string, from: string, to: string): string
{
	const start = text.indexOf(anchor);
	const index = text.indexOf(from, start);

	expect(start).toBeGreaterThanOrEqual(0);
	expect(index).toBeGreaterThanOrEqual(0);
	return text.slice(0, index) + to + text.slice(index + from.length);
}

/*line/column of the first snippet after anchor*/
function whereAfter(text: string, anchor: string, snippet: string): { line: number; column: number }
{
	const index = text.indexOf(snippet, text.indexOf(anchor));

	expect(index).toBeGreaterThanOrEqual(0);
	return lineColumnOf(text, index);
}

const TEMP = '<SHORT-NAME>Temp</SHORT-NAME>\n              <PROVIDER-IREF>';
const COPY = '<SHORT-NAME>Copy</SHORT-NAME>';


/******************* Tests *******************/

describe('readCompositions', () =>
{
	it('reads prototypes and connectors with their paths as written', () =>
	{
		const [top, other] = readCompositions(loadModel([{ name: 'composition.arxml', text: SOURCE }]).model);

		expect(top).toMatchObject({
			path: '/Compositions/Top',
			components: [{ path: '/Compositions/Top/S', typePath: '/Swcs/Sensor' }, { path: '/Compositions/Top/D', typePath: '/Swcs/Display' }],
			connectors: [
				{
					path: '/Compositions/Top/Temp',
					provider: { contextPath: '/Compositions/Top/S', portPath: '/Swcs/Sensor/TempOut' },
					requester: { contextPath: '/Compositions/Top/D', portPath: '/Swcs/Display/TempIn' },
				},
				{ path: '/Compositions/Top/Copy' },
			],
		});
		expect(other).toMatchObject({ path: '/Compositions/Other', connectors: [] });
	});
});


describe('checkCompositions', () =>
{
	it('accepts the fixture, a look-alike interface included', () =>
	{
		const { model } = loadModel([{ name: 'composition.arxml', text: SOURCE }]);

		expect(checkCompositions(model)).toEqual([]);
		expect(checkReferences(model)).toEqual([]);
	});


	it('rejects a composition that contains itself, directly or through another one [constr_1035]', () =>
	{
		const direct = changeAfter(SOURCE, '<SHORT-NAME>X</SHORT-NAME>', 'DEST="APPLICATION-SW-COMPONENT-TYPE">/Swcs/Sensor', 'DEST="COMPOSITION-SW-COMPONENT-TYPE">/Compositions/Other');

		expect(issuesOf(direct)).toEqual([expect.objectContaining({
			severity: 'error', ...whereAfter(direct, '<SHORT-NAME>X</SHORT-NAME>', '<TYPE-TREF'), message: expect.stringContaining('[constr_1035]'),
		})]);

		/*Top holds O (an Other), Other holds X (a Top): both compositions end up inside themselves*/
		const indirect = changeAfter(
			changeAfter(SOURCE, '<SHORT-NAME>X</SHORT-NAME>', 'DEST="APPLICATION-SW-COMPONENT-TYPE">/Swcs/Sensor', 'DEST="COMPOSITION-SW-COMPONENT-TYPE">/Compositions/Top'),
			'<SHORT-NAME>Top</SHORT-NAME>', '          </COMPONENTS>',
			'            <SW-COMPONENT-PROTOTYPE>\n              <SHORT-NAME>O</SHORT-NAME>\n              <TYPE-TREF DEST="COMPOSITION-SW-COMPONENT-TYPE">/Compositions/Other</TYPE-TREF>\n            </SW-COMPONENT-PROTOTYPE>\n          </COMPONENTS>',
		);

		expect(issuesOf(indirect).map((issue) => issue.message)).toEqual([
			expect.stringContaining('"/Compositions/Top" ends up inside itself: /Compositions/Top/O → /Compositions/Other/X → /Compositions/Top'),
			expect.stringContaining('"/Compositions/Other" ends up inside itself: /Compositions/Other/X → /Compositions/Top/O → /Compositions/Other'),
		]);
	});


	it('rejects a context component from another composition [constr_1087, TPS_GST_00386]', () =>
	{
		const text = changeAfter(SOURCE, TEMP, '/Compositions/Top/S', '/Compositions/Other/X');

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			severity: 'error', ...whereAfter(text, TEMP, '<CONTEXT-COMPONENT-REF'), message: expect.stringContaining('[constr_1087, TPS_GST_00386]'),
		})]);
	});


	it('rejects a target port that isn\'t a port of the context component\'s type [constr_2626]', () =>
	{
		const text = changeAfter(SOURCE, TEMP, '/Compositions/Top/S', '/Compositions/Top/D');

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			severity: 'error',
			...whereAfter(text, TEMP, '<TARGET-P-PORT-REF'),
			message: '"/Swcs/Sensor/TempOut" isn\'t a port of "/Swcs/Display", the type of component "D". An instance reference\'s target must belong to the type of its context [constr_2626].',
		})]);
	});


	it('rejects a provided port on the requester side [constr_1202]', () =>
	{
		/*the requester side now points at the sensor's own P-port*/
		const text = changeAfter(changeAfter(SOURCE, TEMP, '/Compositions/Top/D', '/Compositions/Top/S'),
			TEMP, 'DEST="R-PORT-PROTOTYPE">/Swcs/Display/TempIn', 'DEST="P-PORT-PROTOTYPE">/Swcs/Sensor/TempOut');

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			severity: 'error', ...whereAfter(text, TEMP, '<TARGET-R-PORT-REF'), message: expect.stringContaining('[constr_1202]'),
		})]);
	});


	it('rejects ports typed by different kinds of interfaces [constr_1036]', () =>
	{
		const text = changeAfter(SOURCE, COPY, '/Swcs/Display/CopyIn', '/Swcs/Display/CmdIn');

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			severity: 'error',
			...whereAfter(text, '<SHORT-NAME>Top</SHORT-NAME>', '<ASSEMBLY-SW-CONNECTOR>\n              <SHORT-NAME>Copy'),
			message: expect.stringContaining('a SENDER-RECEIVER-INTERFACE and a CLIENT-SERVER-INTERFACE can\'t be connected [constr_1036]'),
		})]);
	});


	it('checks look-alike interfaces by data element name, and warns about a different type [constr_1069]', () =>
	{
		const renamed = changeAfter(SOURCE, '<SHORT-NAME>TempCopy_If</SHORT-NAME>', '<SHORT-NAME>Temp</SHORT-NAME>', '<SHORT-NAME>Level</SHORT-NAME>');

		expect(issuesOf(renamed)).toEqual([expect.objectContaining({
			severity: 'error',
			message: '"Copy" connects "/Interfaces/Temp_If" to "/Interfaces/TempCopy_If", but "/Interfaces/Temp_If" has no data element "Level". Different interfaces only fit when every data element the receiver needs exists with the same short name on the sender\'s side [constr_1069].',
		})]);

		const retyped = changeAfter(SOURCE, '<SHORT-NAME>TempCopy_If</SHORT-NAME>', '/Types/uint16', '/Types/uint8');

		expect(issuesOf(retyped)).toEqual([expect.objectContaining({ severity: 'warning', message: expect.stringContaining('[constr_1068, constr_1069]') })]);
	});


	it('rejects connecting the same two ports twice [constr_1086]', () =>
	{
		const text = changeAfter(SOURCE, COPY, '/Swcs/Display/CopyIn', '/Swcs/Display/TempIn');

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			severity: 'error',
			message: '"Copy" connects the same two ports as "Temp" (S.TempOut → D.TempIn). Each pair of ports can only be connected once [constr_1086].',
		})]);
	});


	it('skips what doesn\'t resolve, checkReferences reports it', () =>
	{
		const text = changeAfter(SOURCE, TEMP, '/Compositions/Top/S', '/Compositions/Top/Nope');
		const { model } = loadModel([{ name: 'composition.arxml', text }]);

		expect(checkCompositions(model)).toEqual([]);
		expect(checkReferences(model)).toHaveLength(1);
	});
});
