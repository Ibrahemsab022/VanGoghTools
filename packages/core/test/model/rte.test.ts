/***************************************************************************************************
 * @file:           rte.test.ts
 * @brief:          Tests for the RTE configuration checks: every RTE event mapped onto a task that fits it
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           17-11-2026
 * Last Update:     10:14 PM, Wednesday, November 18, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { checkRteConfig } from '../../src/model/rte.js';
import type { ModelIssue } from '../../src/model/types.js';
import { lineColumnOf } from '../../src/xml/parse.js';


/******************* Helpers *******************/

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const MODEL = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml', 'Composition.arxml'].map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));
const D = '/VanGoghTools/EcucDefs';
const EVENTS = '/Swcs/SpeedSensor/SpeedSensor_Behavior';

/*a container value with parameters, references and sub-containers*/
function box(name: string, definition: string, inner: string, dest = 'ECUC-PARAM-CONF-CONTAINER-DEF'): string
{
	return `<ECUC-CONTAINER-VALUE><SHORT-NAME>${name}</SHORT-NAME><DEFINITION-REF DEST="${dest}">${definition}</DEFINITION-REF>${inner}</ECUC-CONTAINER-VALUE>`;
}

function float(definition: string, value: string): string
{
	return `<PARAMETER-VALUES><ECUC-NUMERICAL-PARAM-VALUE><DEFINITION-REF DEST="ECUC-FLOAT-PARAM-DEF">${definition}</DEFINITION-REF><VALUE>${value}</VALUE></ECUC-NUMERICAL-PARAM-VALUE></PARAMETER-VALUES>`;
}

function ref(definition: string, target: string, dest = 'ECUC-CONTAINER-VALUE', tag = 'ECUC-REFERENCE-DEF'): string
{
	return `<ECUC-REFERENCE-VALUE><DEFINITION-REF DEST="${tag}">${definition}</DEFINITION-REF><VALUE-REF DEST="${dest}">${target}</VALUE-REF></ECUC-REFERENCE-VALUE>`;
}

/*one event mapped onto a task at a position, optionally activated by an alarm*/
function mapping(name: string, event: string, eventTag: string, task: string, position: number, alarm?: string): string
{
	const m = `${D}/Rte/RteSwComponentInstance/RteEventToTaskMapping`;
	const refs = ref(`${m}/RteEventRef`, `${EVENTS}/${event}`, eventTag, 'ECUC-FOREIGN-REFERENCE-DEF') + ref(`${m}/RteMappedToTaskRef`, `/SensorEcu_Bsw/Os/${task}`)
		+ ((alarm === undefined) ? '' : ref(`${m}/RteUsedOsAlarmRef`, `/SensorEcu_Bsw/Os/${alarm}`));

	return box(name, m, `<PARAMETER-VALUES><ECUC-NUMERICAL-PARAM-VALUE><DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">${m}/RtePositionInTask</DEFINITION-REF><VALUE>${position}</VALUE></ECUC-NUMERICAL-PARAM-VALUE></PARAMETER-VALUES><REFERENCE-VALUES>${refs}</REFERENCE-VALUES>`);
}

const INIT = mapping('Ev_Init', 'Ev_Init', 'INIT-EVENT', 'Task_Init', 0);
const TIMING = mapping('Ev_10ms', 'Ev_10ms', 'TIMING-EVENT', 'Task_10ms', 0, 'Alarm_10ms');

/*SensorEcu's Os (two tasks, one alarm) and Rte (the Sensor instance with its two events mapped)*/
function config(mappings = INIT + TIMING, period = '0.01', alarmTask = 'Task_10ms'): { name: string; text: string }
{
	const task = (name: string, inner: string): string => box(name, `${D}/Os/OsTask`, inner);
	const action = box('OsAlarmAction', `${D}/Os/OsAlarm/OsAlarmAction`, `<SUB-CONTAINERS>${box('OsAlarmActivateTask', `${D}/Os/OsAlarm/OsAlarmAction/OsAlarmActivateTask`, `<REFERENCE-VALUES>${ref(`${D}/Os/OsAlarm/OsAlarmAction/OsAlarmActivateTask/OsAlarmActivateTaskRef`, `/SensorEcu_Bsw/Os/${alarmTask}`)}</REFERENCE-VALUES>`)}</SUB-CONTAINERS>`, 'ECUC-CHOICE-CONTAINER-DEF');
	const instance = box('Sensor', `${D}/Rte/RteSwComponentInstance`, `<REFERENCE-VALUES>${ref(`${D}/Rte/RteSwComponentInstance/RteSoftwareComponentInstanceRef`, '/Compositions/VehicleSpeed/Sensor', 'SW-COMPONENT-PROTOTYPE', 'ECUC-FOREIGN-REFERENCE-DEF')}</REFERENCE-VALUES><SUB-CONTAINERS>${mappings}</SUB-CONTAINERS>`);

	return { name: 'SensorEcu_Bsw.arxml', text: `<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES><AR-PACKAGE><SHORT-NAME>SensorEcu_Bsw</SHORT-NAME><ELEMENTS>
<ECUC-MODULE-CONFIGURATION-VALUES><SHORT-NAME>Os</SHORT-NAME><DEFINITION-REF DEST="ECUC-MODULE-DEF">${D}/Os</DEFINITION-REF><CONTAINERS>
${box('Alarm_10ms', `${D}/Os/OsAlarm`, `<SUB-CONTAINERS>${action}</SUB-CONTAINERS>`)}
${task('Task_10ms', float(`${D}/Os/OsTask/OsTaskPeriod`, period))}
${task('Task_Init', '')}
</CONTAINERS></ECUC-MODULE-CONFIGURATION-VALUES>
<ECUC-MODULE-CONFIGURATION-VALUES><SHORT-NAME>Rte</SHORT-NAME><DEFINITION-REF DEST="ECUC-MODULE-DEF">${D}/Rte</DEFINITION-REF><CONTAINERS>
${instance}
</CONTAINERS></ECUC-MODULE-CONFIGURATION-VALUES>
</ELEMENTS></AR-PACKAGE></AR-PACKAGES></AUTOSAR>
` };
}

function issuesOf(file: { name: string; text: string }): ModelIssue[]
{
	return checkRteConfig(loadModel([...MODEL, file]).model);
}

/*exactly one issue, of this severity, citing this ID, at the start of the snippet*/
function expectOnly(file: { name: string; text: string }, severity: ModelIssue['severity'], id: string, snippet: string): ModelIssue
{
	const issues = issuesOf(file);

	expect(issues).toHaveLength(1);
	expect(issues[0]).toMatchObject({ severity, file: file.name, ...lineColumnOf(file.text, file.text.indexOf(snippet)) });
	expect(issues[0]?.message).toContain(id);

	return issues[0] as ModelIssue;
}


/******************* Tests *******************/

describe('checkRteConfig', () =>
{
	it('accepts every event of the instance mapped onto a fitting task', () =>
	{
		expect(issuesOf(config())).toEqual([]);
	});


	it('[SWS_Rte_02254] warns about an event of the instance that no mapping covers, naming it', () =>
	{
		const issue = expectOnly(config(INIT), 'warning', 'SWS_Rte_02254', '<ECUC-CONTAINER-VALUE><SHORT-NAME>Sensor<');

		expect(issue.message).toContain(`${EVENTS}/Ev_10ms`);
	});


	it('[ECUC_Rte_09005, ECUC_Rte_09019] refuses an RteEventRef to an event of another component type', () =>
	{
		const other = INIT.replace(`${EVENTS}/Ev_Init`, '/Swcs/Dashboard/Dashboard_Behavior/Ev_Init');

		expectOnly(config(other + TIMING + INIT.replace('<SHORT-NAME>Ev_Init<', '<SHORT-NAME>Ev_Init2<').replace('<VALUE>0</VALUE>', '<VALUE>1</VALUE>')), 'error', 'ECUC_Rte_09019', `<ECUC-REFERENCE-VALUE><DEFINITION-REF DEST="ECUC-FOREIGN-REFERENCE-DEF">${D}/Rte/RteSwComponentInstance/RteEventToTaskMapping/RteEventRef</DEFINITION-REF><VALUE-REF DEST="INIT-EVENT">/Swcs/Dashboard`);
	});


	it('[SWS_Rte_CONSTR_09123] refuses a timing event whose period isn\'t a whole multiple of the task\'s period', () =>
	{
		const issue = expectOnly(config(INIT + TIMING, '0.02'), 'error', 'SWS_Rte_CONSTR_09123', `<ECUC-REFERENCE-VALUE><DEFINITION-REF DEST="ECUC-FOREIGN-REFERENCE-DEF">${D}/Rte/RteSwComponentInstance/RteEventToTaskMapping/RteEventRef</DEFINITION-REF><VALUE-REF DEST="TIMING-EVENT">${EVENTS}/Ev_10ms`);

		expect(issue.message).toContain('0.02');
		expect(issuesOf(config(INIT + TIMING, '0.005'))).toEqual([]);
	});


	it('[SWS_Rte_07517, ECUC_Rte_09023] refuses two runnables at the same position of one task', () =>
	{
		const second = mapping('Ev_Init', 'Ev_Init', 'INIT-EVENT', 'Task_10ms', 0);
		const text = config(second + TIMING);

		expectOnly(text, 'error', 'SWS_Rte_07517', '<ECUC-CONTAINER-VALUE><SHORT-NAME>Ev_10ms<');
	});


	it('[ECUC_Rte_09024] refuses an alarm that activates a different task than the one the event is mapped to', () =>
	{
		const issue = expectOnly(config(INIT + TIMING, '0.01', 'Task_Init'), 'error', 'ECUC_Rte_09024', '<ECUC-REFERENCE-VALUE><DEFINITION-REF DEST="ECUC-REFERENCE-DEF">/VanGoghTools/EcucDefs/Rte/RteSwComponentInstance/RteEventToTaskMapping/RteUsedOsAlarmRef');

		expect(issue.message).toContain('/SensorEcu_Bsw/Os/Task_Init');
	});
});


describe('checkRteConfig - COM callbacks for received data (the vehicle-speed example)', () =>
{
	const ALL = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard', 'Composition', 'Network', 'SensorEcu_Bsw', 'DashboardEcu_Bsw'].map((name) => ({ name: `${name}.arxml`, text: readFileSync(new URL(`${name}.arxml`, EXAMPLE_URL), 'utf8') }));

	it('accepts the derived configurations of both ECUs', () =>
	{
		expect(checkRteConfig(loadModel(ALL).model)).toEqual([]);
	});


	it('[SWS_Rte_01292] warns about a data-received event on received data that no ComUserSignal reports', () =>
	{
		const files = ALL.map((file) => ((file.name !== 'DashboardEcu_Bsw.arxml') ? file : { name: file.name, text: file.text.replace(/<ECUC-CONTAINER-VALUE>\s*<SHORT-NAME>VehicleSpeed<\/SHORT-NAME>\s*<DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">\/VanGoghTools\/EcucDefs\/Rte\/RteComUser\/ComUserModuleCnf\/ComUserSignal<\/DEFINITION-REF>[\s\S]*?<\/ECUC-CONTAINER-VALUE>/, '') }));
		const issues = checkRteConfig(loadModel(files).model);

		expect(files.find((file) => file.name === 'DashboardEcu_Bsw.arxml')?.text).not.toContain('ComUserModuleCnf/ComUserSignal<');
		expect(issues).toHaveLength(1);
		expect(issues[0]).toMatchObject({ severity: 'warning', file: 'DashboardEcu_Bsw.arxml' });
		expect(issues[0]?.message).toContain('/Swcs/Dashboard/Dashboard_Behavior/Ev_SpeedReceived');
		expect(issues[0]?.message).toContain('SWS_Rte_01292');
	});


	it('doesn\'t need a system description: ECUs without a SYSTEM have no received data to check', () =>
	{
		const network = ALL.find((file) => file.name === 'Network.arxml')?.text ?? '';
		const noSystem = network.replace(/<SYSTEM>[\s\S]*<\/SYSTEM>/, '');

		expect(noSystem).not.toContain('<SYSTEM>');
		expect(() => checkRteConfig(loadModel(ALL.map((file) => ((file.name === 'Network.arxml') ? { name: file.name, text: noSystem } : file))).model)).not.toThrow();
	});
});
