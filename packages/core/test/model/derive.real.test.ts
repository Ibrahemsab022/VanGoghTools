/***************************************************************************************************
 * @file:           derive.real.test.ts
 * @brief:          Tests for deriving an ECU's BSW configuration from its extract (vgt config derive), real R22-11 schema
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           14-11-2026
 * Last Update:     03:21 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { beforeAll, describe, expect, it } from 'vitest';

import { author, type AuthorAction, type AuthorResult } from '../../src/model/author.js';
import { checkEcucValues, loadBundledDefinitions } from '../../src/model/ecuc.js';
import { loadModel } from '../../src/model/load.js';
import { checkRteConfig } from '../../src/model/rte.js';
import { childrenOf, childText, lastName } from '../../src/model/views.js';
import { findSchema, schemaCacheDir } from '../../src/schema/fetch.js';
import { loadSchemaIndex, type SchemaIndex } from '../../src/schema/order.js';
import { loadSubtypes } from '../../src/schema/subtypes.js';
import { findChild } from '../../src/xml/serialize.js';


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
	console.warn(`[derive.real.test] skipped: no verified R22-11 schema in ${dir}. Run "vgt schema fetch" to enable it.`);
}

/*the example's model files, without its derived configurations*/
const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard', 'Composition', 'Network'].map((name) =>
	({ name: `${name}.arxml`, text: readFileSync(new URL(`../../../../examples/vehicle-speed/${name}.arxml`, import.meta.url), 'utf8') }));


/******************* Tests *******************/

describe.skipIf(xsdPath === undefined)('config derive - real R22-11 schema, on the vehicle-speed example', () =>
{
	let schema: SchemaIndex;
	let subtypes: Map<string, Set<string>>;

	beforeAll(() =>
	{
		schema = loadSchemaIndex(xsdPath ?? '');
		subtypes = loadSubtypes(xsdPath ?? '');
	});

	function derive(ecuPath: string, files = EXAMPLE, target = 'Bsw.arxml'): AuthorResult
	{
		return author({ files, target, schema, subtypes }, { kind: 'configDerive', ecuPath });
	}

	/*the example with one text replaced in one of its files*/
	function withChange(name: string, from: string, to: string): { name: string; text: string }[]
	{
		return EXAMPLE.map((file) =>
		{
			if (file.name !== name)
			{
				return file;
			}

			expect(file.text).toContain(from);
			return { name: file.name, text: file.text.replace(from, to) };
		});
	}

	/*the example with one text replaced in Network.arxml*/
	function withNetwork(from: string, to: string): { name: string; text: string }[]
	{
		return EXAMPLE.map((file) => ((file.name === 'Network.arxml') ? { name: file.name, text: file.text.replace(from, to) } : file));
	}

	/*values of one parameter or reference in a derived container: VALUE or VALUE-REF texts*/
	function valuesIn(text: string, containerPath: string, name: string): string[]
	{
		const element = loadModel([{ name: 'Bsw.arxml', text }]).model.byPath.get(containerPath)?.[0]?.element;

		expect(element, containerPath).toBeDefined();

		return ((element === undefined) ? [] : ['PARAMETER-VALUES', 'REFERENCE-VALUES'].flatMap((wrapper) => childrenOf(findChild(element, wrapper)))).filter((value) => lastName(childText(value, 'DEFINITION-REF') ?? '') === name).map((value) => childText(value, 'VALUE') ?? childText(value, 'VALUE-REF') ?? '');
	}


	it('derives the sensor\'s whole send chain, Com down to its CAN hardware object, with no issues at all', () =>
	{
		const result = derive('/Ecus/SensorEcu');
		const at = (path: string, name: string): string[] => valuesIn(result.text, `/SensorEcu_Bsw/${path}`, name);
		const model = loadModel([...EXAMPLE, { name: 'Bsw.arxml', text: result.text }]).model;

		expect(result.issues).toEqual([]);
		expect(result.verb).toBe('Derived');
		expect(result.added).toEqual({ tag: 'AR-PACKAGE', path: '/SensorEcu_Bsw' });
		expect(checkEcucValues(model, loadBundledDefinitions())).toEqual([]);

		/*[ECUC_EcuC_00003] [ECUC_Com_00493] [ECUC_Com_00259] [ECUC_Com_00158] [ECUC_Com_00157] [ECUC_Com_00127] [ECUC_Com_00002]*/
		expect(at('EcuC/EcucConfigSet/EcucPduCollection/SpeedPdu', 'PduLength')).toEqual(['2']);
		expect(at('Com/ComConfig/SpeedPdu', 'ComIPduDirection')).toEqual(['SEND']);
		expect(at('Com/ComConfig/SpeedPdu', 'ComIPduHandleId')).toEqual(['0']);
		expect(at('Com/ComConfig/SpeedPdu', 'ComIPduMainFunctionRef')).toEqual(['/SensorEcu_Bsw/Com/ComConfig/MainTx']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComBitPosition')).toEqual(['0']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComBitSize')).toEqual(['16']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComSignalEndianness')).toEqual(['LITTLE_ENDIAN']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComSignalType')).toEqual(['UINT16']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComSystemTemplateSystemSignalRef')).toEqual(['/Pdus/SpeedPdu/VehicleSpeed']);

		/*[ECUC_Com_00232, SWS_Com_00767] writing the sent signal sends its DIRECT I-PDU once*/
		expect(at('Com/ComConfig/VehicleSpeed', 'ComTransferProperty')).toEqual(['TRIGGERED_WITHOUT_REPETITION']);

		/*[ECUC_PduR_00339] [ECUC_PduR_00353] [ECUC_PduR_00354]*/
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_Route', 'PduRSrcPduRRef')).toEqual(['/SensorEcu_Bsw/PduR/PduRRoutingPaths/SpeedPdu_FromCom']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_Route', 'PduRDestPduRRef')).toEqual(['/SensorEcu_Bsw/PduR/PduRRoutingPaths/SpeedPdu_ToCanIf']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_ToCanIf', 'PduRTransmissionConfirmation')).toEqual(['true']);

		/*[ECUC_CanIf_00592] [ECUC_CanIf_00591] [ECUC_CanIf_00627]*/
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfTxPduCanId')).toEqual(['256']);
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfTxPduId')).toEqual(['0']);
		expect(at('CanIf/CanIfInitCfg/Hoh/SpeedFrame_Hth', 'CanIfHthIdSymRef')).toEqual(['/SensorEcu_Bsw/Can/CanConfigSet/SpeedFrame_Tx']);

		/*[ECUC_CanIf_00590, 00527, ECUC_PduR_00322] the id type, PduR above, and the id PduR gets back in the confirmation*/
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfTxPduCanIdType')).toEqual(['STANDARD_CAN']);
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfTxPduUserTxConfirmationUL')).toEqual(['PDUR']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_ToCanIf', 'PduRDestPduHandleId')).toEqual(['0']);

		/*what VanGoghTools' CanIf doesn't have is switched off*/
		for (const name of ['CanIfPublicMultipleDrvSupport', 'CanIfTriggerTransmitSupport', 'CanIfWakeupSupport'])
		{
			expect(at('CanIf/CanIfPublicCfg', name), name).toEqual(['false']);
		}

		/*[ECUC_Can_00327] [ECUC_Can_00065] [ECUC_Can_00005]*/
		expect(at('Can/CanConfigSet/SpeedFrame_Tx', 'CanObjectType')).toEqual(['TRANSMIT']);
		expect(at('Can/CanConfigSet/SpeedFrame_Tx', 'CanIdType')).toEqual(['STANDARD']);
		expect(at('Can/CanConfigSet/VehicleCan_Channel/Baudrate_500k', 'CanControllerBaudRate')).toEqual(['500']);
	});


	it('derives the dashboard\'s receive chain, CAN hardware object up to Com', () =>
	{
		const result = derive('/Ecus/DashboardEcu');
		const at = (path: string, name: string): string[] => valuesIn(result.text, `/DashboardEcu_Bsw/${path}`, name);

		expect(result.issues).toEqual([]);
		expect(at('Can/CanConfigSet/SpeedFrame_Rx', 'CanObjectType')).toEqual(['RECEIVE']);

		/*[ECUC_Can_00469, ECUC_Can_00470] exactly the frame's 11 bit id gets through*/
		expect(at('Can/CanConfigSet/SpeedFrame_Rx/Filter', 'CanHwFilterCode')).toEqual(['256']);
		expect(at('Can/CanConfigSet/SpeedFrame_Rx/Filter', 'CanHwFilterMask')).toEqual(['2047']);
		expect(at('CanIf/CanIfInitCfg/Hoh/SpeedFrame_Hrh', 'CanIfHrhIdSymRef')).toEqual(['/DashboardEcu_Bsw/Can/CanConfigSet/SpeedFrame_Rx']);

		/*[ECUC_CanIf_00598] [ECUC_CanIf_00596] [ECUC_CanIf_00599]*/
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfRxPduCanId')).toEqual(['256']);
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfRxPduCanIdType')).toEqual(['STANDARD_NO_FD_CAN']);
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfRxPduDataLength')).toEqual(['2']);
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfRxPduUserRxIndicationUL')).toEqual(['PDUR']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_Route', 'PduRSrcPduRRef')).toEqual(['/DashboardEcu_Bsw/PduR/PduRRoutingPaths/SpeedPdu_FromCanIf']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_ToCom', 'PduRTransmissionConfirmation')).toEqual(['false']);
		expect(at('Com/ComConfig/SpeedPdu', 'ComIPduDirection')).toEqual(['RECEIVE']);
		expect(at('Com/ComConfig/SpeedPdu', 'ComIPduMainFunctionRef')).toEqual(['/DashboardEcu_Bsw/Com/ComConfig/MainRx']);
		/*the dashboard's only sent I-PDU is the warning*/
		expect(at('Com/ComConfig/WarningPdu', 'ComIPduMainFunctionRef')).toEqual(['/DashboardEcu_Bsw/Com/ComConfig/MainTx']);
		expect(result.text.split('/DashboardEcu_Bsw/Com/ComConfig/MainTx<')).toHaveLength(2);
	});


	it('maps the sensor\'s init event onto Task_Init and its 10 ms event onto Task_10ms with a cyclic 10 ms alarm, below Task_Startup and Task_Bsw', () =>
	{
		const result = derive('/Ecus/SensorEcu');
		const at = (path: string, name: string): string[] => valuesIn(result.text, `/SensorEcu_Bsw/${path}`, name);
		const os = '/SensorEcu_Bsw/Os';

		expect(result.issues).toEqual([]);
		expect(checkRteConfig(loadModel([...EXAMPLE, { name: 'Bsw.arxml', text: result.text }]).model)).toEqual([]);

		/*[ECUC_Os_00075] startup, init, the BSW, then the periodic task; [ECUC_Os_00404] the period for the RTE*/
		expect(at('Os/Task_Startup', 'OsTaskPriority')).toEqual(['3']);
		expect(at('Os/Task_Init', 'OsTaskPriority')).toEqual(['2']);
		expect(at('Os/Task_Bsw', 'OsTaskPriority')).toEqual(['1']);
		expect(at('Os/Task_10ms', 'OsTaskPriority')).toEqual(['0']);
		expect(at('Os/Task_10ms', 'OsTaskPeriod')).toEqual(['0.01']);

		/*[SWS_EcuM_02806, ECUC_Os_00080] only the startup task starts by itself; [SWS_Rte_06761] Rte_Start activates Task_Init*/
		expect(at('Os/Task_Startup/OsTaskAutostart', 'OsTaskAppModeRef')).toEqual([`${os}/OSDEFAULTAPPMODE`]);
		expect(result.text.split('<SHORT-NAME>OsTaskAutostart</SHORT-NAME>')).toHaveLength(2);

		/*the BSW main functions every 10 ms, the period derive gives them (ComMainTxTimeBase and the like)*/
		expect(at('Os/Alarm_Bsw/OsAlarmAction/OsAlarmActivateTask', 'OsAlarmActivateTaskRef')).toEqual([`${os}/Task_Bsw`]);
		expect(at('Os/Alarm_Bsw/OsAlarmAutostart', 'OsAlarmCycleTime')).toEqual(['10']);

		/*[ECUC_Com_00165] the handle the RTE passes to Com_SendSignal [SWS_Rte_03007]; a COM callback only for the received warning*/
		expect(at('Com/ComConfig/VehicleSpeed', 'ComHandleId')).toEqual(['0']);
		expect(at('Rte/ComUser/ComUserModuleCnf/OverSpeed', 'ComUserCbkHandleId')).toEqual(['0']);
		expect(result.text.split('/RteComUser/ComUserModuleCnf/ComUserSignal<')).toHaveLength(2);
		expect(at('Os/SystemTimer', 'OsSecondsPerTick')).toEqual(['0.001']);

		/*[ECUC_Os_00005, ECUC_Os_00008, ECUC_Os_00010, ECUC_Os_00012] 10 ticks of 1 ms, then every 10 ticks*/
		expect(at('Os/Alarm_10ms', 'OsAlarmCounterRef')).toEqual([`${os}/SystemTimer`]);
		expect(at('Os/Alarm_10ms/OsAlarmAction/OsAlarmActivateTask', 'OsAlarmActivateTaskRef')).toEqual([`${os}/Task_10ms`]);
		expect(at('Os/Alarm_10ms/OsAlarmAutostart', 'OsAlarmAlarmTime')).toEqual(['10']);
		expect(at('Os/Alarm_10ms/OsAlarmAutostart', 'OsAlarmCycleTime')).toEqual(['10']);

		/*[ECUC_Rte_09004, ECUC_Rte_09019, ECUC_Rte_09021, ECUC_Rte_09023, ECUC_Rte_09024]*/
		expect(at('Rte/Sensor', 'RteSoftwareComponentInstanceRef')).toEqual(['/Compositions/VehicleSpeed/Sensor']);
		expect(at('Rte/Sensor/Ev_10ms', 'RteEventRef')).toEqual(['/Swcs/SpeedSensor/SpeedSensor_Behavior/Ev_10ms']);
		expect(at('Rte/Sensor/Ev_10ms', 'RteMappedToTaskRef')).toEqual([`${os}/Task_10ms`]);
		expect(at('Rte/Sensor/Ev_10ms', 'RtePositionInTask')).toEqual(['0']);
		expect(at('Rte/Sensor/Ev_10ms', 'RteUsedOsAlarmRef')).toEqual([`${os}/Alarm_10ms`]);
		expect(at('Rte/Sensor/Ev_Init', 'RteMappedToTaskRef')).toEqual([`${os}/Task_Init`]);
		expect(at('Rte/Sensor/Ev_Init', 'RteUsedOsAlarmRef')).toEqual([]);
	});


	it('maps the dashboard\'s data-received event onto Task_DataReceived, the lowest priority, without an alarm of its own', () =>
	{
		const result = derive('/Ecus/DashboardEcu');
		const at = (path: string, name: string): string[] => valuesIn(result.text, `/DashboardEcu_Bsw/${path}`, name);

		expect(checkRteConfig(loadModel([...EXAMPLE, { name: 'Bsw.arxml', text: result.text }]).model)).toEqual([]);
		expect(at('Os/Task_DataReceived', 'OsTaskPriority')).toEqual(['0']);
		expect(at('Os/Task_Bsw', 'OsTaskPriority')).toEqual(['1']);
		expect(at('Os/Task_Init', 'OsTaskPriority')).toEqual(['2']);
		expect(at('Rte/Dashboard/Ev_SpeedReceived', 'RteMappedToTaskRef')).toEqual(['/DashboardEcu_Bsw/Os/Task_DataReceived']);

		/*[ECUC_Com_10028, ECUC_Com_10033, ECUC_Com_10035, ECUC_Com_10025] COM calls Rte_COMCbk when VehicleSpeed arrives [SWS_Rte_04616]*/
		const user = 'Rte/ComUser/ComUserModuleCnf';

		expect(at(`${user}/Rte_COMCbk`, 'ComUserCallbackName')).toEqual(['Rte_COMCbk']);
		expect(at(`${user}/Rte_COMCbk`, 'ComUserCallbackType')).toEqual(['COM_RX_ACK']);
		expect(at(`${user}/VehicleSpeed`, 'ComUserCbkHandleId')).toEqual(['0']);
		expect(at(`${user}/VehicleSpeed`, 'ComUserCallbackRef')).toEqual([`/DashboardEcu_Bsw/${user}/Rte_COMCbk`]);
		expect(at(`${user}/VehicleSpeed`, 'ComUserSystemTemplateSystemSignalRef')).toEqual(['/Pdus/SpeedPdu/VehicleSpeed']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComHandleId')).toEqual(['0']);

		/*[ECUC_Com_00232] only a sent signal triggers an I-PDU*/
		expect(at('Com/ComConfig/VehicleSpeed', 'ComTransferProperty')).toEqual([]);
		expect(result.text.match(/<SHORT-NAME>Alarm_\w+<\/SHORT-NAME>/g)).toEqual(['<SHORT-NAME>Alarm_Bsw</SHORT-NAME>']);
	});


	it('configures EcuM: the default application mode and the init lists, Det first, then the stack bottom up, in INDEX order [SWS_EcuM_02559, TPS_ECUC_06072]', () =>
	{
		const result = derive('/Ecus/SensorEcu');
		const common = '/SensorEcu_Bsw/EcuM/EcuMConfiguration/EcuMCommonConfiguration';
		const at = (path: string, name: string): string[] => valuesIn(result.text, `${common}/${path}`, name);
		const items = (list: string): string[] => [...result.text.slice(result.text.indexOf(`<SHORT-NAME>${list}</SHORT-NAME>`)).matchAll(/<SHORT-NAME>(\w+)<\/SHORT-NAME>\n\s*<INDEX>(\d+)<\/INDEX>/g)]
			.map((match) => `${match[2] ?? ''}:${match[1] ?? ''}`);

		expect(result.issues).toEqual([]);
		expect(valuesIn(result.text, common, 'EcuMDefaultAppMode')).toEqual(['/SensorEcu_Bsw/Os/OSDEFAULTAPPMODE']);
		expect(items('EcuMDriverInitListZero')[0]).toBe('0:Det');
		expect(items('EcuMDriverInitListOne').slice(0, 4)).toEqual(['0:Can', '1:CanIf', '2:PduR', '3:Com']);
		expect(at('EcuMDriverInitListOne/Com', 'EcuMModuleRef')).toEqual(['/SensorEcu_Bsw/Com']);
		expect(at('EcuMDriverInitListOne/Com', 'EcuMModuleParameter')).toEqual(['NULL_PTR']);
	});


	it('refuses a period that isn\'t a whole millisecond and an event kind the layout doesn\'t map [SWS_Rte_CONSTR_09123, SWS_Rte_02254]', () =>
	{
		const odd = withChange('SpeedSensor.arxml', '<PERIOD>0.01</PERIOD>', '<PERIOD>0.0025</PERIOD>');
		const background = withChange('SpeedSensor.arxml', '<INIT-EVENT>', '<BACKGROUND-EVENT>').map((file) => ({ ...file, text: file.text.replace('</INIT-EVENT>', '</BACKGROUND-EVENT>') }));

		expect(() => derive('/Ecus/SensorEcu', odd)).toThrow('"/Swcs/SpeedSensor/SpeedSensor_Behavior/Ev_10ms" runs every 0.0025 s, but the virtual ECU\'s system tick is 1 ms');
		expect(() => derive('/Ecus/SensorEcu', odd)).toThrow('[SWS_Rte_CONSTR_09123]');
		expect(() => derive('/Ecus/SensorEcu', background)).toThrow('"/Swcs/SpeedSensor/SpeedSensor_Behavior/Ev_Init" is a BACKGROUND-EVENT; "vgt config derive" maps init, timing and data-received events so far.');
	});


	it('gives the same file for the same model, and lists the profile values with their reason', () =>
	{
		const first = derive('/Ecus/SensorEcu');

		expect(derive('/Ecus/SensorEcu').text).toBe(first.text);
		expect(first.written).toContainEqual({ tag: 'profile', path: '/SensorEcu_Bsw/Can/CanConfigSet/VehicleCan_Channel/CanRxProcessing', value: 'POLLING', note: 'the virtual ECU polls, it has no interrupts' });
		expect(first.written.filter((item) => item.note !== undefined).every((item) => item.note !== '')).toBe(true);
	});


	it('picks the smallest PduIdType and PduLengthType base types that fit the ECU\'s Pdus, and adds Det [SWS_Comtype_00014, SWS_Comtype_00017, ECUC_Det_00003]', () =>
	{
		const pdus = '/SensorEcu_Bsw/EcuC/EcucConfigSet/EcucPduCollection';
		const lengthOf = (bytes: number): string[] => valuesIn(derive('/Ecus/SensorEcu', withChange('Network.arxml', '<LENGTH>2</LENGTH>', `<LENGTH>${bytes}</LENGTH>`)).text, pdus, 'PduLengthTypeEnum');
		const text = derive('/Ecus/SensorEcu').text;

		expect(valuesIn(text, pdus, 'PduIdTypeEnum')).toEqual(['UINT8']);
		expect(valuesIn(text, pdus, 'PduLengthTypeEnum')).toEqual(['UINT8']);
		expect(lengthOf(255)).toEqual(['UINT8']);
		expect(lengthOf(256)).toEqual(['UINT16']);
		expect(lengthOf(65536)).toEqual(['UINT32']);
		expect(valuesIn(text, '/SensorEcu_Bsw/Det/DetGeneral', 'DetVersionInfoApi')).toEqual(['false']);
	});


	it('follows the mapping\'s byte order and the signal\'s length [ECUC_Com_00157, ECUC_Com_00158]', () =>
	{
		const bigEndian = derive('/Ecus/SensorEcu', withNetwork('MOST-SIGNIFICANT-BYTE-LAST', 'MOST-SIGNIFICANT-BYTE-FIRST'));
		const byte = derive('/Ecus/SensorEcu', withNetwork('<LENGTH>16</LENGTH>', '<LENGTH>8</LENGTH>'));

		expect(valuesIn(bigEndian.text, '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed', 'ComSignalEndianness')).toEqual(['BIG_ENDIAN']);

		/*the data stays a uint16, sent in the lower 8 bits [SWS_Com_00098]*/
		expect(valuesIn(byte.text, '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed', 'ComSignalType')).toEqual(['UINT16']);
		expect(valuesIn(byte.text, '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed', 'ComBitSize')).toEqual(['8']);
	});


	it('types a signal from the SWC data it carries, through TYPE_REFERENCEs, and from its length when no SWC on the ECU has it [ECUC_Com_00127, TPS_SystemTemplate ISignal.length]', () =>
	{
		const dataTypes = EXAMPLE.find((file) => file.name === 'DataTypes.arxml')?.text ?? '';
		const retyped = (from: string, to: string): { name: string; text: string }[] =>
			EXAMPLE.map((file) => ((file.name === 'DataTypes.arxml') ? { name: file.name, text: dataTypes.replaceAll(`>${from}<`, `>${to}<`).replaceAll(`/DataTypes/${from}<`, `/DataTypes/${to}<`) } : file));

		/*OverSpeed_T redefines uint8, which becomes boolean; VehicleSpeed_T redefines uint16, which becomes sint16*/
		const boolean = derive('/Ecus/DashboardEcu', retyped('uint8', 'boolean'));
		const signed = derive('/Ecus/SensorEcu', retyped('uint16', 'sint16'));

		expect(valuesIn(boolean.text, '/DashboardEcu_Bsw/Com/ComConfig/OverSpeed', 'ComSignalType')).toEqual(['BOOLEAN']);
		expect(valuesIn(signed.text, '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed', 'ComSignalType')).toEqual(['SINT16']);

		/*the receiver side of the dashboard's speed has data too, found through the connector*/
		expect(valuesIn(derive('/Ecus/DashboardEcu', retyped('uint16', 'sint16')).text, '/DashboardEcu_Bsw/Com/ComConfig/VehicleSpeed', 'ComSignalType')).toEqual(['SINT16']);

		/*SensorEcu receives OverSpeed but no SWC there reads it: the length decides, 16 bits -> UINT16, not uint8's UINT8*/
		const longer = derive('/Ecus/SensorEcu', withNetwork('<LENGTH>8</LENGTH>', '<LENGTH>16</LENGTH>'));

		expect(valuesIn(longer.text, '/SensorEcu_Bsw/Com/ComConfig/OverSpeed', 'ComSignalType')).toEqual(['UINT16']);
	});


	it('refuses an existing file, an unknown ECU and an ECU without frames, and says why', () =>
	{
		const existing = { name: 'Bsw.arxml', text: derive('/Ecus/SensorEcu').text };
		const ecuNew: AuthorAction = { kind: 'ecu', path: '/Ecus/SpareEcu' };
		const network = author({ files: EXAMPLE, target: 'Network.arxml', schema, subtypes }, ecuNew).text;
		const withSpare = EXAMPLE.map((file) => ((file.name === 'Network.arxml') ? { name: file.name, text: network } : file));

		expect(() => derive('/Ecus/DashboardEcu', [...EXAMPLE, existing])).toThrow('Bsw.arxml already exists. "vgt config derive" writes a new file');
		expect(() => derive('/Ecus/Nope')).toThrow('"/Ecus/Nope" isn\'t an ECU-INSTANCE of this model');
		expect(() => derive('/Ecus/SpareEcu', withSpare)).toThrow('"/Ecus/SpareEcu" sends and receives no frames');
	});
});
