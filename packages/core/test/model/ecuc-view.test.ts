/***************************************************************************************************
 * @file:           ecuc-view.test.ts
 * @brief:          Tests for readEcucConfig: values next to their definitions, spec IDs, ranges, literals, candidates
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     08:02 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { readEcucConfig } from '../../src/model/ecuc-view.js';
import type { EcucContainerView, EcucModuleView } from '../../src/model/ecuc-view.js';
import { loadModel } from '../../src/model/load.js';


/******************* Helpers *******************/

/*a file of examples/interior-light as a loadModel input*/
function example(name: string): { name: string; text: string }
{
	return { name, text: readFileSync(new URL(`../../../../examples/interior-light/${name}`, import.meta.url), 'utf8') };
}


/*a container anywhere below the modules, by path*/
function container(modules: readonly EcucModuleView[], path: string): EcucContainerView | undefined
{
	const walk = (list: readonly EcucContainerView[]): EcucContainerView | undefined =>
	{
		for (const item of list)
		{
			const found = (item.path === path) ? item : walk(item.containers);

			if (found !== undefined)
			{
				return found;
			}
		}

		return undefined;
	};

	return walk(modules.flatMap((module) => module.containers));
}


/*one ComIPdu without any value, inside a Com module of its own*/
const EMPTY_PDU = `<?xml version="1.0" encoding="UTF-8"?>
<AUTOSAR xmlns="http://autosar.org/schema/r4.0">
  <AR-PACKAGES>
    <AR-PACKAGE>
      <SHORT-NAME>Ecu_Bsw</SHORT-NAME>
      <ELEMENTS>
        <ECUC-MODULE-CONFIGURATION-VALUES>
          <SHORT-NAME>Com</SHORT-NAME>
          <DEFINITION-REF DEST="ECUC-MODULE-DEF">/VanGoghTools/EcucDefs/Com</DEFINITION-REF>
          <CONTAINERS>
            <ECUC-CONTAINER-VALUE>
              <SHORT-NAME>ComConfig</SHORT-NAME>
              <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/VanGoghTools/EcucDefs/Com/ComConfig</DEFINITION-REF>
              <SUB-CONTAINERS>
                <ECUC-CONTAINER-VALUE>
                  <SHORT-NAME>Pdu</SHORT-NAME>
                  <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">/VanGoghTools/EcucDefs/Com/ComConfig/ComIPdu</DEFINITION-REF>
                </ECUC-CONTAINER-VALUE>
              </SUB-CONTAINERS>
            </ECUC-CONTAINER-VALUE>
          </CONTAINERS>
        </ECUC-MODULE-CONFIGURATION-VALUES>
      </ELEMENTS>
    </AR-PACKAGE>
  </AR-PACKAGES>
</AUTOSAR>
`;


/******************* Tests *******************/

describe('readEcucConfig', () =>
{
	const modules = readEcucConfig(loadModel([example('BodyEcu_Bsw.arxml'), example('Network.arxml')]).model);


	it('lists the modules in file order, each with its definition and file', () =>
	{
		expect(modules.map((module) => module.name)).toEqual(['EcuC', 'Com', 'PduR', 'CanIf', 'Can', 'Det', 'Os', 'Rte', 'EcuM']);
		expect(modules.find((module) => module.name === 'Com')).toMatchObject({ path: '/BodyEcu_Bsw/Com', file: 'BodyEcu_Bsw.arxml', definition: { path: '/VanGoghTools/EcucDefs/Com', tag: 'ECUC-MODULE-DEF' } });
	});


	it('gives each parameter its definition, spec ID, literals and current value (ECUC_Com_00493, TPS_ECUC_02036)', () =>
	{
		const pdu = container(modules, '/BodyEcu_Bsw/Com/ComConfig/DoorPdu');
		const direction = pdu?.fields.find((field) => field.definition.name === 'ComIPduDirection');

		expect(direction).toMatchObject({
			kind: 'parameter',
			values: ['RECEIVE'],
			candidates: [],
			definition: { tag: 'ECUC-ENUMERATION-PARAM-DEF', specId: 'ECUC_Com_00493', lower: 1, upper: 1, literals: ['RECEIVE', 'SEND'], description: 'Whether Com sends or receives this I-PDU.' },
		});
	});


	it('gives integers their range as written (TPS_ECUC_02027)', () =>
	{
		const handle = container(modules, '/BodyEcu_Bsw/Com/ComConfig/DoorPdu')?.fields.find((field) => field.definition.name === 'ComIPduHandleId');

		expect(handle).toMatchObject({ values: ['0'], definition: { tag: 'ECUC-INTEGER-PARAM-DEF', min: '0', max: '65535' } });
	});


	it('lists every value of a reference and the containers it may point at (TPS_ECUC_02038)', () =>
	{
		const signals = container(modules, '/BodyEcu_Bsw/Com/ComConfig/DoorPdu')?.fields.find((field) => field.definition.name === 'ComIPduSignalRef');
		const door = (name: string): string => `/BodyEcu_Bsw/Com/ComConfig/${name}`;

		expect(signals?.kind).toBe('reference');
		expect(signals?.definition.upper).toBeNull();
		expect(signals?.values).toEqual(['FrontLeft', 'FrontRight', 'RearLeft', 'RearRight'].map(door));
		expect(signals?.candidates).toEqual(expect.arrayContaining([...['FrontLeft', 'FrontRight', 'RearLeft', 'RearRight'].map(door), door('LampState')]));
	});


	it('lets a choice reference point at a container of any of its destinations (TPS_ECUC_03029)', () =>
	{
		const main = container(modules, '/BodyEcu_Bsw/Com/ComConfig/DoorPdu')?.fields.find((field) => field.definition.name === 'ComIPduMainFunctionRef');

		expect(main?.values).toEqual(['/BodyEcu_Bsw/Com/ComConfig/MainRx']);
		expect(main?.candidates).toEqual(expect.arrayContaining(['/BodyEcu_Bsw/Com/ComConfig/MainRx', '/BodyEcu_Bsw/Com/ComConfig/MainTx']));
	});


	it('lets a foreign reference point at elements of its destination type (TPS_ECUC_02042)', () =>
	{
		const foreign = modules.flatMap((module) => module.containers).flatMap(function all(item: EcucContainerView): EcucContainerView[] { return [item, ...item.containers.flatMap(all)]; })
			.flatMap((item) => item.fields).find((field) => field.definition.tag === 'ECUC-FOREIGN-REFERENCE-DEF' && field.values.length > 0);
		const value = foreign?.values[0] ?? '';

		expect(foreign?.candidates).toContain(value);
	});


	it('shows a mandatory parameter that has no value yet with no values, and the containers a holder can take', () =>
	{
		const own = readEcucConfig(loadModel([{ name: 'Ecu_Bsw.arxml', text: EMPTY_PDU }]).model);
		const pdu = container(own, '/Ecu_Bsw/Com/ComConfig/Pdu');
		const config = container(own, '/Ecu_Bsw/Com/ComConfig');

		expect(pdu?.fields.find((field) => field.definition.name === 'ComIPduDirection')).toMatchObject({ values: [], definition: { lower: 1 } });
		expect(config?.allowed.find((item) => item.name === 'ComIPdu')).toMatchObject({ count: 1, lower: 0, upper: null });
		expect(own[0]?.allowed.find((item) => item.name === 'ComConfig')).toMatchObject({ count: 1, lower: 1, upper: 1 });
	});


	it('keeps a container whose definition is unknown, without fields', () =>
	{
		const text = EMPTY_PDU.replace('/VanGoghTools/EcucDefs/Com/ComConfig/ComIPdu<', '/VanGoghTools/EcucDefs/Com/ComConfig/NoSuch<');
		const pdu = container(readEcucConfig(loadModel([{ name: 'Ecu_Bsw.arxml', text }]).model), '/Ecu_Bsw/Com/ComConfig/Pdu');

		expect(pdu).toMatchObject({ definition: null, fields: [], allowed: [] });
	});
});
