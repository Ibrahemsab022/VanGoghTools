/***************************************************************************************************
 * @file:           derive.real.test.ts
 * @brief:          Tests for deriving an ECU's BSW configuration from its extract (vgt config derive), real R22-11 schema
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           14-11-2026
 * Last Update:     09:20 PM, Saturday, November 14, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { beforeAll, describe, expect, it } from 'vitest';

import { author, type AuthorAction, type AuthorResult } from '../../src/model/author.js';
import { checkEcucValues, loadBundledDefinitions } from '../../src/model/ecuc.js';
import { loadModel } from '../../src/model/load.js';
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
		expect(at('Com/ComConfig/SpeedPdu', 'ComIPduMainFunctionRef')).toEqual(['/SensorEcu_Bsw/Com/ComConfig/MainTx']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComBitPosition')).toEqual(['0']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComBitSize')).toEqual(['16']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComSignalEndianness')).toEqual(['LITTLE_ENDIAN']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComSignalType')).toEqual(['UINT16']);
		expect(at('Com/ComConfig/VehicleSpeed', 'ComSystemTemplateSystemSignalRef')).toEqual(['/Pdus/SpeedPdu/VehicleSpeed']);

		/*[ECUC_PduR_00339] [ECUC_PduR_00353] [ECUC_PduR_00354]*/
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_Route', 'PduRSrcPduRRef')).toEqual(['/SensorEcu_Bsw/PduR/PduRRoutingPaths/SpeedPdu_FromCom']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_Route', 'PduRDestPduRRef')).toEqual(['/SensorEcu_Bsw/PduR/PduRRoutingPaths/SpeedPdu_ToCanIf']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_ToCanIf', 'PduRTransmissionConfirmation')).toEqual(['true']);

		/*[ECUC_CanIf_00592] [ECUC_CanIf_00591] [ECUC_CanIf_00627]*/
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfTxPduCanId')).toEqual(['256']);
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfTxPduId')).toEqual(['0']);
		expect(at('CanIf/CanIfInitCfg/Hoh/SpeedFrame_Hth', 'CanIfHthIdSymRef')).toEqual(['/SensorEcu_Bsw/Can/CanConfigSet/SpeedFrame_Tx']);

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
		expect(at('CanIf/CanIfInitCfg/Hoh/SpeedFrame_Hrh', 'CanIfHrhIdSymRef')).toEqual(['/DashboardEcu_Bsw/Can/CanConfigSet/SpeedFrame_Rx']);

		/*[ECUC_CanIf_00598] [ECUC_CanIf_00596] [ECUC_CanIf_00599]*/
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfRxPduCanId')).toEqual(['256']);
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfRxPduCanIdType')).toEqual(['STANDARD_NO_FD_CAN']);
		expect(at('CanIf/CanIfInitCfg/SpeedPdu', 'CanIfRxPduDataLength')).toEqual(['2']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_Route', 'PduRSrcPduRRef')).toEqual(['/DashboardEcu_Bsw/PduR/PduRRoutingPaths/SpeedPdu_FromCanIf']);
		expect(at('PduR/PduRRoutingPaths/SpeedPdu_ToCom', 'PduRTransmissionConfirmation')).toEqual(['false']);
		expect(at('Com/ComConfig/SpeedPdu', 'ComIPduDirection')).toEqual(['RECEIVE']);
		expect(at('Com/ComConfig/SpeedPdu', 'ComIPduMainFunctionRef')).toEqual(['/DashboardEcu_Bsw/Com/ComConfig/MainRx']);
		expect(result.text).not.toContain('MainTx');
	});


	it('gives the same file for the same model, and lists the profile values with their reason', () =>
	{
		const first = derive('/Ecus/SensorEcu');

		expect(derive('/Ecus/SensorEcu').text).toBe(first.text);
		expect(first.written).toContainEqual({ tag: 'profile', path: '/SensorEcu_Bsw/Can/CanConfigSet/VehicleCan_Channel/CanRxProcessing', value: 'POLLING', note: 'the virtual ECU polls, it has no interrupts' });
		expect(first.written.filter((item) => item.note !== undefined).every((item) => item.note !== '')).toBe(true);
	});


	it('follows the mapping\'s byte order and the signal\'s length [ECUC_Com_00157, ECUC_Com_00127]', () =>
	{
		const bigEndian = derive('/Ecus/SensorEcu', withNetwork('MOST-SIGNIFICANT-BYTE-LAST', 'MOST-SIGNIFICANT-BYTE-FIRST'));
		const byte = derive('/Ecus/SensorEcu', withNetwork('<LENGTH>16</LENGTH>', '<LENGTH>8</LENGTH>'));

		expect(valuesIn(bigEndian.text, '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed', 'ComSignalEndianness')).toEqual(['BIG_ENDIAN']);
		expect(valuesIn(byte.text, '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed', 'ComSignalType')).toEqual(['UINT8']);
		expect(valuesIn(byte.text, '/SensorEcu_Bsw/Com/ComConfig/VehicleSpeed', 'ComBitSize')).toEqual(['8']);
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
