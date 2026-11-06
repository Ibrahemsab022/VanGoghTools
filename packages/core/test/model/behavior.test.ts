/***************************************************************************************************
 * @file:           behavior.test.ts
 * @brief:          Tests for SWC internal behavior: runnables, RTE events, data access, and their checks
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     08:07 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { checkBehaviors, readInternalBehaviors } from '../../src/model/behavior.js';
import { loadModel } from '../../src/model/load.js';
import { checkReferences } from '../../src/model/references.js';
import { where } from './helpers.js';


/******************* Helpers *******************/

const EXAMPLE = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml'].map((name) =>
	({ name, text: readFileSync(new URL(`../../../../examples/vehicle-speed/${name}`, import.meta.url), 'utf8') }));


/*
 * a small model to break on purpose: interfaces /If/SR (data D), /If/Other (data X), /If/CS (client/server),
 * SWC /Swcs/Swc with ports Out (P, SR), In (R, SR), Both (PR, SR), CsOut (P, CS), and /Swcs/Foreign with port F
 */
function model(behavior: string, swcTag = 'APPLICATION-SW-COMPONENT-TYPE'): { name: string; text: string }
{
	const text = '<AUTOSAR xmlns="http://autosar.org/schema/r4.0">\n<AR-PACKAGES>\n'
		+ '<AR-PACKAGE><SHORT-NAME>If</SHORT-NAME><ELEMENTS>\n'
		+ '<SENDER-RECEIVER-INTERFACE><SHORT-NAME>SR</SHORT-NAME><DATA-ELEMENTS><VARIABLE-DATA-PROTOTYPE><SHORT-NAME>D</SHORT-NAME></VARIABLE-DATA-PROTOTYPE></DATA-ELEMENTS></SENDER-RECEIVER-INTERFACE>\n'
		+ '<SENDER-RECEIVER-INTERFACE><SHORT-NAME>Other</SHORT-NAME><DATA-ELEMENTS><VARIABLE-DATA-PROTOTYPE><SHORT-NAME>X</SHORT-NAME></VARIABLE-DATA-PROTOTYPE></DATA-ELEMENTS></SENDER-RECEIVER-INTERFACE>\n'
		+ '<CLIENT-SERVER-INTERFACE><SHORT-NAME>CS</SHORT-NAME></CLIENT-SERVER-INTERFACE>\n'
		+ '</ELEMENTS></AR-PACKAGE>\n'
		+ '<AR-PACKAGE><SHORT-NAME>Swcs</SHORT-NAME><ELEMENTS>\n'
		+ `<${swcTag}><SHORT-NAME>Swc</SHORT-NAME><PORTS>\n`
		+ '<P-PORT-PROTOTYPE><SHORT-NAME>Out</SHORT-NAME><PROVIDED-INTERFACE-TREF DEST="SENDER-RECEIVER-INTERFACE">/If/SR</PROVIDED-INTERFACE-TREF></P-PORT-PROTOTYPE>\n'
		+ '<R-PORT-PROTOTYPE><SHORT-NAME>In</SHORT-NAME><REQUIRED-INTERFACE-TREF DEST="SENDER-RECEIVER-INTERFACE">/If/SR</REQUIRED-INTERFACE-TREF></R-PORT-PROTOTYPE>\n'
		+ '<PR-PORT-PROTOTYPE><SHORT-NAME>Both</SHORT-NAME><PROVIDED-REQUIRED-INTERFACE-TREF DEST="SENDER-RECEIVER-INTERFACE">/If/SR</PROVIDED-REQUIRED-INTERFACE-TREF></PR-PORT-PROTOTYPE>\n'
		+ '<P-PORT-PROTOTYPE><SHORT-NAME>CsOut</SHORT-NAME><PROVIDED-INTERFACE-TREF DEST="CLIENT-SERVER-INTERFACE">/If/CS</PROVIDED-INTERFACE-TREF></P-PORT-PROTOTYPE>\n'
		+ `</PORTS>\n<INTERNAL-BEHAVIORS><SWC-INTERNAL-BEHAVIOR><SHORT-NAME>Beh</SHORT-NAME>\n${behavior}\n</SWC-INTERNAL-BEHAVIOR></INTERNAL-BEHAVIORS>\n`
		+ `</${swcTag}>\n`
		+ '<APPLICATION-SW-COMPONENT-TYPE><SHORT-NAME>Foreign</SHORT-NAME><PORTS><P-PORT-PROTOTYPE><SHORT-NAME>F</SHORT-NAME><PROVIDED-INTERFACE-TREF DEST="SENDER-RECEIVER-INTERFACE">/If/SR</PROVIDED-INTERFACE-TREF></P-PORT-PROTOTYPE></PORTS>\n'
		+ '<INTERNAL-BEHAVIORS><SWC-INTERNAL-BEHAVIOR><SHORT-NAME>FBeh</SHORT-NAME><RUNNABLES><RUNNABLE-ENTITY><SHORT-NAME>FRun</SHORT-NAME><SYMBOL>FRun</SYMBOL></RUNNABLE-ENTITY></RUNNABLES></SWC-INTERNAL-BEHAVIOR></INTERNAL-BEHAVIORS></APPLICATION-SW-COMPONENT-TYPE>\n'
		+ '</ELEMENTS></AR-PACKAGE>\n</AR-PACKAGES>\n</AUTOSAR>\n';

	return { name: 'beh.arxml', text };
}


/*a runnable with one variable access in the given role, pointing at port/data*/
function runnableWith(role: string, port: string, data = '/If/SR/D', portDest = 'P-PORT-PROTOTYPE'): string
{
	return '<RUNNABLES><RUNNABLE-ENTITY><SHORT-NAME>Run</SHORT-NAME>'
		+ `<${role}><VARIABLE-ACCESS><SHORT-NAME>Acc</SHORT-NAME><ACCESSED-VARIABLE><AUTOSAR-VARIABLE-IREF>`
		+ `<PORT-PROTOTYPE-REF DEST="${portDest}">${port}</PORT-PROTOTYPE-REF>`
		+ `<TARGET-DATA-PROTOTYPE-REF DEST="VARIABLE-DATA-PROTOTYPE">${data}</TARGET-DATA-PROTOTYPE-REF>`
		+ `</AUTOSAR-VARIABLE-IREF></ACCESSED-VARIABLE></VARIABLE-ACCESS></${role}>`
		+ '<SYMBOL>Run</SYMBOL></RUNNABLE-ENTITY></RUNNABLES>';
}


/*runs the behavior checks on one inline file*/
function issuesOf(file: { name: string; text: string }): ReturnType<typeof checkBehaviors>
{
	return checkBehaviors(loadModel([file]).model);
}


/******************* Views *******************/

describe('readInternalBehaviors - the vehicle-speed example', () =>
{
	const { model: example, issues } = loadModel(EXAMPLE);
	const behaviors = readInternalBehaviors(example);


	it('loads cleanly and has no reference or behavior problems', () =>
	{
		expect(issues).toEqual([]);
		expect(checkReferences(example)).toEqual([]);
		expect(checkBehaviors(example)).toEqual([]);
	});


	it('reads both behaviors with their runnables', () =>
	{
		expect(behaviors.map(({ path, swcPath }) => ({ path, swcPath }))).toEqual([
			{ path: '/Swcs/SpeedSensor/SpeedSensor_Behavior', swcPath: '/Swcs/SpeedSensor' },
			{ path: '/Swcs/Dashboard/Dashboard_Behavior', swcPath: '/Swcs/Dashboard' },
		]);
		expect(behaviors[0]?.runnables.map(({ shortName, symbol, minimumStartInterval, canBeInvokedConcurrently }) =>
			({ shortName, symbol, minimumStartInterval, canBeInvokedConcurrently }))).toEqual([
			{ shortName: 'SpeedSensor_Init', symbol: 'SpeedSensor_Init', minimumStartInterval: 0, canBeInvokedConcurrently: false },
			{ shortName: 'SpeedSensor_Run', symbol: 'SpeedSensor_Run', minimumStartInterval: 0, canBeInvokedConcurrently: false },
		]);
	});


	it('reads the events: init, a 10 ms timer, and a data-received event with its port and data element', () =>
	{
		const sensorEvents = behaviors[0]?.events.map(({ kind, periodSeconds, startOnEventPath }) => ({ kind, periodSeconds, startOnEventPath }));
		const received = behaviors[1]?.events[1];

		expect(sensorEvents).toEqual([
			{ kind: 'init', periodSeconds: undefined, startOnEventPath: '/Swcs/SpeedSensor/SpeedSensor_Behavior/SpeedSensor_Init' },
			{ kind: 'timing', periodSeconds: 0.01, startOnEventPath: '/Swcs/SpeedSensor/SpeedSensor_Behavior/SpeedSensor_Run' },
		]);
		expect(received).toMatchObject({ kind: 'dataReceived', tag: 'DATA-RECEIVED-EVENT', portPath: '/Swcs/Dashboard/SpeedIn', dataElementPath: '/Interfaces/VehicleSpeed_If/Speed' });
	});


	it('reads what each runnable sends and receives', () =>
	{
		const send = behaviors[0]?.runnables[1]?.dataSendPoints;
		const receive = behaviors[1]?.runnables[1]?.dataReceivePointsByArgument;

		expect(send?.map(({ shortName, portPath, dataElementPath }) => ({ shortName, portPath, dataElementPath })))
			.toEqual([{ shortName: 'Send_Speed', portPath: '/Swcs/SpeedSensor/SpeedOut', dataElementPath: '/Interfaces/VehicleSpeed_If/Speed' }]);
		expect(receive?.map(({ portPath }) => portPath)).toEqual(['/Swcs/Dashboard/SpeedIn']);
	});


	it('lists events it doesn\'t model yet as "other", without complaining', () =>
	{
		const file = model('<EVENTS><OPERATION-INVOKED-EVENT><SHORT-NAME>Op</SHORT-NAME></OPERATION-INVOKED-EVENT></EVENTS>');
		const [behavior] = readInternalBehaviors(loadModel([file]).model);

		expect(behavior?.events).toEqual([expect.objectContaining({ kind: 'other', tag: 'OPERATION-INVOKED-EVENT' })]);
		expect(issuesOf(file)).toEqual([]);
	});
});


/******************* Rules *******************/

describe('checkBehaviors - one test per rule', () =>
{
	it('only atomic SWCs may have runnables (TPS_SWCT_01098)', () =>
	{
		const file = model('<RUNNABLES><RUNNABLE-ENTITY><SHORT-NAME>R</SHORT-NAME><SYMBOL>R</SYMBOL></RUNNABLE-ENTITY></RUNNABLES>', 'COMPOSITION-SW-COMPONENT-TYPE');

		expect(issuesOf(file)).toEqual([expect.objectContaining({ severity: 'error', ...where(file.text, '<SWC-INTERNAL-BEHAVIOR>'), message: expect.stringContaining('TPS_SWCT_01098') as unknown })]);
	});


	it('every runnable needs a SYMBOL (constr_1936)', () =>
	{
		const file = model('<RUNNABLES><RUNNABLE-ENTITY><SHORT-NAME>NoSym</SHORT-NAME></RUNNABLE-ENTITY></RUNNABLES>');

		expect(issuesOf(file)).toEqual([expect.objectContaining({ severity: 'error', ...where(file.text, '<RUNNABLE-ENTITY><SHORT-NAME>NoSym'), message: expect.stringContaining('constr_1936') as unknown })]);
	});


	it('a timing event needs a PERIOD greater than 0 (constr_2031)', () =>
	{
		const runnable = '<RUNNABLES><RUNNABLE-ENTITY><SHORT-NAME>R</SHORT-NAME><SYMBOL>R</SYMBOL></RUNNABLE-ENTITY></RUNNABLES>';
		const start = '<START-ON-EVENT-REF DEST="RUNNABLE-ENTITY">/Swcs/Swc/Beh/R</START-ON-EVENT-REF>';
		const missing = model(`<EVENTS><TIMING-EVENT><SHORT-NAME>T</SHORT-NAME>${start}</TIMING-EVENT></EVENTS>${runnable}`);
		const zero = model(`<EVENTS><TIMING-EVENT><SHORT-NAME>T</SHORT-NAME>${start}<PERIOD>0</PERIOD></TIMING-EVENT></EVENTS>${runnable}`);
		const text = model(`<EVENTS><TIMING-EVENT><SHORT-NAME>T</SHORT-NAME>${start}<PERIOD>fast</PERIOD></TIMING-EVENT></EVENTS>${runnable}`);

		expect(issuesOf(missing)).toEqual([expect.objectContaining({ ...where(missing.text, '<TIMING-EVENT>'), message: expect.stringContaining('constr_2031') as unknown })]);
		expect(issuesOf(zero)).toEqual([expect.objectContaining({ ...where(zero.text, '<PERIOD>'), message: expect.stringContaining('constr_2031') as unknown })]);
		expect(issuesOf(text)).toEqual([expect.objectContaining({ ...where(text.text, '<PERIOD>'), message: expect.stringContaining('"fast"') as unknown })]);
	});


	it('a data-received event needs its DATA-IREF (constr_1943)', () =>
	{
		const file = model('<EVENTS><DATA-RECEIVED-EVENT><SHORT-NAME>E</SHORT-NAME></DATA-RECEIVED-EVENT></EVENTS>');

		expect(issuesOf(file)).toEqual([expect.objectContaining({ ...where(file.text, '<DATA-RECEIVED-EVENT>'), message: expect.stringContaining('constr_1943') as unknown })]);
	});


	it('every variable access needs its ACCESSED-VARIABLE (constr_1954)', () =>
	{
		const file = model('<RUNNABLES><RUNNABLE-ENTITY><SHORT-NAME>R</SHORT-NAME><DATA-SEND-POINTS><VARIABLE-ACCESS><SHORT-NAME>A</SHORT-NAME></VARIABLE-ACCESS></DATA-SEND-POINTS><SYMBOL>R</SYMBOL></RUNNABLE-ENTITY></RUNNABLES>');

		expect(issuesOf(file)).toEqual([expect.objectContaining({ ...where(file.text, '<VARIABLE-ACCESS>'), message: expect.stringContaining('constr_1954') as unknown })]);
	});


	it('checks port direction and interface kind per access role (constr_2002/2003/2004/2005)', () =>
	{
		const cases: [string, string, string][] = [
			['DATA-READ-ACCESSS', '/Swcs/Swc/Out', 'constr_2002'],
			['DATA-WRITE-ACCESSS', '/Swcs/Swc/In', 'constr_2003'],
			['DATA-SEND-POINTS', '/Swcs/Swc/In', 'constr_2004'],
			['DATA-RECEIVE-POINT-BY-ARGUMENTS', '/Swcs/Swc/Out', 'constr_2005'],
			['DATA-RECEIVE-POINT-BY-VALUES', '/Swcs/Swc/Out', 'constr_2005'],
			['DATA-SEND-POINTS', '/Swcs/Swc/CsOut', 'constr_2004'],
		];

		for (const [role, port, id] of cases)
		{
			const file = model(runnableWith(role, port));

			expect(issuesOf(file), `${role} on ${port}`).toEqual([expect.objectContaining({ severity: 'error', ...where(file.text, '<PORT-PROTOTYPE-REF'), message: expect.stringContaining(id) as unknown })]);
		}

		/*a PR port works both ways, a P port can send and an R port can read*/
		expect(issuesOf(model(runnableWith('DATA-SEND-POINTS', '/Swcs/Swc/Both')))).toEqual([]);
		expect(issuesOf(model(runnableWith('DATA-READ-ACCESSS', '/Swcs/Swc/Both')))).toEqual([]);
		expect(issuesOf(model(runnableWith('DATA-SEND-POINTS', '/Swcs/Swc/Out')))).toEqual([]);
		expect(issuesOf(model(runnableWith('DATA-READ-ACCESSS', '/Swcs/Swc/In')))).toEqual([]);
	});


	it('the port must be this SWC\'s and the data element must be in its interface (TPS_GST_00162)', () =>
	{
		const foreignPort = model(runnableWith('DATA-SEND-POINTS', '/Swcs/Foreign/F'));
		const wrongData = model(runnableWith('DATA-SEND-POINTS', '/Swcs/Swc/Out', '/If/Other/X'));
		const wrongEventData = model('<EVENTS><DATA-RECEIVED-EVENT><SHORT-NAME>E</SHORT-NAME><START-ON-EVENT-REF DEST="RUNNABLE-ENTITY">/Swcs/Swc/Beh/R</START-ON-EVENT-REF>'
			+ '<DATA-IREF><CONTEXT-R-PORT-REF DEST="R-PORT-PROTOTYPE">/Swcs/Swc/In</CONTEXT-R-PORT-REF><TARGET-DATA-ELEMENT-REF DEST="VARIABLE-DATA-PROTOTYPE">/If/Other/X</TARGET-DATA-ELEMENT-REF></DATA-IREF>'
			+ '</DATA-RECEIVED-EVENT></EVENTS><RUNNABLES><RUNNABLE-ENTITY><SHORT-NAME>R</SHORT-NAME><SYMBOL>R</SYMBOL></RUNNABLE-ENTITY></RUNNABLES>');

		expect(issuesOf(foreignPort)).toEqual([expect.objectContaining({ ...where(foreignPort.text, '<PORT-PROTOTYPE-REF'), message: expect.stringContaining('TPS_GST_00162') as unknown })]);
		expect(issuesOf(wrongData)).toEqual([expect.objectContaining({ ...where(wrongData.text, '<TARGET-DATA-PROTOTYPE-REF'), message: expect.stringContaining('TPS_GST_00162') as unknown })]);
		expect(issuesOf(wrongEventData)).toEqual([expect.objectContaining({ ...where(wrongEventData.text, '<TARGET-DATA-ELEMENT-REF'), message: expect.stringContaining('TPS_GST_00162') as unknown })]);
	});


	it('an event must start a runnable of its own behavior (TPS_SWCT_01314, TPS_SWCT_01317)', () =>
	{
		const file = model('<EVENTS><INIT-EVENT><SHORT-NAME>I</SHORT-NAME><START-ON-EVENT-REF DEST="RUNNABLE-ENTITY">/Swcs/Foreign/FBeh/FRun</START-ON-EVENT-REF></INIT-EVENT></EVENTS>');

		expect(issuesOf(file)).toEqual([expect.objectContaining({ ...where(file.text, '<START-ON-EVENT-REF'), message: expect.stringContaining('TPS_SWCT_01314') as unknown })]);
	});


	it('leaves dangling paths to checkReferences, so nothing is reported twice', () =>
	{
		const file = model(runnableWith('DATA-SEND-POINTS', '/Swcs/Swc/Nope'));
		const { model: loaded } = loadModel([file]);

		expect(checkBehaviors(loaded)).toEqual([]);
		expect(checkReferences(loaded)).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringContaining('/Swcs/Swc/Nope') as unknown })]);
	});
});
