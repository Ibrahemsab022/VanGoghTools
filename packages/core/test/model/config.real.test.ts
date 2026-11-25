/***************************************************************************************************
 * @file:           config.real.test.ts
 * @brief:          Tests for editing ECUC values (vgt config add / set / remove), they need the real R22-11 schema
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           14-11-2026
 * Last Update:     09:45 PM, Wednesday, November 25, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { beforeAll, describe, expect, it } from 'vitest';

import { author, type AuthorAction, type AuthorContext, type AuthorResult } from '../../src/model/author.js';
import { findSchema, schemaCacheDir } from '../../src/schema/fetch.js';
import { loadSchemaIndex, type SchemaIndex } from '../../src/schema/order.js';
import { loadSubtypes } from '../../src/schema/subtypes.js';


/******************* Setup *******************/

/*same rule as the other real-schema tests: skipped without a cached schema, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
const dir = schemaCacheDir(process.env, process.platform, homedir());
const xsdPath = findSchema(dir);

if ((xsdPath === undefined) && (process.env['VGT_REQUIRE_SCHEMA'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${dir}. The CI "schema fetch" step must run before the tests.`);
}

if (xsdPath === undefined)
{
	console.warn(`[config.real.test] skipped: no verified R22-11 schema in ${dir}. Run "vgt schema fetch" to enable it.`);
}

/*the example's system description (for the foreign reference) and SensorEcu's hand-made configuration (C4)*/
const BSW = 'SensorEcu_Bsw.arxml';
const EXAMPLE = [
	{ name: 'Network.arxml', text: readFileSync(new URL('../../../../examples/vehicle-speed/Network.arxml', import.meta.url), 'utf8') },
	{ name: BSW, text: readFileSync(new URL('../fixtures/ecuc-sensor-bsw.arxml', import.meta.url), 'utf8') },
];
const ORIGINAL = EXAMPLE[1]?.text ?? '';

const IPDU = '/SensorEcu_Bsw/Com/ComConfig/SpeedPdu';
const DEFS = '/VanGoghTools/EcucDefs';


/******************* Tests *******************/

describe.skipIf(xsdPath === undefined)('config add / set / remove - real R22-11 schema', () =>
{
	let schema: SchemaIndex;
	let subtypes: Map<string, Set<string>>;

	beforeAll(() =>
	{
		schema = loadSchemaIndex(xsdPath ?? '');
		subtypes = loadSubtypes(xsdPath ?? '');
	});

	/*runs actions one after the other on the example, each on the previous one's text; the last result comes back*/
	function run(target: string, ...actions: AuthorAction[]): AuthorResult
	{
		let files = [...EXAMPLE];
		let result: AuthorResult | undefined;

		for (const action of actions)
		{
			const context: AuthorContext = { files, target, schema, subtypes };
			result = author(context, action);

			expect(result.issues).toEqual([]);
			files = [...files.filter((file) => file.name !== target), { name: target, text: result.text }];
		}

		return result as AuthorResult;
	}

	/*one action on the example, issues not required to be empty*/
	function attempt(action: AuthorAction): AuthorResult
	{
		return author({ files: EXAMPLE, target: BSW, schema, subtypes }, action);
	}


	it('adds a module configuration to a new file, pre-compile variant [constr_3590]', () =>
	{
		const result = run('Can.arxml', { kind: 'configAdd', path: '/Bsw/Can', definition: 'Can' });

		expect(result.added).toEqual({ tag: 'ECUC-MODULE-CONFIGURATION-VALUES', path: '/Bsw/Can' });
		expect(result.verb).toBe('Added');
		expect(result.text).toContain([
			'        <ECUC-MODULE-CONFIGURATION-VALUES>',
			'          <SHORT-NAME>Can</SHORT-NAME>',
			`          <DEFINITION-REF DEST="ECUC-MODULE-DEF">${DEFS}/Can</DEFINITION-REF>`,
			'          <IMPLEMENTATION-CONFIG-VARIANT>VARIANT-PRE-COMPILE</IMPLEMENTATION-CONFIG-VARIANT>',
			'        </ECUC-MODULE-CONFIGURATION-VALUES>',
		].join('\n'));
	});


	it('adds a choice container and the container chosen inside it [TPS_ECUC_03020]', () =>
	{
		const alarm = '/Bsw/Os/Alarm_10ms';
		const result = run('Os.arxml',
			{ kind: 'configAdd', path: '/Bsw/Os', definition: 'Os' },
			{ kind: 'configAdd', path: '/Bsw/Os/Task_10ms', definition: 'OsTask' },
			{ kind: 'configAdd', path: alarm, definition: 'OsAlarm' },
			{ kind: 'configAdd', path: `${alarm}/OsAlarmAction`, definition: 'OsAlarmAction' },
			{ kind: 'configAdd', path: `${alarm}/OsAlarmAction/OsAlarmActivateTask`, definition: 'OsAlarmActivateTask' },
			{ kind: 'configSet', containerPath: `${alarm}/OsAlarmAction/OsAlarmActivateTask`, name: 'OsAlarmActivateTaskRef', value: '/Bsw/Os/Task_10ms', append: false });

		expect(result.text).toContain(`<DEFINITION-REF DEST="ECUC-CHOICE-CONTAINER-DEF">${DEFS}/Os/OsAlarm/OsAlarmAction</DEFINITION-REF>`);
		expect(result.text).toContain(`<DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">${DEFS}/Os/OsAlarm/OsAlarmAction/OsAlarmActivateTask</DEFINITION-REF>`);
		expect(result.text).toContain('<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/Bsw/Os/Task_10ms</VALUE-REF>');
	});


	it('adds a container with every mandatory parameter that has a default, sorted, and lists them [TPS_ECUC_02111, TPS_ECUC_06066]', () =>
	{
		const result = run('Can.arxml', { kind: 'configAdd', path: '/Bsw/Can', definition: 'Can' }, { kind: 'configAdd', path: '/Bsw/Can/CanGeneral', definition: 'CanGeneral' });
		const general = `${DEFS}/Can/CanGeneral`;

		expect(result.added).toEqual({ tag: 'ECUC-CONTAINER-VALUE', path: '/Bsw/Can/CanGeneral' });
		expect(result.written.slice(1)).toEqual(['CanDevErrorDetect', 'CanEnableSecurityEventReporting', 'CanVersionInfoApi']
			.map((name) => ({ tag: 'ECUC-NUMERICAL-PARAM-VALUE', path: `/Bsw/Can/CanGeneral/${name}`, value: 'false' })));
		expect(result.text).toContain([
			'            <ECUC-CONTAINER-VALUE>',
			'              <SHORT-NAME>CanGeneral</SHORT-NAME>',
			`              <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">${general}</DEFINITION-REF>`,
			'              <PARAMETER-VALUES>',
			'                <ECUC-NUMERICAL-PARAM-VALUE>',
			`                  <DEFINITION-REF DEST="ECUC-BOOLEAN-PARAM-DEF">${general}/CanDevErrorDetect</DEFINITION-REF>`,
			'                  <VALUE>false</VALUE>',
			'                </ECUC-NUMERICAL-PARAM-VALUE>',
		].join('\n'));
	});


	it('puts a removed container back where it was: by definition name, then short name [TPS_ECUC_06066, TPS_ECUC_06067]', () =>
	{
		const result = run(BSW,
			{ kind: 'configRemove', path: '/SensorEcu_Bsw/Com/ComGeneral' },
			{ kind: 'configAdd', path: '/SensorEcu_Bsw/Com/ComGeneral', definition: 'ComGeneral' },
			{ kind: 'configSet', containerPath: '/SensorEcu_Bsw/Com/ComGeneral', name: 'ComSupportedIPduGroups', value: '0', append: false });

		expect(result.text).toBe(ORIGINAL);
	});


	it('writes INDEX between SHORT-NAME and DEFINITION-REF and sorts by it before the short name [TPS_ECUC_06067, TPS_ECUC_06072]', () =>
	{
		const list = '/Bsw/EcuM/EcuMConfiguration/EcuMCommonConfiguration/EcuMDriverInitListOne';
		const result = run('EcuM.arxml',
			{ kind: 'configAdd', path: '/Bsw/EcuM', definition: 'EcuM' },
			{ kind: 'configAdd', path: '/Bsw/EcuM/EcuMConfiguration', definition: 'EcuMConfiguration' },
			{ kind: 'configAdd', path: '/Bsw/EcuM/EcuMConfiguration/EcuMCommonConfiguration', definition: 'EcuMCommonConfiguration' },
			{ kind: 'configAdd', path: list, definition: 'EcuMDriverInitListOne' },
			{ kind: 'configAdd', path: `${list}/A_Com`, definition: 'EcuMDriverInitItem', index: 2 },
			{ kind: 'configAdd', path: `${list}/Z_Can`, definition: 'EcuMDriverInitItem', index: 0 },
			{ kind: 'configAdd', path: `${list}/M_CanIf`, definition: 'EcuMDriverInitItem', index: 1 });
		const names = [...result.text.matchAll(/<SHORT-NAME>(\w+_\w+)<\/SHORT-NAME>\n\s*<INDEX>(\d+)<\/INDEX>\n\s*<DEFINITION-REF /g)].map((match) => `${match[2] ?? ''}:${match[1] ?? ''}`);

		expect(names).toEqual(['0:Z_Can', '1:M_CanIf', '2:A_Com']);
	});


	it('refuses a container without INDEX when its definition requires one [TPS_ECUC_06072]', () =>
	{
		const list = '/Bsw/EcuM/EcuMConfiguration/EcuMCommonConfiguration/EcuMDriverInitListZero';
		const before = run('EcuM.arxml',
			{ kind: 'configAdd', path: '/Bsw/EcuM', definition: 'EcuM' },
			{ kind: 'configAdd', path: '/Bsw/EcuM/EcuMConfiguration', definition: 'EcuMConfiguration' },
			{ kind: 'configAdd', path: '/Bsw/EcuM/EcuMConfiguration/EcuMCommonConfiguration', definition: 'EcuMCommonConfiguration' },
			{ kind: 'configAdd', path: list, definition: 'EcuMDriverInitListZero' });
		const result = author({ files: [...EXAMPLE, { name: 'EcuM.arxml', text: before.text }], target: 'EcuM.arxml', schema, subtypes }, { kind: 'configAdd', path: `${list}/Det`, definition: 'EcuMDriverInitItem' });

		expect(result.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('has no INDEX, but its definition requires one (requiresIndex)') as unknown as string]);
		expect(result.issues[0]?.message).toContain('--index <n>" [TPS_ECUC_06072]');
	});


	it('puts a removed parameter back where it was, sorted by definition name [TPS_ECUC_06066]', () =>
	{
		const signal = '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed';
		const removed = run(BSW, { kind: 'configRemove', path: signal, value: 'ComBitSize' });
		const result = run(BSW,
			{ kind: 'configRemove', path: signal, value: 'ComBitSize' },
			{ kind: 'configSet', containerPath: signal, name: 'ComBitSize', value: '16', append: false });

		expect(removed.verb).toBe('Removed');
		expect(removed.added).toEqual({ tag: 'ECUC-NUMERICAL-PARAM-VALUE', path: `${signal}/ComBitSize` });
		expect(removed.text).not.toContain('ComBitSize');
		expect(result.verb).toBe('Set');
		expect(result.value).toBe('16');
		expect(result.text).toBe(ORIGINAL);
	});


	it('replaces the value of a set parameter, textual for an enumeration [TPS_ECUC_02126]', () =>
	{
		const result = run(BSW, { kind: 'configSet', containerPath: IPDU, name: 'ComIPduDirection', value: 'RECEIVE', append: false });

		expect(result.added).toEqual({ tag: 'ECUC-TEXTUAL-PARAM-VALUE', path: `${IPDU}/ComIPduDirection` });
		expect(result.text).toBe(ORIGINAL.replace('<VALUE>SEND</VALUE>', '<VALUE>RECEIVE</VALUE>'));
	});


	it('writes a float as a numerical value', () =>
	{
		const result = run(BSW, { kind: 'configSet', containerPath: '/SensorEcu_Bsw/Com/ComConfig/MainTx', name: 'ComMainTxTimeBase', value: '0.005', append: false });

		expect(result.added.tag).toBe('ECUC-NUMERICAL-PARAM-VALUE');
		expect(result.text).toBe(ORIGINAL.replace('<VALUE>0.01</VALUE>', '<VALUE>0.005</VALUE>'));
	});


	it('takes DEST of a reference from what the target really is [TPS_GST_00173]', () =>
	{
		const text = ORIGINAL;

		expect(text).toContain('<VALUE-REF DEST="ECUC-MODULE-CONFIGURATION-VALUES">/SensorEcu_Bsw/Com</VALUE-REF>');
		expect(text).toContain('<VALUE-REF DEST="I-SIGNAL-TO-I-PDU-MAPPING">/Pdus/SpeedPdu/VehicleSpeed</VALUE-REF>');
		expect(text).toContain('<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed</VALUE-REF>');
	});


	it('appends a second reference value with append, and sorts it by its target', () =>
	{
		const result = run(BSW,
			{ kind: 'configAdd', path: '/SensorEcu_Bsw/Com/ComConfig/Acceleration', definition: 'ComSignal' },
			{ kind: 'configSet', containerPath: IPDU, name: 'ComIPduSignalRef', value: '/SensorEcu_Bsw/Com/ComConfig/Acceleration', append: true });
		const refs = result.text.split('\n').filter((line) => line.includes('<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/SensorEcu_Bsw/Com/ComConfig/'));

		expect(refs.map((line) => line.trim())).toEqual([
			'<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/SensorEcu_Bsw/Com/ComConfig/MainTx</VALUE-REF>',
			'<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/SensorEcu_Bsw/Com/ComConfig/Acceleration</VALUE-REF>',
			'<VALUE-REF DEST="ECUC-CONTAINER-VALUE">/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed</VALUE-REF>',
		]);
	});


	it('leaves the value check to checkEcucValues: a wrong literal or range is refused with its spec ID', () =>
	{
		const literal = attempt({ kind: 'configSet', containerPath: IPDU, name: 'ComIPduDirection', value: 'SENDD', append: false });
		const range = attempt({ kind: 'configSet', containerPath: '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed', name: 'ComBitSize', value: '70000', append: false });
		const target = attempt({ kind: 'configSet', containerPath: IPDU, name: 'ComIPduSignalRef', value: '/SensorEcu_Bsw/Com/ComConfig/MainTx', append: false });

		expect(literal.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('[TPS_ECUC_02035, TPS_ECUC_02036]')]);
		expect(range.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('range 0..64 [TPS_ECUC_02027]')]);
		expect(target.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('[TPS_ECUC_02038, TPS_ECUC_03027]')]);
	});


	it('refuses to remove a container something still references', () =>
	{
		const result = attempt({ kind: 'configRemove', path: '/SensorEcu_Bsw/EcuC/EcucConfigSet/EcucPduCollection/SpeedPdu' });

		expect(result.issues).toHaveLength(3);
		expect(result.issues.every((issue) => issue.message.includes('[TPS_GST_00169]'))).toBe(true);
	});


	it('explains a definition that doesn\'t fit, listing the allowed ones [TPS_ECUC_03019, TPS_ECUC_03038, constr_3591]', () =>
	{
		expect(() => attempt({ kind: 'configAdd', path: '/SensorEcu_Bsw/Com/ComConfig/X', definition: 'ComFoo' }))
			.toThrow(`"ComFoo" isn't a container of ${DEFS}/Com/ComConfig. A value uses one of the definitions of its parent's definition; allowed here: ComIPdu, ComMainFunctionRx, ComMainFunctionTx, ComSignal [TPS_ECUC_03019].`);
		expect(() => attempt({ kind: 'configSet', containerPath: '/SensorEcu_Bsw/Com/ComGeneral', name: 'Nope', value: '1', append: false }))
			.toThrow('allowed here: ComEnableSignalGroupArrayApi, ComSupportedIPduGroups, ComVersionInfoApi [TPS_ECUC_03038, TPS_ECUC_03039].');
		expect(() => attempt({ kind: 'configAdd', path: '/SensorEcu_Bsw/Dem', definition: 'Dem' }))
			.toThrow('VanGoghTools ships: Can, CanIf, Com, Det, EcuC, EcuM, Os, PduR, Rte [constr_3591].');
	});


	it('explains a path that isn\'t a value it can change', () =>
	{
		expect(() => attempt({ kind: 'configSet', containerPath: '/SensorEcu_Bsw/Com', name: 'ComX', value: '1', append: false }))
			.toThrow('is a module configuration, it only holds containers');
		expect(() => attempt({ kind: 'configAdd', path: '/Pdus/SpeedPdu/X', definition: 'ComIPdu' }))
			.toThrow('"/Pdus/SpeedPdu" isn\'t a module configuration or container value in any .arxml file of this folder');
		expect(() => attempt({ kind: 'configRemove', path: IPDU, value: 'ComBitSize' }))
			.toThrow(`"${IPDU}" has no value of ComBitSize; it has: ComIPduDirection, ComIPduSignalProcessing, ComIPduType, ComIPduMainFunctionRef, ComIPduSignalRef, ComPduIdRef.`);
		expect(() => author({ files: EXAMPLE, target: 'Other.arxml', schema, subtypes }, { kind: 'configRemove', path: IPDU }))
			.toThrow(`"${IPDU}" is in ${BSW}, not in Other.arxml. Give the file it's in.`);
	});
});
