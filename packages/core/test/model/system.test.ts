/***************************************************************************************************
 * @file:           system.test.ts
 * @brief:          Tests for reading the system description (CAN network) and checking it against TPS_SYST
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     07:29 PM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { checkReferences } from '../../src/model/references.js';
import { checkSystem, readCanClusters, readEcuInstances, readISignalIPdus, readSystems } from '../../src/model/system.js';
import type { ModelIssue } from '../../src/model/types.js';
import { lineColumnOf } from '../../src/xml/parse.js';
import { fixture } from './helpers.js';


/******************* Helpers *******************/

const SOURCE = fixture('system.arxml').text;

function issuesOf(text: string): ModelIssue[]
{
	return checkSystem(loadModel([{ name: 'system.arxml', text }]).model);
}

/*replaces the first "from" after anchor*/
function changeAfter(text: string, anchor: string, from: string, to: string): string
{
	const start = text.indexOf(anchor);
	const index = text.indexOf(from, start);

	expect(start).toBeGreaterThanOrEqual(0);
	expect(index).toBeGreaterThanOrEqual(0);
	return text.slice(0, index) + to + text.slice(index + from.length);
}

function whereAfter(text: string, anchor: string, snippet: string): { line: number; column: number }
{
	const index = text.indexOf(snippet, text.indexOf(anchor));

	expect(index).toBeGreaterThanOrEqual(0);
	return lineColumnOf(text, index);
}

/*the IDs cited by a list of issues, e.g. ['constr_3009']*/
function ids(issues: readonly ModelIssue[]): string[]
{
	return issues.map((issue) => /\[([^\]]+)\]\.?$/.exec(issue.message)?.[1] ?? issue.message);
}


/******************* Tests *******************/

describe('system description views', () =>
{
	it('reads the system, ECUs, the CAN channel with its triggerings, and the PDU layout', () =>
	{
		const { model } = loadModel([{ name: 'system.arxml', text: SOURCE }]);

		expect(readSystems(model)).toMatchObject([{ path: '/Sys/Car', category: 'SYSTEM_DESCRIPTION', rootCompositionPaths: [] }]);
		expect(readSystems(model)[0]?.fibexElementPaths).toHaveLength(7);
		expect(readEcuInstances(model).map((ecu) => ({ path: ecu.path, ports: ecu.ports.map((port) => `${port.kind}:${port.direction ?? '?'}`) }))).toEqual([
			{ path: '/Ecus/Tx', ports: ['frame:OUT', 'pdu:OUT', 'signal:OUT', 'signal:OUT'] },
			{ path: '/Ecus/Rx', ports: ['frame:IN', 'pdu:IN', 'signal:IN', 'signal:IN'] },
		]);

		const [cluster] = readCanClusters(model);
		expect(cluster).toMatchObject({ path: '/Net/Bus', baudrate: 500000 });
		expect(cluster?.channels[0]).toMatchObject({
			path: '/Net/Bus/Channel',
			connectorPaths: ['/Ecus/Tx/Tx_Bus', '/Ecus/Rx/Rx_Bus'],
			frameTriggerings: [{ targetPath: '/Net/Frame', identifier: 256, addressingMode: 'STANDARD', refs: ['/Net/Bus/Channel/Pdu_Trig'] }],
		});
		expect(readISignalIPdus(model)[0]?.signals.map((signal) => [signal.signalPath, signal.startPosition])).toEqual([['/Net/Speed', 0], ['/Net/Status', 16]]);
	});
});


describe('checkSystem', () =>
{
	it('accepts the fixture', () =>
	{
		const { model } = loadModel([{ name: 'system.arxml', text: SOURCE }]);

		expect(checkSystem(model)).toEqual([]);
		expect(checkReferences(model)).toEqual([]);
	});


	it('wants every communication element in the SYSTEM\'s FIBEX-ELEMENTS [constr_3028]', () =>
	{
		const text = SOURCE.replace(/\s*<FIBEX-ELEMENT-REF-CONDITIONAL>\s*<FIBEX-ELEMENT-REF DEST="I-SIGNAL">\/Net\/Status<\/FIBEX-ELEMENT-REF>\s*<\/FIBEX-ELEMENT-REF-CONDITIONAL>/, '');

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			...whereAfter(text, '<I-SIGNAL>\n          <SHORT-NAME>Status', '<I-SIGNAL>'),
			message: '"/Net/Status" (I-SIGNAL) isn\'t listed in the FIBEX-ELEMENTS of SYSTEM "/Sys/Car". Every communication element the system uses has to be referenced there [constr_3028].',
		})]);
	});


	it('limits a classic CAN frame to 8 bytes and a CAN FD frame to the FD lengths [constr_3037, constr_3516]', () =>
	{
		const nine = SOURCE.replace('<FRAME-LENGTH>3</FRAME-LENGTH>', '<FRAME-LENGTH>9</FRAME-LENGTH>');

		expect(issuesOf(nine)).toEqual([expect.objectContaining({ ...whereAfter(nine, '<CAN-FRAME>', '<FRAME-LENGTH>'), message: expect.stringContaining('[constr_3037, constr_3516]') })]);

		const fd = (length: number): string => SOURCE.replace('<FRAME-LENGTH>3</FRAME-LENGTH>', `<FRAME-LENGTH>${length}</FRAME-LENGTH>`)
			.replace('<CAN-ADDRESSING-MODE>STANDARD</CAN-ADDRESSING-MODE>', '<CAN-ADDRESSING-MODE>STANDARD</CAN-ADDRESSING-MODE>\n                      <CAN-FD-FRAME-SUPPORT>true</CAN-FD-FRAME-SUPPORT>');

		expect(issuesOf(fd(12))).toEqual([]);
		expect(ids(issuesOf(fd(13)))).toEqual(['constr_3037, constr_3516']);
	});


	it('keeps a PDU within the protocol\'s maximum frame length [constr_5235]', () =>
	{
		const text = SOURCE.replace('<LENGTH>3</LENGTH>', '<LENGTH>9</LENGTH>');

		expect(issuesOf(text)).toEqual([expect.objectContaining({ ...whereAfter(text, '<I-SIGNAL-I-PDU>', '<LENGTH>'), message: expect.stringContaining('[constr_5235]') })]);
	});


	it('rejects overlapping signals and signals beyond the PDU length [constr_3009, constr_3010]', () =>
	{
		const overlap = changeAfter(SOURCE, '<SHORT-NAME>Status_In_Pdu</SHORT-NAME>', '<START-POSITION>16</START-POSITION>', '<START-POSITION>8</START-POSITION>');

		expect(issuesOf(overlap)).toEqual([expect.objectContaining({
			...whereAfter(overlap, '<I-SIGNAL-TO-I-PDU-MAPPING>\n              <SHORT-NAME>Status_In_Pdu', '<I-SIGNAL-TO-I-PDU-MAPPING>'),
			message: '"/Net/Status" (bits 8..15) overlaps "/Net/Speed" (bits 0..15) in PDU "/Net/Pdu". Signals in one PDU must not share bits [constr_3009].',
		})]);

		const beyond = changeAfter(SOURCE, '<SHORT-NAME>Status_In_Pdu</SHORT-NAME>', '<START-POSITION>16</START-POSITION>', '<START-POSITION>20</START-POSITION>');

		expect(issuesOf(beyond)).toEqual([expect.objectContaining({
			message: '"/Net/Status" ends at bit 27, but PDU "/Net/Pdu" is only 3 bytes (bits 0..23). The mapped signals must fit inside the PDU length [constr_3010].',
		})]);
	});


	it('maps an ISignal into one PDU only [constr_3514]', () =>
	{
		const text = changeAfter(SOURCE.replace('<LENGTH>3</LENGTH>', '<LENGTH>5</LENGTH>'), '<SHORT-NAME>Status_In_Pdu</SHORT-NAME>', '/Net/Status', '/Net/Speed');

		expect(ids(issuesOf(text))).toEqual(['constr_3514']);
	});


	it('wants the triggering chain complete: frame → PDU triggering → signal triggerings [constr_3243, constr_3250]', () =>
	{
		const noPdu = SOURCE.replace(/\s*<PDU-TRIGGERINGS>\s*<PDU-TRIGGERING-REF-CONDITIONAL>[\s\S]*?<\/PDU-TRIGGERINGS>/, '');

		expect(issuesOf(noPdu)).toEqual([expect.objectContaining({
			...whereAfter(noPdu, '<FRAME-TRIGGERINGS>', '<CAN-FRAME-TRIGGERING>'),
			message: '"/Net/Bus/Channel/Frame_Trig" sends frame "/Net/Frame", which carries PDU "/Net/Pdu", but it doesn\'t reference a PDU triggering of that PDU [constr_3243].',
		})]);

		const noStatus = SOURCE.replace(/\s*<I-SIGNAL-TRIGGERING-REF-CONDITIONAL>\s*<I-SIGNAL-TRIGGERING-REF DEST="I-SIGNAL-TRIGGERING">\/Net\/Bus\/Channel\/Status_Trig<\/I-SIGNAL-TRIGGERING-REF>\s*<\/I-SIGNAL-TRIGGERING-REF-CONDITIONAL>/, '');

		expect(issuesOf(noStatus)).toEqual([expect.objectContaining({ message: expect.stringContaining('carries signal "/Net/Status", but it doesn\'t reference a signal triggering of it [constr_3250]') })]);
	});


	it('keeps the referenced triggerings on the same channel [constr_3255, constr_3256]', () =>
	{
		const other = `                <CAN-PHYSICAL-CHANNEL>
                  <SHORT-NAME>Other</SHORT-NAME>
                  <PDU-TRIGGERINGS>
                    <PDU-TRIGGERING>
                      <SHORT-NAME>Pdu_Trig2</SHORT-NAME>
                      <I-PDU-REF DEST="I-SIGNAL-I-PDU">/Net/Pdu</I-PDU-REF>
                      <I-SIGNAL-TRIGGERINGS>
                        <I-SIGNAL-TRIGGERING-REF-CONDITIONAL>
                          <I-SIGNAL-TRIGGERING-REF DEST="I-SIGNAL-TRIGGERING">/Net/Bus/Channel/Speed_Trig</I-SIGNAL-TRIGGERING-REF>
                        </I-SIGNAL-TRIGGERING-REF-CONDITIONAL>
                        <I-SIGNAL-TRIGGERING-REF-CONDITIONAL>
                          <I-SIGNAL-TRIGGERING-REF DEST="I-SIGNAL-TRIGGERING">/Net/Bus/Channel/Status_Trig</I-SIGNAL-TRIGGERING-REF>
                        </I-SIGNAL-TRIGGERING-REF-CONDITIONAL>
                      </I-SIGNAL-TRIGGERINGS>
                    </PDU-TRIGGERING>
                  </PDU-TRIGGERINGS>
                </CAN-PHYSICAL-CHANNEL>
              </PHYSICAL-CHANNELS>`;
		const text = SOURCE.replace('              </PHYSICAL-CHANNELS>', other)
			.replace('<PDU-TRIGGERING-REF DEST="PDU-TRIGGERING">/Net/Bus/Channel/Pdu_Trig</PDU-TRIGGERING-REF>', '<PDU-TRIGGERING-REF DEST="PDU-TRIGGERING">/Net/Bus/Other/Pdu_Trig2</PDU-TRIGGERING-REF>');

		expect(ids(issuesOf(text))).toEqual(['constr_3255', 'constr_3256', 'constr_3256']);
	});


	it('only lets ports through connectors attached to the channel [constr_3252, constr_3253, constr_3254]', () =>
	{
		const text = SOURCE.replace(/\s*<COMMUNICATION-CONNECTOR-REF-CONDITIONAL>\s*<COMMUNICATION-CONNECTOR-REF DEST="CAN-COMMUNICATION-CONNECTOR">\/Ecus\/Rx\/Rx_Bus<\/COMMUNICATION-CONNECTOR-REF>\s*<\/COMMUNICATION-CONNECTOR-REF-CONDITIONAL>/, '');

		expect(ids(issuesOf(text))).toEqual(['constr_3254', 'constr_3252', 'constr_3252', 'constr_3253']);
		expect(issuesOf(text)[0]?.message).toBe('"/Net/Bus/Channel/Frame_Trig" uses port "/Ecus/Rx/Rx_Bus/Frame_In", but its connector "/Ecus/Rx/Rx_Bus" isn\'t attached to channel "/Net/Bus/Channel" (COMM-CONNECTORS) [constr_3254].');
	});


	it('wants an ECU\'s ports on one frame to point the same way, OUT to send and IN to receive [TPS_SYST_01142, TPS_SYST_02106]', () =>
	{
		const text = changeAfter(SOURCE, '<SHORT-NAME>Pdu_In</SHORT-NAME>', '<COMMUNICATION-DIRECTION>IN</COMMUNICATION-DIRECTION>', '<COMMUNICATION-DIRECTION>OUT</COMMUNICATION-DIRECTION>');

		expect(issuesOf(text)).toEqual([expect.objectContaining({
			...whereAfter(text, '<SHORT-NAME>Pdu_In</SHORT-NAME>', '<COMMUNICATION-DIRECTION>'),
			message: 'ECU "/Ecus/Rx" has an IN port on frame triggering "/Net/Bus/Channel/Frame_Trig" but an OUT port on "/Net/Bus/Channel/Pdu_Trig". A sending ECU has OUT ports on the frame, its PDU and its signals, a receiving ECU IN ports on all three [TPS_SYST_01142, TPS_SYST_02106].',
		})]);
	});


	it('keeps a standard CAN identifier within 11 bits, an extended one within 29 [ECUC_CanIf_00592]', () =>
	{
		const big = SOURCE.replace('<IDENTIFIER>256</IDENTIFIER>', '<IDENTIFIER>2048</IDENTIFIER>');

		expect(issuesOf(big)).toEqual([expect.objectContaining({
			...whereAfter(big, '<CAN-FRAME-TRIGGERING>', '<IDENTIFIER>'),
			message: '"/Net/Bus/Channel/Frame_Trig" has identifier 2048 (0x800), but a STANDARD CAN identifier has 11 bits (0..0x7FF). Use a smaller identifier or CAN-ADDRESSING-MODE EXTENDED (29 bits) [ECUC_CanIf_00592].',
		})]);
		expect(issuesOf(big.replace('<CAN-ADDRESSING-MODE>STANDARD', '<CAN-ADDRESSING-MODE>EXTENDED'))).toEqual([]);
		expect(issuesOf(SOURCE.replace('<IDENTIFIER>256</IDENTIFIER>', '<IDENTIFIER>0x7FF</IDENTIFIER>'))).toEqual([]);
	});
});
