/***************************************************************************************************
 * @file:           bus.test.ts
 * @brief:          Tests for the bus description generator (the bus.json the Python simulator reads) and its ECU list
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     06:51 PM, Tuesday, December 1, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { generateBusDescription, listBusEcus } from '../../src/generate/bus.js';


/******************* Helpers *******************/

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const NAMES = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml', 'Composition.arxml', 'Network.arxml'];
const EXAMPLE = NAMES.map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));

/*the example with Network.arxml changed by edit*/
function withNetwork(edit: (text: string) => string): { name: string; text: string }[]
{
	return EXAMPLE.map((file) => ((file.name === 'Network.arxml') ? { name: file.name, text: edit(file.text) } : file));
}

/*the one frame of the example's bus, parsed back*/
function speedFrame(inputs: readonly { name: string; text: string }[]): Record<string, unknown>
{
	const result = generateBusDescription(inputs, '0.0.1');

	expect(result.issues).toEqual([]);
	return JSON.parse(result.text).channels[0].frames[0];
}


/******************* Tests *******************/

describe('generateBusDescription', () =>
{
	it('writes exactly the committed sim/bus.json, byte-identical every time (golden file)', () =>
	{
		const first = generateBusDescription(EXAMPLE, '0.0.1');

		expect(first.issues).toEqual([]);
		expect(first.text).toBe(readFileSync(new URL('sim/bus.json', EXAMPLE_URL), 'utf8'));
		expect(generateBusDescription(EXAMPLE, '0.0.1').text).toBe(first.text);
	});


	it('takes the sender and the receivers from each ECU\'s frame ports [TPS_SYST_01139]', () =>
	{
		expect(speedFrame(EXAMPLE)).toMatchObject({ id: 256, extended: false, length: 2, senders: ['SensorEcu'], receivers: ['DashboardEcu'] });
	});


	it('copies an extended id and a big-endian signal as AUTOSAR states them', () =>
	{
		const frame = speedFrame(withNetwork((text) => text
			.replace('<CAN-ADDRESSING-MODE>STANDARD</CAN-ADDRESSING-MODE>', '<CAN-ADDRESSING-MODE>EXTENDED</CAN-ADDRESSING-MODE>')
			.replace('<PACKING-BYTE-ORDER>MOST-SIGNIFICANT-BYTE-LAST</PACKING-BYTE-ORDER>\n              <START-POSITION>0</START-POSITION>', '<PACKING-BYTE-ORDER>MOST-SIGNIFICANT-BYTE-FIRST</PACKING-BYTE-ORDER>\n              <START-POSITION>7</START-POSITION>')));

		expect(frame).toMatchObject({ extended: true, pdus: [{ signals: [{ startPosition: 7, byteOrder: 'MOST-SIGNIFICANT-BYTE-FIRST' }] }] });
	});


	it('makes a signal without a byte order little endian, the same rule config derive gives Com', () =>
	{
		const frame = speedFrame(withNetwork((text) => text.replace('<PACKING-BYTE-ORDER>MOST-SIGNIFICANT-BYTE-LAST</PACKING-BYTE-ORDER>\n              <START-POSITION>0</START-POSITION>', '<START-POSITION>0</START-POSITION>')));

		expect(frame).toMatchObject({ pdus: [{ signals: [{ byteOrder: 'MOST-SIGNIFICANT-BYTE-LAST' }] }] });
	});


	it('refuses a CAN FD frame and explains that the virtual bus is classic CAN', () =>
	{
		const inputs = withNetwork((text) => text.replace('<CAN-ADDRESSING-MODE>STANDARD</CAN-ADDRESSING-MODE>', '<CAN-ADDRESSING-MODE>STANDARD</CAN-ADDRESSING-MODE>\n                      <CAN-FD-FRAME-SUPPORT>true</CAN-FD-FRAME-SUPPORT>'));

		expect(() => generateBusDescription(inputs, '0.0.1')).toThrow('frame "/Frames/SpeedFrame" is sent as CAN FD, but the virtual bus carries classic CAN frames only (at most 8 bytes). Send it as classic CAN.');
	});


	it('refuses a frame without a CAN id, the simulator couldn\'t send or recognize it', () =>
	{
		const inputs = withNetwork((text) => text.replace('<IDENTIFIER>256</IDENTIFIER>', ''));

		expect(() => generateBusDescription(inputs, '0.0.1')).toThrow('frame "/Frames/SpeedFrame" has no IDENTIFIER on its CAN-FRAME-TRIGGERING. The simulator needs it to send and recognize the frame [TPS_SystemTemplate 14.4.1].');
	});


	it('gives the model\'s errors instead of a file when the model is broken', () =>
	{
		const result = generateBusDescription(withNetwork((text) => text.replace('<FRAME-REF DEST="CAN-FRAME">/Frames/SpeedFrame</FRAME-REF>', '<FRAME-REF DEST="CAN-FRAME">/Frames/Nope</FRAME-REF>')), '0.0.1');

		expect(result.text).toBe('');
		expect(result.issues.length).toBeGreaterThan(0);
	});
});


/******************* listBusEcus *******************/

const INTERIOR_LIGHT = fileURLToPath(new URL('../../../../examples/interior-light/', import.meta.url));

/*every temporary folder a test made, removed after it*/
const made: string[] = [];

function tempFolder(): string
{
	const folder = mkdtempSync(join(tmpdir(), 'vgt-bus-'));
	made.push(folder);
	return folder;
}

/*a project with the interior-light bus and nothing built*/
function projectWithBus(): string
{
	const folder = tempFolder();
	mkdirSync(join(folder, 'sim'));
	copyFileSync(join(INTERIOR_LIGHT, 'sim', 'bus.json'), join(folder, 'sim', 'bus.json'));
	return folder;
}

afterEach(() =>
{
	for (const folder of made.splice(0))
	{
		rmSync(folder, { recursive: true, force: true });
	}
});


describe('listBusEcus', () =>
{
	it('lists every sender and receiver of the bus, sorted, none built yet', () =>
	{
		expect(listBusEcus(projectWithBus())).toEqual({ kind: 'ready', ecus: [{ name: 'BodyEcu', executable: null }, { name: 'DoorEcu', executable: null }] });
	});


	it('finds an ECU that vgt build made (.exe on Windows)', () =>
	{
		const folder = projectWithBus();
		const executable = join(folder, 'build', 'BodyEcu', (process.platform === 'win32') ? 'BodyEcu.exe' : 'BodyEcu');
		mkdirSync(join(folder, 'build', 'BodyEcu'), { recursive: true });
		writeFileSync(executable, '');

		expect(listBusEcus(folder)).toEqual({ kind: 'ready', ecus: [{ name: 'BodyEcu', executable }, { name: 'DoorEcu', executable: null }] });
	});


	it('explains a project without sim/bus.json, and one that isn\'t JSON', () =>
	{
		const folder = tempFolder();
		expect(listBusEcus(folder)).toEqual({ kind: 'missing', message: expect.stringContaining('Export bus in the app, or "vgt export bus" on the command line') });

		mkdirSync(join(folder, 'sim'));
		writeFileSync(join(folder, 'sim', 'bus.json'), '{ not json');
		expect(listBusEcus(folder)).toEqual({ kind: 'missing', message: expect.stringContaining('couldn\'t be read as a bus description') });
	});
});
