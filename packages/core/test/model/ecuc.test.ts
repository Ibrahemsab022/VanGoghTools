/***************************************************************************************************
 * @file:           ecuc.test.ts
 * @brief:          Tests for checking ECUC configuration values against their definitions
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           14-11-2026
 * Last Update:     10:31 PM, Tuesday, November 17, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { checkEcucValues, loadBundledDefinitions } from '../../src/model/ecuc.js';
import { loadModel } from '../../src/model/load.js';
import type { ModelIssue } from '../../src/model/types.js';
import { lineColumnOf } from '../../src/xml/parse.js';
import { fixture } from './helpers.js';


/******************* Helpers *******************/

const SOURCE = fixture('ecuc-values.arxml').text;
const DEFS = '/VanGoghTools/EcucDefs';

function issuesOf(text: string, extra: { name: string; text: string }[] = []): ModelIssue[]
{
	const { model } = loadModel([{ name: 'ecuc-values.arxml', text }, ...extra]);
	return checkEcucValues(model, loadBundledDefinitions());
}

/*replaces the first "from" that comes after anchor, so a change lands inside one value*/
function changeAfter(text: string, anchor: string, from: string, to: string): string
{
	const start = text.indexOf(anchor);
	const index = text.indexOf(from, start);

	expect(start).toBeGreaterThanOrEqual(0);
	expect(index).toBeGreaterThanOrEqual(0);
	return text.slice(0, index) + to + text.slice(index + from.length);
}

/*line/column of the first snippet at or after anchor*/
function whereAfter(text: string, anchor: string, snippet: string): { line: number; column: number }
{
	const index = text.indexOf(snippet, text.indexOf(anchor));

	expect(index).toBeGreaterThanOrEqual(0);
	return lineColumnOf(text, index);
}

/*the single issue a broken variant must produce, with its severity, an ID and its position*/
function expectOnly(issues: ModelIssue[], severity: ModelIssue['severity'], id: string, position: { line: number; column: number }): void
{
	expect(issues).toHaveLength(1);
	expect(issues[0]).toMatchObject({ severity, ...position });
	expect(issues[0]?.message).toContain(id);
}

const SIGNAL = '<SHORT-NAME>VehicleSpeed</SHORT-NAME>';
const IPDU = '<SHORT-NAME>SpeedPdu</SHORT-NAME>\n                  <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/VanGoghTools/EcucDefs/Com/ComConfig/ComIPdu<';


/******************* Tests *******************/

describe('loadBundledDefinitions', () =>
{
	it('loads our five module definitions', () =>
	{
		const definitions = loadBundledDefinitions();

		for (const module of ['EcuC', 'Can', 'CanIf', 'PduR', 'Com'])
		{
			expect(definitions.byPath.get(`${DEFS}/${module}`)?.[0]?.element.name).toBe('ECUC-MODULE-DEF');
		}
	});


	it('keeps them out of the checked files', () =>
	{
		const { model } = loadModel([fixture('ecuc-values.arxml')]);

		checkEcucValues(model, loadBundledDefinitions());
		expect(model.files.map((file) => file.name)).toEqual(['ecuc-values.arxml']);
	});
});


describe('checkEcucValues - valid', () =>
{
	it('a complete Com, EcuC and PduR configuration has no issues', () =>
	{
		expect(issuesOf(SOURCE)).toEqual([]);
	});


	it('checks nothing without ECUC values', () =>
	{
		expect(checkEcucValues(loadModel([fixture('swc-sender-receiver.arxml')]).model, loadBundledDefinitions())).toEqual([]);
	});
});


describe('checkEcucValues - definitions', () =>
{
	it('/AUTOSAR/EcucDefs gets one warning per module and nothing below it is checked', () =>
	{
		const issues = checkEcucValues(loadModel([fixture('ecuc-can.arxml')]).model, loadBundledDefinitions());
		const text = fixture('ecuc-can.arxml').text;

		expectOnly(issues, 'warning', 'TPS_ECUC_06076', whereAfter(text, '<SHORT-NAME>Can</SHORT-NAME>', '<DEFINITION-REF'));
		expect(issues[0]?.message).toContain('/VanGoghTools/EcucDefs/Can');
	});


	it('[constr_3593] a parameter value without DEFINITION-REF', () =>
	{
		const text = changeAfter(SOURCE, SIGNAL, '<DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">/VanGoghTools/EcucDefs/Com/ComConfig/ComSignal/ComBitPosition</DEFINITION-REF>', '');

		/*the value has no definition (error) and so ComBitPosition counts as missing (warning)*/
		const issues = issuesOf(text);

		expect(issues.map((issue) => issue.severity)).toEqual(['error', 'warning']);
		expect(issues[0]?.message).toContain('constr_3593');
		expect(issues[0]).toMatchObject(whereAfter(text, SIGNAL, '<ECUC-NUMERICAL-PARAM-VALUE>'));
	});


	it('[constr_3592] a container value without DEFINITION-REF', () =>
	{
		const text = changeAfter(SOURCE, '<SHORT-NAME>MainTx</SHORT-NAME>', '<DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/VanGoghTools/EcucDefs/Com/ComConfig/ComMainFunctionTx</DEFINITION-REF>', '');
		const issues = issuesOf(text).filter((issue) => issue.severity === 'error');

		expect(issues.map((issue) => issue.message).join('\n')).toContain('constr_3592');
	});


	it('[TPS_ECUC_03038] an unknown parameter definition, with a did-you-mean', () =>
	{
		const text = SOURCE.replace('ComSignal/ComBitPosition</DEFINITION-REF>', 'ComSignal/ComBitPos</DEFINITION-REF>');
		const errors = issuesOf(text).filter((issue) => issue.severity === 'error');

		expect(errors).toHaveLength(1);
		expect(errors[0]?.message).toContain('TPS_ECUC_03038');
		expect(errors[0]?.message).toContain('ComBitPosition');
		expect(errors[0]).toMatchObject(whereAfter(text, SIGNAL, '<DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">'));
	});


	it('[TPS_ECUC_03019] a container definition from another place', () =>
	{
		const text = changeAfter(SOURCE, '<SHORT-NAME>MainTx</SHORT-NAME>', 'Com/ComConfig/ComMainFunctionTx<', 'Com/ComGeneral<');
		const errors = issuesOf(text).filter((issue) => issue.severity === 'error');

		const wrongPlace = errors.find((issue) => issue.message.includes('TPS_ECUC_03019'));

		/*the choice reference pointing at MainTx breaks too, that's the second error*/
		expect(errors).toHaveLength(2);
		expect(wrongPlace).toMatchObject(whereAfter(text, '<SHORT-NAME>MainTx</SHORT-NAME>', '<DEFINITION-REF'));
		expect(wrongPlace?.message).toContain('belongs somewhere else');
	});


	it('[TPS_ECUC_03039] a reference definition that is not in the container\'s definition', () =>
	{
		const text = SOURCE.replace('ComIPdu/ComPduIdRef</DEFINITION-REF>', 'ComIPdu/ComPduRef</DEFINITION-REF>');
		const errors = issuesOf(text).filter((issue) => issue.severity === 'error');

		expect(errors).toHaveLength(1);
		expect(errors[0]?.message).toContain('TPS_ECUC_03039');
		expect(errors[0]?.message).toContain('ComPduIdRef');
	});


	it('[TPS_ECUC_02126] an enum value in a numerical value element', () =>
	{
		const text = changeAfter(SOURCE, SIGNAL, '<ECUC-TEXTUAL-PARAM-VALUE>', '<ECUC-NUMERICAL-PARAM-VALUE>').replace(
			'LITTLE_ENDIAN</VALUE>\n                    </ECUC-TEXTUAL-PARAM-VALUE>', 'LITTLE_ENDIAN</VALUE>\n                    </ECUC-NUMERICAL-PARAM-VALUE>');

		expectOnly(issuesOf(text), 'error', 'TPS_ECUC_02126', whereAfter(text, SIGNAL, '<ECUC-NUMERICAL-PARAM-VALUE>\n                      <DEFINITION-REF DEST="ECUC-ENUMERATION-PARAM-DEF">'));
	});
});


describe('checkEcucValues - multiplicity', () =>
{
	it('[TPS_ECUC_06013] one parameter given twice', () =>
	{
		const value = '<VALUE>LITTLE_ENDIAN</VALUE>\n                    </ECUC-TEXTUAL-PARAM-VALUE>';
		const copy = SOURCE.slice(SOURCE.lastIndexOf('<ECUC-TEXTUAL-PARAM-VALUE>', SOURCE.indexOf(value)), SOURCE.indexOf(value) + value.length);
		const text = SOURCE.replace(copy, `${copy}\n                    ${copy}`);
		const second = text.indexOf(copy, text.indexOf(copy) + 1);

		expectOnly(issuesOf(text), 'error', 'TPS_ECUC_06013', lineColumnOf(text, second));
	});


	it('[TPS_ECUC_06010, TPS_ECUC_06011] a missing mandatory parameter is a warning on its container', () =>
	{
		const start = SOURCE.lastIndexOf('<ECUC-TEXTUAL-PARAM-VALUE>', SOURCE.indexOf('ComSignalEndianness</DEFINITION-REF>'));
		const end = SOURCE.indexOf('</ECUC-TEXTUAL-PARAM-VALUE>', start) + '</ECUC-TEXTUAL-PARAM-VALUE>'.length;
		const text = SOURCE.slice(0, start) + SOURCE.slice(end);
		const issues = issuesOf(text);

		expectOnly(issues, 'warning', 'TPS_ECUC_06010', whereAfter(text, '<SHORT-NAME>MainTx</SHORT-NAME>', '<ECUC-CONTAINER-VALUE>'));
		expect(issues[0]?.message).toContain('ComSignalEndianness');
	});


	it('[TPS_ECUC_03011] a missing mandatory container is a warning on its module', () =>
	{
		const start = SOURCE.indexOf('<ECUC-CONTAINER-VALUE>\n              <SHORT-NAME>ComGeneral</SHORT-NAME>');
		const end = SOURCE.indexOf('</ECUC-CONTAINER-VALUE>\n          </CONTAINERS>', start) + '</ECUC-CONTAINER-VALUE>'.length;
		const text = SOURCE.slice(0, start) + SOURCE.slice(end);

		const issues = issuesOf(text);

		expectOnly(issues, 'warning', 'TPS_ECUC_03011', lineColumnOf(text, text.indexOf('<ECUC-MODULE-CONFIGURATION-VALUES>')));
		expect(issues[0]?.message).toContain('ComGeneral');
	});


	it('[TPS_ECUC_03030] a missing mandatory reference is a warning on its container', () =>
	{
		const start = SOURCE.lastIndexOf('<ECUC-REFERENCE-VALUE>', SOURCE.indexOf('ComIPdu/ComPduIdRef</DEFINITION-REF>'));
		const end = SOURCE.indexOf('</ECUC-REFERENCE-VALUE>', start) + '</ECUC-REFERENCE-VALUE>'.length;
		const text = SOURCE.slice(0, start) + SOURCE.slice(end);

		expectOnly(issuesOf(text), 'warning', 'TPS_ECUC_03030', lineColumnOf(text, text.lastIndexOf('<ECUC-CONTAINER-VALUE>', text.indexOf(IPDU))));
	});
});


describe('checkEcucValues - values', () =>
{
	it('[constr_3594] a numerical value without VALUE is a warning', () =>
	{
		const text = changeAfter(SOURCE, SIGNAL, '<VALUE>0</VALUE>', '');

		expectOnly(issuesOf(text), 'warning', 'constr_3594', whereAfter(text, SIGNAL, '<ECUC-NUMERICAL-PARAM-VALUE>'));
	});


	it('[TPS_ECUC_02127] a boolean must be true, false, 1 or 0', () =>
	{
		const text = changeAfter(SOURCE, '<SHORT-NAME>ComGeneral</SHORT-NAME>', '<VALUE>false</VALUE>', '<VALUE>yes</VALUE>');

		expectOnly(issuesOf(text), 'error', 'TPS_ECUC_02127', whereAfter(text, '<SHORT-NAME>ComGeneral</SHORT-NAME>', '<VALUE>yes'));
	});


	it('accepts 1 and 0 for booleans', () =>
	{
		const text = changeAfter(SOURCE, '<SHORT-NAME>ComGeneral</SHORT-NAME>', '<VALUE>false</VALUE>', '<VALUE>0</VALUE>');

		expect(issuesOf(text)).toEqual([]);
	});


	it('[TPS_ECUC_03040] an integer must be a whole number', () =>
	{
		const text = changeAfter(SOURCE, SIGNAL, '<VALUE>16</VALUE>', '<VALUE>16.5</VALUE>');

		expectOnly(issuesOf(text), 'error', 'TPS_ECUC_03040', whereAfter(text, SIGNAL, '<VALUE>16.5'));
	});


	it('[TPS_ECUC_02027] an integer above MAX', () =>
	{
		const text = changeAfter(SOURCE, SIGNAL, '<VALUE>16</VALUE>', '<VALUE>65</VALUE>');
		const issues = issuesOf(text);

		expectOnly(issues, 'error', 'TPS_ECUC_02027', whereAfter(text, SIGNAL, '<VALUE>65'));
		expect(issues[0]?.message).toContain('0..64');
	});


	it('[TPS_ECUC_02074] accepts a + sign and hex integers', () =>
	{
		expect(issuesOf(changeAfter(SOURCE, SIGNAL, '<VALUE>16</VALUE>', '<VALUE>+16</VALUE>'))).toEqual([]);
		expect(issuesOf(changeAfter(SOURCE, SIGNAL, '<VALUE>16</VALUE>', '<VALUE>0x10</VALUE>'))).toEqual([]);
	});


	it('[TPS_ECUC_02028] a float that is not a number, and one out of range', () =>
	{
		const anchor = '<SHORT-NAME>MainTx</SHORT-NAME>';
		const word = changeAfter(SOURCE, anchor, '<VALUE>0.01</VALUE>', '<VALUE>fast</VALUE>');
		const negative = changeAfter(SOURCE, anchor, '<VALUE>0.01</VALUE>', '<VALUE>-1</VALUE>');

		expectOnly(issuesOf(word), 'error', 'TPS_ECUC_02028', whereAfter(word, anchor, '<VALUE>fast'));
		expectOnly(issuesOf(negative), 'error', 'TPS_ECUC_02028', whereAfter(negative, anchor, '<VALUE>-1'));
	});


	it('[TPS_ECUC_06034] INF is a valid float when MAX is INF', () =>
	{
		expect(issuesOf(changeAfter(SOURCE, '<SHORT-NAME>MainTx</SHORT-NAME>', '<VALUE>0.01</VALUE>', '<VALUE>INF</VALUE>'))).toEqual([]);
	});


	it('[TPS_ECUC_02036] an enum value that is not a literal lists the literals', () =>
	{
		const text = SOURCE.replace('<VALUE>SEND</VALUE>', '<VALUE>SENDD</VALUE>');
		const issues = issuesOf(text);

		expectOnly(issues, 'error', 'TPS_ECUC_02036', whereAfter(text, IPDU, '<VALUE>SENDD'));
		expect(issues[0]?.message).toContain('RECEIVE, SEND');
	});
});


describe('checkEcucValues - references', () =>
{
	it('[TPS_ECUC_02038] a reference to a container of the wrong definition', () =>
	{
		const text = SOURCE.replace('<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/EcucConfig/Com/ComConfig/VehicleSpeed</VALUE-REF>', '<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/EcucConfig/Com/ComConfig/MainTx</VALUE-REF>');

		expectOnly(issuesOf(text), 'error', 'TPS_ECUC_02038', whereAfter(text, 'ComIPdu/ComIPduSignalRef<', '<VALUE-REF'));
	});


	it('[TPS_ECUC_03029] a choice reference to a container that is none of its choices', () =>
	{
		const text = SOURCE.replace('<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/EcucConfig/Com/ComConfig/MainTx</VALUE-REF>', '<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/EcucConfig/Com/ComConfig/VehicleSpeed</VALUE-REF>');
		const issues = issuesOf(text);

		expectOnly(issues, 'error', 'TPS_ECUC_03029', whereAfter(text, 'ComIPdu/ComIPduMainFunctionRef<', '<VALUE-REF'));
		expect(issues[0]?.message).toContain('ComMainFunctionRx');
	});


	it('[TPS_ECUC_02042] a foreign reference to an element of the wrong type', () =>
	{
		const text = SOURCE.replace('<VALUE-REF DEST="ECUC-MODULE-CONFIGURATION-VALUES">/EcucConfig/Com</VALUE-REF>', '<VALUE-REF DEST="ECUC-MODULE-CONFIGURATION-VALUES">/EcucConfig/Com/ComGeneral</VALUE-REF>');

		expectOnly(issuesOf(text), 'error', 'TPS_ECUC_02042', whereAfter(text, 'PduRBswModuleRef<', '<VALUE-REF'));
	});


	it('[constr_3599] a reference without VALUE-REF is a warning', () =>
	{
		const text = SOURCE.replace('<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/EcucConfig/Com/ComConfig/VehicleSpeed</VALUE-REF>', '');

		expectOnly(issuesOf(text), 'warning', 'constr_3599', lineColumnOf(text, text.lastIndexOf('<ECUC-REFERENCE-VALUE>', text.indexOf('ComIPdu/ComIPduSignalRef<'))));
	});


	it('skips a VALUE-REF that does not resolve (checkReferences reports it)', () =>
	{
		expect(issuesOf(SOURCE.replace('/EcucConfig/Com/ComConfig/VehicleSpeed</VALUE-REF>', '/EcucConfig/Com/ComConfig/Nothing</VALUE-REF>'))).toEqual([]);
	});
});


describe('checkEcucValues - own definitions', () =>
{
	/*a mini definition with the two kinds only CanIf has: a string with lengths and a symbolic name reference*/
	const MINI_DEFS = `<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES><AR-PACKAGE><SHORT-NAME>Mine</SHORT-NAME><ELEMENTS>
<ECUC-MODULE-DEF><SHORT-NAME>Mod</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><CONTAINERS>
<ECUC-PARAM-CONF-CONTAINER-DEF><SHORT-NAME>Box</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY-INFINITE>true</UPPER-MULTIPLICITY-INFINITE>
<PARAMETERS><ECUC-STRING-PARAM-DEF><SHORT-NAME>Label</SHORT-NAME><LOWER-MULTIPLICITY>1</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><MAX-LENGTH>4</MAX-LENGTH><MIN-LENGTH>2</MIN-LENGTH></ECUC-STRING-PARAM-DEF></PARAMETERS>
<REFERENCES><ECUC-SYMBOLIC-NAME-REFERENCE-DEF><SHORT-NAME>Other</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><DESTINATION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/Mine/Mod/Box</DESTINATION-REF></ECUC-SYMBOLIC-NAME-REFERENCE-DEF></REFERENCES>
</ECUC-PARAM-CONF-CONTAINER-DEF></CONTAINERS></ECUC-MODULE-DEF></ELEMENTS></AR-PACKAGE></AR-PACKAGES></AUTOSAR>`;

	function values(label: string, other: string): string
	{
		return `<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES><AR-PACKAGE><SHORT-NAME>Cfg</SHORT-NAME><ELEMENTS>
<ECUC-MODULE-CONFIGURATION-VALUES><SHORT-NAME>Mod</SHORT-NAME><DEFINITION-REF DEST="ECUC-MODULE-DEF">/Mine/Mod</DEFINITION-REF><CONTAINERS>
<ECUC-CONTAINER-VALUE><SHORT-NAME>A</SHORT-NAME><DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/Mine/Mod/Box</DEFINITION-REF>
<PARAMETER-VALUES><ECUC-TEXTUAL-PARAM-VALUE><DEFINITION-REF DEST="ECUC-STRING-PARAM-DEF">/Mine/Mod/Box/Label</DEFINITION-REF><VALUE>${label}</VALUE></ECUC-TEXTUAL-PARAM-VALUE></PARAMETER-VALUES>
<REFERENCE-VALUES><ECUC-REFERENCE-VALUE><DEFINITION-REF DEST="ECUC-SYMBOLIC-NAME-REFERENCE-DEF">/Mine/Mod/Box/Other</DEFINITION-REF><VALUE-REF DEST="ECUC-CONTAINER-VALUE">${other}</VALUE-REF></ECUC-REFERENCE-VALUE></REFERENCE-VALUES>
</ECUC-CONTAINER-VALUE>
<ECUC-CONTAINER-VALUE><SHORT-NAME>B</SHORT-NAME><DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/Mine/Mod/Box</DEFINITION-REF>
<PARAMETER-VALUES><ECUC-TEXTUAL-PARAM-VALUE><DEFINITION-REF DEST="ECUC-STRING-PARAM-DEF">/Mine/Mod/Box/Label</DEFINITION-REF><VALUE>bb</VALUE></ECUC-TEXTUAL-PARAM-VALUE></PARAMETER-VALUES>
</ECUC-CONTAINER-VALUE></CONTAINERS></ECUC-MODULE-CONFIGURATION-VALUES></ELEMENTS></AR-PACKAGE></AR-PACKAGES></AUTOSAR>`;
	}

	function check(text: string): ModelIssue[]
	{
		const { model } = loadModel([{ name: 'values.arxml', text }, { name: 'mine.arxml', text: MINI_DEFS }]);
		return checkEcucValues(model, loadBundledDefinitions());
	}


	it('resolves definitions from the loaded files too', () =>
	{
		expect(check(values('abc', '/Cfg/Mod/B'))).toEqual([]);
	});


	it('[TPS_ECUC Table 2.21] a string shorter than MIN-LENGTH or longer than MAX-LENGTH', () =>
	{
		const short = values('a', '/Cfg/Mod/B');
		const long = values('abcde', '/Cfg/Mod/B');

		expectOnly(check(short), 'error', 'Table 2.21', lineColumnOf(short, short.indexOf('<VALUE>a<')));
		expectOnly(check(long), 'error', 'Table 2.21', lineColumnOf(long, long.indexOf('<VALUE>abcde<')));
	});


	it('[TPS_ECUC_02038] a symbolic name reference must point at a container of its destination', () =>
	{
		const text = values('abc', '/Cfg/Mod');

		expectOnly(check(text), 'error', 'TPS_ECUC_02038', lineColumnOf(text, text.indexOf('<VALUE-REF')));
	});
});


describe('checkEcucValues - choice containers and abstract foreign destinations', () =>
{
	/*an alarm-like container with a choice of two actions, and a foreign reference to any RTE event*/
	const CHOICE_DEFS = `<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES><AR-PACKAGE><SHORT-NAME>Mine</SHORT-NAME><ELEMENTS>
<ECUC-MODULE-DEF><SHORT-NAME>Mod</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><CONTAINERS>
<ECUC-PARAM-CONF-CONTAINER-DEF><SHORT-NAME>Alarm</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY-INFINITE>true</UPPER-MULTIPLICITY-INFINITE>
<REFERENCES><ECUC-FOREIGN-REFERENCE-DEF><SHORT-NAME>Event</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><DESTINATION-TYPE>RTE-EVENT</DESTINATION-TYPE></ECUC-FOREIGN-REFERENCE-DEF></REFERENCES>
<SUB-CONTAINERS><ECUC-CHOICE-CONTAINER-DEF><SHORT-NAME>Action</SHORT-NAME><LOWER-MULTIPLICITY>1</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><CHOICES>
<ECUC-PARAM-CONF-CONTAINER-DEF><SHORT-NAME>Activate</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY></ECUC-PARAM-CONF-CONTAINER-DEF>
<ECUC-PARAM-CONF-CONTAINER-DEF><SHORT-NAME>Callback</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY></ECUC-PARAM-CONF-CONTAINER-DEF>
</CHOICES></ECUC-CHOICE-CONTAINER-DEF></SUB-CONTAINERS>
</ECUC-PARAM-CONF-CONTAINER-DEF></CONTAINERS></ECUC-MODULE-DEF>
<APPLICATION-SW-COMPONENT-TYPE><SHORT-NAME>Swc</SHORT-NAME><INTERNAL-BEHAVIORS><SWC-INTERNAL-BEHAVIOR><SHORT-NAME>Beh</SHORT-NAME><EVENTS>
<TIMING-EVENT><SHORT-NAME>Ev_10ms</SHORT-NAME><PERIOD>0.01</PERIOD></TIMING-EVENT></EVENTS></SWC-INTERNAL-BEHAVIOR></INTERNAL-BEHAVIORS></APPLICATION-SW-COMPONENT-TYPE>
</ELEMENTS></AR-PACKAGE></AR-PACKAGES></AUTOSAR>`;

	const chosen = (name: string): string => `<ECUC-CONTAINER-VALUE><SHORT-NAME>${name}</SHORT-NAME><DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/Mine/Mod/Alarm/Action/${name}</DEFINITION-REF></ECUC-CONTAINER-VALUE>`;

	/*one alarm value with the choice holding the given sub-containers, and the event reference pointing at target*/
	function values(choices: string, target = '/Mine/Swc/Beh/Ev_10ms', dest = 'TIMING-EVENT'): string
	{
		return `<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES><AR-PACKAGE><SHORT-NAME>Cfg</SHORT-NAME><ELEMENTS>
<ECUC-MODULE-CONFIGURATION-VALUES><SHORT-NAME>Mod</SHORT-NAME><DEFINITION-REF DEST="ECUC-MODULE-DEF">/Mine/Mod</DEFINITION-REF><CONTAINERS>
<ECUC-CONTAINER-VALUE><SHORT-NAME>A1</SHORT-NAME><DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/Mine/Mod/Alarm</DEFINITION-REF>
<REFERENCE-VALUES><ECUC-REFERENCE-VALUE><DEFINITION-REF DEST="ECUC-FOREIGN-REFERENCE-DEF">/Mine/Mod/Alarm/Event</DEFINITION-REF><VALUE-REF DEST="${dest}">${target}</VALUE-REF></ECUC-REFERENCE-VALUE></REFERENCE-VALUES>
<SUB-CONTAINERS><ECUC-CONTAINER-VALUE><SHORT-NAME>Action</SHORT-NAME><DEFINITION-REF DEST="ECUC-CHOICE-CONTAINER-DEF">/Mine/Mod/Alarm/Action</DEFINITION-REF><SUB-CONTAINERS>${choices}</SUB-CONTAINERS></ECUC-CONTAINER-VALUE></SUB-CONTAINERS>
</ECUC-CONTAINER-VALUE></CONTAINERS></ECUC-MODULE-CONFIGURATION-VALUES></ELEMENTS></AR-PACKAGE></AR-PACKAGES></AUTOSAR>`;
	}

	function check(text: string): ModelIssue[]
	{
		const { model } = loadModel([{ name: 'values.arxml', text }, { name: 'mine.arxml', text: CHOICE_DEFS }]);
		return checkEcucValues(model, loadBundledDefinitions());
	}


	it('[TPS_ECUC_03020] accepts a choice value holding one of its choices, named by its DEFINITION-REF', () =>
	{
		expect(check(values(chosen('Activate')))).toEqual([]);
		expect(check(values(chosen('Callback')))).toEqual([]);
	});


	it('[TPS_ECUC_02067] refuses two choices taken in one choice value', () =>
	{
		const text = values(chosen('Activate') + chosen('Callback'));

		expectOnly(check(text), 'error', 'TPS_ECUC_02067', lineColumnOf(text, text.indexOf('<ECUC-CONTAINER-VALUE><SHORT-NAME>Callback')));
	});


	it('[TPS_ECUC_03019] refuses a sub-container that isn\'t one of the choices', () =>
	{
		const text = values(chosen('Activate').replace('/Action/Activate', '/Action/Nope'));

		expectOnly(check(text), 'error', 'TPS_ECUC_03019', lineColumnOf(text, text.indexOf('/Mine/Mod/Alarm/Action/Nope') - '<DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">'.length));
	});


	it('[TPS_ECUC_03020] warns about a choice value where nothing was chosen yet', () =>
	{
		const text = values('');

		expectOnly(check(text), 'warning', 'TPS_ECUC_03020', lineColumnOf(text, text.indexOf('<ECUC-CONTAINER-VALUE><SHORT-NAME>Action')));
	});


	it('[TPS_ECUC_02042] a foreign reference to the abstract RTE-EVENT accepts any concrete event, e.g. a TIMING-EVENT', () =>
	{
		const wrong = values(chosen('Activate'), '/Mine/Swc', 'APPLICATION-SW-COMPONENT-TYPE');

		expect(check(values(chosen('Activate')))).toEqual([]);
		expectOnly(check(wrong), 'error', 'TPS_ECUC_02042', lineColumnOf(wrong, wrong.indexOf('<VALUE-REF')));
	});
});
