/***************************************************************************************************
 * @file:           mapping.test.ts
 * @brief:          Tests for the system mapping: SWC to ECU, data element to system signal, and their checks
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           10-11-2026
 * Last Update:     09:03 PM, Tuesday, November 10, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { checkMappings, readSystemMappings } from '../../src/model/mapping.js';
import { checkReferences } from '../../src/model/references.js';
import type { ModelIssue } from '../../src/model/types.js';
import { fixture, where } from './helpers.js';


/******************* Helpers *******************/

const SOURCE = fixture('mapping.arxml').text;

/*the Unit mapping as written in the fixture, reused to build broken copies*/
const UNIT_MAPPING = SOURCE.slice(SOURCE.lastIndexOf('<SENDER-RECEIVER-TO-SIGNAL-MAPPING>'), SOURCE.lastIndexOf('</SENDER-RECEIVER-TO-SIGNAL-MAPPING>') + '</SENDER-RECEIVER-TO-SIGNAL-MAPPING>'.length);
const SENSOR_TO_A = SOURCE.slice(SOURCE.indexOf('<SWC-TO-ECU-MAPPING>'), SOURCE.indexOf('</SWC-TO-ECU-MAPPING>') + '</SWC-TO-ECU-MAPPING>'.length);

function issuesOf(text: string): ModelIssue[]
{
	return checkMappings(loadModel([{ name: 'mapping.arxml', text }]).model);
}

/*the IDs cited by a list of issues, e.g. ['constr_3263']*/
function ids(issues: readonly ModelIssue[]): string[]
{
	return issues.map((issue) => /\[([^\]]+)\]\.?$/.exec(issue.message)?.[1] ?? issue.message);
}

/*one more SWC-TO-ECU-MAPPING after the given one, changed by edit*/
function extraSwMapping(edit: (block: string) => string): string
{
	return SOURCE.replace(SENSOR_TO_A, `${SENSOR_TO_A}\n                ${edit(SENSOR_TO_A)}`);
}

/*one more data mapping after the Unit one, changed by edit*/
function extraDataMapping(edit: (block: string) => string): string
{
	return SOURCE.replace(UNIT_MAPPING, `${UNIT_MAPPING}\n                ${edit(UNIT_MAPPING)}`);
}


/******************* Tests *******************/

describe('readSystemMappings', () =>
{
	it('reads the root, the SWC to ECU mappings and the data mappings of each system', () =>
	{
		const [mappings] = readSystemMappings(loadModel([{ name: 'mapping.arxml', text: SOURCE }]).model);

		expect(mappings).toMatchObject({ systemPath: '/Sys/Car', rootPrototypePath: '/Sys/Car/Car_Root', rootCompositionPath: '/Comps/Top' });
		expect(mappings?.swMappings.map((item) => [item.path, item.components.map((ref) => [ref.contextCompositionPath, ref.targetPath]), item.ecuPath])).toEqual([
			['/Sys/Car/Car_Mapping/Sensor_To_A', [['/Sys/Car/Car_Root', '/Comps/Top/Sensor']], '/Ecus/A'],
			['/Sys/Car/Car_Mapping/Display_To_B', [['/Sys/Car/Car_Root', '/Comps/Top/Display']], '/Ecus/B'],
		]);
		expect(mappings?.dataMappings.map((item) => [item.dataElement?.contextComponentPaths, item.dataElement?.portPath, item.dataElement?.dataPath, item.systemSignalPath])).toEqual([
			[['/Comps/Top/Sensor'], '/Swcs/Sensor/TempOut', '/Interfaces/Temp_If/Temp', '/Sig/Temp_System'],
			[['/Comps/Top/Sensor'], '/Swcs/Sensor/TempOut', '/Interfaces/Temp_If/Unit', '/Sig/Unit_System'],
		]);
	});
});


describe('checkMappings', () =>
{
	it('accepts the fixture', () =>
	{
		const { model } = loadModel([{ name: 'mapping.arxml', text: SOURCE }]);

		expect(checkMappings(model)).toEqual([]);
		expect(checkReferences(model)).toEqual([]);
	});


	it('refuses the same component mapped to the same ECU twice [constr_3263]', () =>
	{
		const text = extraSwMapping((block) => block.replace('Sensor_To_A<', 'Sensor_To_A2<'));

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			...where(text, '<COMPONENT-IREF>', 1),
			message: '"/Sys/Car/Car_Mapping/Sensor_To_A2" maps "/Comps/Top/Sensor" to "/Ecus/A" again, "/Sys/Car/Car_Mapping/Sensor_To_A" already does. No two SwcToEcuMappings may have the same component and ECU [constr_3263].',
		})]);
	});


	it('maps a component to one ECU only [TPS_SYST_01001]', () =>
	{
		const text = extraSwMapping((block) => block.replace('Sensor_To_A<', 'Sensor_To_B<').replace('>/Ecus/A<', '>/Ecus/B<'));

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			...where(text, '<COMPONENT-IREF>', 1),
			message: '"/Comps/Top/Sensor" is mapped to "/Ecus/B" by "/Sys/Car/Car_Mapping/Sensor_To_B", but "/Sys/Car/Car_Mapping/Sensor_To_A" maps it to "/Ecus/A" already. A component runs on one ECU [TPS_SYST_01001].',
		})]);
	});


	it('finds the component through the system\'s root composition [TPS_SystemTemplate Table B.1, Table B.3]', () =>
	{
		const noContext = SOURCE.replace(/\s*<CONTEXT-COMPOSITION-REF DEST="ROOT-SW-COMPOSITION-PROTOTYPE">\/Sys\/Car\/Car_Root<\/CONTEXT-COMPOSITION-REF>(\s*<TARGET-COMPONENT-REF)/, '$1');

		expect(issuesOf(noContext)).toEqual([expect.objectContaining({
			...where(noContext, '<COMPONENT-IREF>'),
			message: 'This instance reference has no CONTEXT-COMPOSITION-REF. Inside a system, a component is found through the system\'s root, so it has to reference "/Sys/Car/Car_Root" [TPS_SystemTemplate Table B.1].',
		})]);

		const outside = SOURCE.replace('<TARGET-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">/Comps/Top/Sensor<', '<TARGET-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">/Comps/Other/Lone<');

		expect(issuesOf(outside)).toEqual([expect.objectContaining({
			...where(outside, '<COMPONENT-IREF>'),
			message: '"/Comps/Other/Lone" isn\'t a component of "/Comps/Top", the root composition of system "/Sys/Car". Only components inside the root can be mapped [TPS_SystemTemplate Table B.1].',
		})]);

		const nested = SOURCE.replace('/Sys/Car/Car_Root</CONTEXT-COMPOSITION-REF>\n                      <TARGET', '/Sys/Car/Car_Root</CONTEXT-COMPOSITION-REF>\n                      <CONTEXT-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">/Comps/Top/Display</CONTEXT-COMPONENT-REF>\n                      <TARGET');

		expect(ids(issuesOf(nested))).toEqual(['TPS_SystemTemplate Table B.1']);
		expect(issuesOf(nested)[0]?.message).toContain('isn\'t supported yet');

		const wrongRoot = SOURCE.replace(UNIT_MAPPING, UNIT_MAPPING.replace('>/Sys/Car/Car_Root<', '>/Sys/Car<'));

		expect(issuesOf(wrongRoot)).toEqual([expect.objectContaining({
			...where(wrongRoot, '<DATA-ELEMENT-IREF>', 1),
			message: 'This instance reference has "/Sys/Car" as CONTEXT-COMPOSITION-REF. Inside a system, a component is found through the system\'s root, so it has to reference "/Sys/Car/Car_Root" [TPS_SystemTemplate Table B.3].',
		})]);
	});


	it('wants the port on the component\'s type and the data element in the port\'s interface [TPS_SystemTemplate Table B.3]', () =>
	{
		const port = SOURCE.replace(UNIT_MAPPING, UNIT_MAPPING.replace('<CONTEXT-PORT-REF DEST="P-PORT-PROTOTYPE">/Swcs/Sensor/TempOut<', '<CONTEXT-PORT-REF DEST="R-PORT-PROTOTYPE">/Swcs/Display/TempIn<'));
		const portIssues = issuesOf(port);

		expect(portIssues[0]).toEqual(expect.objectContaining({
			...where(port, '<DATA-ELEMENT-IREF>', 1),
			message: '"/Swcs/Display/TempIn" isn\'t a port of "/Swcs/Sensor", the type of component "/Comps/Top/Sensor" [TPS_SystemTemplate Table B.3].',
		}));

		const data = SOURCE.replace(UNIT_MAPPING, UNIT_MAPPING.replace('>/Interfaces/Temp_If/Unit<', '>/Interfaces/Other_If/X<'));

		expect(issuesOf(data)[0]).toEqual(expect.objectContaining({
			...where(data, '<DATA-ELEMENT-IREF>', 1),
			message: '"/Interfaces/Other_If/X" isn\'t a data element of "/Interfaces/Temp_If", the interface of port "/Swcs/Sensor/TempOut" [TPS_SystemTemplate Table B.3].',
		}));
	});


	it('maps data of the root\'s own port through the root as context composition (ECU extract outer ports) [constr_5328, Table B.3]', () =>
	{
		/*the root composition gets its own P-port, and a mapping on it: no CONTEXT-COMPONENT-REF*/
		const addPort = (text: string): string => text.replace('<SHORT-NAME>Top</SHORT-NAME>', '<SHORT-NAME>Top</SHORT-NAME>\n          <PORTS>\n            <P-PORT-PROTOTYPE>\n              <SHORT-NAME>Out</SHORT-NAME>\n              <PROVIDED-INTERFACE-TREF DEST="SENDER-RECEIVER-INTERFACE">/Interfaces/Temp_If</PROVIDED-INTERFACE-TREF>\n            </P-PORT-PROTOTYPE>\n          </PORTS>');
		const outer = (port: string): string => extraDataMapping((block) => block
			.replace(/\s*<CONTEXT-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">\/Comps\/Top\/Sensor<\/CONTEXT-COMPONENT-REF>/, '')
			.replace('<CONTEXT-PORT-REF DEST="P-PORT-PROTOTYPE">/Swcs/Sensor/TempOut<', `<CONTEXT-PORT-REF DEST="P-PORT-PROTOTYPE">${port}<`));

		expect(issuesOf(addPort(outer('/Comps/Top/Out')))).toEqual([]);

		const wrong = outer('/Swcs/Sensor/TempOut');

		expect(issuesOf(wrong)).toEqual([expect.objectContaining({
			...where(wrong, '<DATA-ELEMENT-IREF>', 2),
			message: '"/Swcs/Sensor/TempOut" isn\'t a port of "/Comps/Top", the type of component "/Sys/Car/Car_Root" [TPS_SystemTemplate Table B.3].',
		})]);
	});


	it('doesn\'t map data of a PR-port [constr_5055]', () =>
	{
		const text = extraDataMapping((block) => block.replace('<CONTEXT-PORT-REF DEST="P-PORT-PROTOTYPE">/Swcs/Sensor/TempOut<', '<CONTEXT-PORT-REF DEST="PR-PORT-PROTOTYPE">/Swcs/Sensor/TempBoth<'));

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			...where(text, '<DATA-ELEMENT-IREF>', 2),
			message: '"/Swcs/Sensor/TempBoth" is a PR-port. Data of a PR-port can\'t be mapped to a system signal, AUTOSAR doesn\'t support PR-ports between ECUs [constr_5055].',
		})]);
	});


	it('maps provided data to one system signal only [constr_3501]', () =>
	{
		const text = extraDataMapping((block) => block.replace('>/Sig/Unit_System<', '>/Sig/Other_System<'));

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			...where(text, '<DATA-ELEMENT-IREF>', 2),
			message: '"Unit" of port "/Swcs/Sensor/TempOut" on component "/Comps/Top/Sensor" is mapped to "/Sig/Unit_System" and to "/Sig/Other_System". Provided data goes to one system signal only [constr_3501].',
		})]);

		/*the same mapping written twice isn't a second signal*/
		expect(issuesOf(extraDataMapping((block) => block))).toEqual([]);
	});


	it('flags data that crosses ECUs without a data mapping [TPS_SYST_01030, TPS_SystemTemplate §14.2.3]', () =>
	{
		const text = SOURCE.replace(UNIT_MAPPING, '').replace(/\n\s*\n/, '\n');

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			...where(text, '<ASSEMBLY-SW-CONNECTOR>'),
			message: 'Connector "/Comps/Top/Temp" links "/Comps/Top/Sensor" (on "/Ecus/A") to "/Comps/Top/Display" (on "/Ecus/B"), so its data element "Unit" travels over the network, but no SENDER-RECEIVER-TO-SIGNAL-MAPPING says which system signal carries it. Map it, e.g. "vgt map data <file.arxml> /Sys/Car Sensor/TempOut/Unit --signal </Path/To/SystemSignal>" [TPS_SYST_01030, TPS_SystemTemplate §14.2.3].',
		})]);

		/*both on one ECU: the RTE connects them locally, no signal needed*/
		expect(issuesOf(text.replace('<ECU-INSTANCE-REF DEST="ECU-INSTANCE">/Ecus/B<', '<ECU-INSTANCE-REF DEST="ECU-INSTANCE">/Ecus/A<'))).toEqual([]);

		/*no SWC is mapped yet: nothing to tell [TPS_SYST_05000]*/
		expect(issuesOf(text.replace(/<SW-MAPPINGS>[\s\S]*<\/SW-MAPPINGS>/, ''))).toEqual([]);

		/*a mapping on the receiver side carries it as well (TPS_SystemTemplate §5.2.1: the P- or the R-port is enough)*/
		const receiver = SOURCE.replace(UNIT_MAPPING, UNIT_MAPPING
			.replace('>/Comps/Top/Sensor<', '>/Comps/Top/Display<')
			.replace('<CONTEXT-PORT-REF DEST="P-PORT-PROTOTYPE">/Swcs/Sensor/TempOut<', '<CONTEXT-PORT-REF DEST="R-PORT-PROTOTYPE">/Swcs/Display/TempIn<'));

		expect(issuesOf(receiver)).toEqual([]);
	});
});
