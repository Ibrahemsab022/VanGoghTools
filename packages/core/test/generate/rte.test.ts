/***************************************************************************************************
 * @file:           rte.test.ts
 * @brief:          Tests for the RTE generator: Rte.c, Rte_Main.h and Rte_Cbk.h of one ECU
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           18-11-2026
 * Last Update:     07:15 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { generateRte } from '../../src/generate/rte.js';
import { VERSION } from '../../src/index.js';


/******************* Helpers *******************/

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const EXAMPLE = readdirSync(EXAMPLE_URL).filter((name) => name.endsWith('.arxml')).sort().map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));

/*the example with one text replaced in one file*/
function withChange(name: string, from: string | RegExp, to: string): { name: string; text: string }[]
{
	return EXAMPLE.map((file) =>
	{
		if (file.name !== name)
		{
			return file;
		}

		const text = file.text.replace(from, to);

		expect(text).not.toBe(file.text);
		return { name, text };
	});
}

/*the text of one generated file of an ECU*/
function fileOf(ecu: string, name: string, inputs = EXAMPLE): string
{
	const result = generateRte(inputs, `/${ecu}_Bsw`, VERSION);

	expect(result.issues).toEqual([]);
	return result.files.find((file) => file.name === name)?.text ?? '';
}


/******************* Tests *******************/

describe('generateRte: the vehicle-speed example (golden files)', () =>
{
	it.each(['SensorEcu', 'DashboardEcu'])('%s: exactly the committed files in rte/', (ecu) =>
	{
		const result = generateRte(EXAMPLE, `/${ecu}_Bsw`, VERSION);

		expect(result.issues).toEqual([]);
		expect(result.files.map((file) => file.name)).toEqual(['Rte.c', 'Rte_Cbk.h', 'Rte_Main.h']);
		expect(readdirSync(new URL(`rte/${ecu}/`, EXAMPLE_URL)).sort()).toEqual(['Rte.c', 'Rte_Cbk.h', 'Rte_Main.h']);

		for (const file of result.files)
		{
			expect(file.text, file.name).toBe(readFileSync(new URL(`rte/${ecu}/${file.name}`, EXAMPLE_URL), 'utf8'));
		}
	});


	it('gives byte-identical files on every run (rule 11)', () =>
	{
		expect(generateRte(EXAMPLE, '/DashboardEcu_Bsw', VERSION)).toEqual(generateRte(EXAMPLE, '/DashboardEcu_Bsw', VERSION));
	});
});


describe('generateRte: what Rte.c does', () =>
{
	it('[SWS_Rte_06023, SWS_Rte_03007] Rte_Write sends through Com_SendSignal with the signal\'s symbolic handle, COM_SERVICE_NOT_AVAILABLE becomes RTE_E_COM_STOPPED [SWS_Rte_07822]', () =>
	{
		const text = fileOf('SensorEcu', 'Rte.c');

		expect(text).toContain('Std_ReturnType Rte_Write_SpeedSensor_SpeedOut_Speed(VehicleSpeed_T Copy_Data)\n{');
		expect(text).toContain('Com_SendSignal(ComConf_ComSignal_VehicleSpeed, &Copy_Data)');
		expect(text).toContain('RTE_E_COM_STOPPED');
	});


	it('[SWS_Rte_03007] Rte_Read reads through Com_ReceiveSignal; COM_BUSY becomes RTE_E_COM_BUSY [SWS_Rte_01391], a stopped I-PDU group RTE_E_COM_STOPPED [SWS_Rte_06830]', () =>
	{
		const text = fileOf('DashboardEcu', 'Rte.c');

		expect(text).toContain('Std_ReturnType Rte_Read_Dashboard_SpeedIn_Speed(VehicleSpeed_T *Copy_pData)\n{');
		expect(text).toContain('Com_ReceiveSignal(ComConf_ComSignal_VehicleSpeed, Copy_pData)');
		expect(text).toContain('RTE_E_COM_BUSY');
		expect(text).toContain('RTE_E_COM_STOPPED');
	});


	it('[SWS_Rte_06761, SWS_Rte_07575] Rte_Start activates the init task and releases the timing events; Rte_Stop stops everything [SWS_Rte_02538]', () =>
	{
		const text = fileOf('SensorEcu', 'Rte.c');

		expect(text).toContain('Std_ReturnType Rte_Start(void)\n{');
		expect(text).toContain('(void)ActivateTask(Task_Init);');
		expect(text).toContain('Std_ReturnType Rte_Stop(void)\n{');
	});


	it('[SWS_Rte_06200, SWS_Rte_04557] a task body per mapped task, in its OS code section, runnables in RtePositionInTask order, ending with TerminateTask', () =>
	{
		const text = fileOf('SensorEcu', 'Rte.c');
		const body = text.slice(text.indexOf('TASK(Task_10ms)'));

		expect(text).toContain('#define OS_START_SEC_CODE\n#include "Os_MemMap.h"');
		expect(body.indexOf('SpeedSensor_Run();')).toBeGreaterThan(0);
		expect(body.indexOf('(void)TerminateTask();')).toBeGreaterThan(body.indexOf('SpeedSensor_Run();'));
		expect(text).toContain('TASK(Task_Init)');
	});


	it('[SWS_Rte_04616, SWS_Rte_01292] Rte_COMCbk marks the data-received event of the signal and activates its task', () =>
	{
		const text = fileOf('DashboardEcu', 'Rte.c');
		const callback = text.slice(text.indexOf('void Rte_COMCbk(CbkHandleIdType Copy_ComUserCbkHandleId)'));

		expect(callback).toContain('case RteConf_ComUserSignal_VehicleSpeed:');
		expect(callback).toContain('(void)ActivateTask(Task_DataReceived);');
		expect(text.slice(text.indexOf('TASK(Task_DataReceived)'))).toContain('Dashboard_OnSpeed();');
	});


	it('writes Task_Bsw: Can read, COM receive, COM send, Can write, then the controller modes, every main function the package has (SchM stand-in)', () =>
	{
		const dashboard = fileOf('DashboardEcu', 'Rte.c');
		const sensor = fileOf('SensorEcu', 'Rte.c');
		const body = (text: string): string => text.slice(text.indexOf('TASK(Task_Bsw)'), text.indexOf('(void)TerminateTask();', text.indexOf('TASK(Task_Bsw)')));

		expect(dashboard).toContain('#include "Can.h"\n#include "SchM_Com.h"');
		expect(dashboard).toContain('DeclareTask(Task_Bsw);');
		/*both ECUs send and receive now: the speed one way, the dashboard's warning the other*/
		for (const text of [dashboard, sensor])
		{
			expect(body(text)).toContain('\tCan_MainFunction_Read();\n\tCom_MainFunctionRx_MainRx();\n\tCom_MainFunctionTx_MainTx();\n\tCan_MainFunction_Write();\n\tCan_MainFunction_Mode();\n');
		}
	});


	it('writes no BSW task when Os has no task named Task_Bsw, the integrator calls the main functions then', () =>
	{
		const text = fileOf('DashboardEcu', 'Rte.c', withChange('DashboardEcu_Bsw.arxml', /Task_Bsw/g, 'Task_Other'));

		expect(text).not.toContain('Task_Bsw');
		expect(text).not.toContain('Task_Other');
		expect(text).not.toContain('SchM_Com.h');
	});


	it('[SWS_Rte_01158, SWS_Rte_01159, SWS_Rte_03796, SWS_Rte_08915] Rte_Main.h includes Rte.h and declares Rte_Start/Rte_Stop; Rte_Cbk.h includes Rte_Type.h', () =>
	{
		const main = fileOf('SensorEcu', 'Rte_Main.h');
		const cbk = fileOf('DashboardEcu', 'Rte_Cbk.h');

		expect(main).toContain('#include "Rte.h"');
		expect(main).toContain('Std_ReturnType Rte_Start(void);');
		expect(main).toContain('Std_ReturnType Rte_Stop(void);');
		expect(cbk).toContain('#include "Rte_Type.h"');
		expect(cbk).toContain('void Rte_COMCbk(CbkHandleIdType Copy_ComUserCbkHandleId);');
		/*SensorEcu receives the warning but no SWC there reads it: the callback has its case, and it starts nothing*/
		const sensor = fileOf('SensorEcu', 'Rte.c');
		const callback = sensor.slice(sensor.indexOf('void Rte_COMCbk(CbkHandleIdType Copy_ComUserCbkHandleId)'));

		expect(callback).toContain('case RteConf_ComUserSignal_OverSpeed:\n\t\t\t{\n\t\t\t\t/*OverSpeed arrived [SWS_Rte_01292]*/\n\t\t\t\tbreak;\n\t\t\t}');
		expect(callback).not.toContain('ActivateTask');
	});
});


describe('generateRte: refusals', () =>
{
	it('refuses a model with errors, e.g. an event with no task mapping, which is an error when generating [SWS_Rte_02254]', () =>
	{
		const result = generateRte(withChange('SensorEcu_Bsw.arxml', /<ECUC-CONTAINER-VALUE>\s*<SHORT-NAME>Ev_10ms<\/SHORT-NAME>[\s\S]*?<\/ECUC-CONTAINER-VALUE>/, ''), '/SensorEcu_Bsw', VERSION);

		expect(result.files).toEqual([]);
		expect(result.issues).toMatchObject([{ severity: 'error', message: expect.stringContaining('[SWS_Rte_02254]') }]);
	});


	it('refuses an API whose signal has no ComHandleId, there\'s no handle to call COM with [SWS_Rte_03007]', () =>
	{
		const noHandle = withChange('SensorEcu_Bsw.arxml', /<ECUC-NUMERICAL-PARAM-VALUE>\s*<DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">\/VanGoghTools\/EcucDefs\/Com\/ComConfig\/ComSignal\/ComHandleId<\/DEFINITION-REF>\s*<VALUE>0<\/VALUE>\s*<\/ECUC-NUMERICAL-PARAM-VALUE>/, '');
		const result = generateRte(noHandle, '/SensorEcu_Bsw', VERSION);

		expect(result.files).toEqual([]);
		expect(result.issues).toHaveLength(1);
		expect(result.issues[0]?.message).toContain('Rte_Write_SpeedSensor_SpeedOut_Speed has no COM signal with a ComHandleId');
		expect(result.issues[0]?.message).toContain('[SWS_Rte_06023, SWS_Rte_03007]');
	});


	it('refuses data that no signal carries to the other ECU: the model check says so before the generator [TPS_SYST_01030]', () =>
	{
		const result = generateRte(withChange('Network.arxml', /<SENDER-RECEIVER-TO-SIGNAL-MAPPING>[\s\S]*?<\/SENDER-RECEIVER-TO-SIGNAL-MAPPING>/, ''), '/SensorEcu_Bsw', VERSION);

		expect(result.files).toEqual([]);
		expect(result.issues.length).toBeGreaterThan(0);
		expect(result.issues.every((issue) => issue.severity === 'error')).toBe(true);
		expect(result.issues[0]?.message).toContain('TPS_SYST_01030');
	});


	it('refuses an ECU with a local connector and a component without an RTE instance [TPS_SystemTemplate 14.2.2, ECUC_Rte_09005]', () =>
	{
		const network = EXAMPLE.find((file) => file.name === 'Network.arxml')?.text ?? '';
		const start = network.indexOf('<SW-MAPPINGS>');
		const end = network.indexOf('</SW-MAPPINGS>');
		const together = withChange('Network.arxml', network.slice(start, end), network.slice(start, end).replace('/Ecus/DashboardEcu', '/Ecus/SensorEcu'));
		const messages = generateRte(together, '/SensorEcu_Bsw', VERSION).issues.map((issue) => issue.message).join('\n');

		expect(messages).toContain('/Compositions/VehicleSpeed/Dashboard runs on /Ecus/SensorEcu but has no RteSwComponentInstance');
		expect(messages).toContain('[ECUC_Rte_09005]');
		expect(messages).toContain('connects /Compositions/VehicleSpeed/Speed inside /Ecus/SensorEcu');
		expect(messages).toContain('[TPS_SystemTemplate 14.2.2]');
	});


	it('explains a package without an Rte, Os or Com configuration', () =>
	{
		expect(() => generateRte(EXAMPLE, '/Nope', VERSION)).toThrow('"/Nope" isn\'t a package of this folder.');
		expect(() => generateRte(withChange('SensorEcu_Bsw.arxml', /<ECUC-MODULE-CONFIGURATION-VALUES>\s*<SHORT-NAME>Rte<\/SHORT-NAME>[\s\S]*?<\/ECUC-MODULE-CONFIGURATION-VALUES>/, ''), '/SensorEcu_Bsw', VERSION))
			.toThrow('"/SensorEcu_Bsw" has no Rte configuration');
	});
});
