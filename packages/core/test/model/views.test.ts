/***************************************************************************************************
 * @file:           views.test.ts
 * @brief:          Tests for the typed views: SWCs and ports, S/R interfaces, data types, ECUC values
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:11 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { readEcucModuleValues, readImplementationDataTypes, readSenderReceiverInterfaces, readSwComponentTypes } from '../../src/model/views.js';
import { fixture } from './helpers.js';


/******************* SWC chain *******************/

describe('typed views - the sender/receiver chain', () =>
{
	const { model } = loadModel([fixture('swc-sender-receiver.arxml')]);


	it('follows SWC -> port -> interface -> data element -> data type', () =>
	{
		const [swc] = readSwComponentTypes(model);

		expect(swc).toMatchObject({ shortName: 'SpeedSensor', path: '/Swcs/SpeedSensor', kind: 'APPLICATION-SW-COMPONENT-TYPE' });
		expect(swc?.ports.map(({ shortName, direction, interfacePath }) => ({ shortName, direction, interfacePath })))
			.toEqual([{ shortName: 'SpeedOut', direction: 'provided', interfacePath: '/Interfaces/VehicleSpeed_If' }]);

		const [srInterface] = readSenderReceiverInterfaces(model);

		expect(srInterface?.path).toBe('/Interfaces/VehicleSpeed_If');
		expect(srInterface?.dataElements.map(({ shortName, typePath }) => ({ shortName, typePath })))
			.toEqual([{ shortName: 'Speed', typePath: '/DataTypes/uint16' }]);

		expect(readImplementationDataTypes(model).map(({ path, category }) => ({ path, category })))
			.toEqual([{ path: '/DataTypes/uint16', category: 'VALUE' }]);
	});


	it('reads required and provided-required ports across split files', () =>
	{
		const split = loadModel([fixture('split-a.arxml'), fixture('split-b.arxml')]).model;
		const [dashboard] = readSwComponentTypes(split);

		expect(dashboard?.ports.map(({ shortName, direction, interfacePath }) => ({ shortName, direction, interfacePath }))).toEqual([
			{ shortName: 'GearIn', direction: 'required', interfacePath: '/Interfaces/Gear_If' },
			{ shortName: 'RpmInOut', direction: 'providedRequired', interfacePath: '/Interfaces/Rpm_If' },
		]);

		/*one interface from each file, in file order*/
		expect(readSenderReceiverInterfaces(split).map((sr) => sr.path)).toEqual(['/Interfaces/Gear_If', '/Interfaces/Rpm_If']);
	});
});


/******************* ECUC *******************/

describe('typed views - ECUC values', () =>
{
	it('reads module, containers and parameter values with their definition paths', () =>
	{
		const { model } = loadModel([fixture('ecuc-can.arxml')]);
		const [can] = readEcucModuleValues(model);

		expect(can).toMatchObject({ shortName: 'Can', path: '/EcucConfig/Can', definitionPath: '/AUTOSAR/EcucDefs/Can' });

		const [general] = can?.containers ?? [];

		expect(general).toMatchObject({ shortName: 'CanGeneral', path: '/EcucConfig/Can/CanGeneral', definitionPath: '/AUTOSAR/EcucDefs/Can/CanGeneral' });
		expect(general?.parameters.map(({ definitionPath, kind, value }) => ({ definitionPath, kind, value }))).toEqual([
			{ definitionPath: '/AUTOSAR/EcucDefs/Can/CanGeneral/CanMainFunctionPeriod', kind: 'numerical', value: '0.01' },
			{ definitionPath: '/AUTOSAR/EcucDefs/Can/CanGeneral/CanDevErrorDetect', kind: 'numerical', value: '1' },
		]);
		expect(general?.references).toEqual([]);
		expect(general?.subContainers).toEqual([]);
	});


	it('reads sub-containers, textual parameters and reference values', () =>
	{
		const text = '<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES><AR-PACKAGE><SHORT-NAME>Cfg</SHORT-NAME><ELEMENTS>'
			+ '<ECUC-MODULE-CONFIGURATION-VALUES><SHORT-NAME>CanIf</SHORT-NAME><CONTAINERS>'
			+ '<ECUC-CONTAINER-VALUE><SHORT-NAME>CanIfInitCfg</SHORT-NAME><SUB-CONTAINERS>'
			+ '<ECUC-CONTAINER-VALUE><SHORT-NAME>Tx</SHORT-NAME>'
			+ '<PARAMETER-VALUES><ECUC-TEXTUAL-PARAM-VALUE><DEFINITION-REF DEST="ECUC-ENUMERATION-PARAM-DEF">/D/Type</DEFINITION-REF><VALUE>STATIC</VALUE></ECUC-TEXTUAL-PARAM-VALUE></PARAMETER-VALUES>'
			+ '<REFERENCE-VALUES><ECUC-REFERENCE-VALUE><DEFINITION-REF DEST="ECUC-REFERENCE-DEF">/D/Pdu</DEFINITION-REF><VALUE-REF DEST="ECUC-CONTAINER-VALUE">/Cfg/CanIf/CanIfInitCfg</VALUE-REF></ECUC-REFERENCE-VALUE></REFERENCE-VALUES>'
			+ '</ECUC-CONTAINER-VALUE></SUB-CONTAINERS></ECUC-CONTAINER-VALUE></CONTAINERS></ECUC-MODULE-CONFIGURATION-VALUES>'
			+ '</ELEMENTS></AR-PACKAGE></AR-PACKAGES></AUTOSAR>';

		const [canIf] = readEcucModuleValues(loadModel([{ name: 'canif.arxml', text }]).model);
		const tx = canIf?.containers[0]?.subContainers[0];

		expect(tx?.path).toBe('/Cfg/CanIf/CanIfInitCfg/Tx');
		expect(tx?.parameters.map(({ kind, value }) => ({ kind, value }))).toEqual([{ kind: 'textual', value: 'STATIC' }]);
		expect(tx?.references.map(({ definitionPath, valuePath }) => ({ definitionPath, valuePath }))).toEqual([{ definitionPath: '/D/Pdu', valuePath: '/Cfg/CanIf/CanIfInitCfg' }]);
	});
});
