/***************************************************************************************************
 * @file:           extract.test.ts
 * @brief:          Tests for the ECU view: what one ECU runs, connects locally, sends and receives
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           10-11-2026
 * Last Update:     07:15 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { generateEcuView } from '../../src/generate/extract.js';
import { extractEcu } from '../../src/model/extract.js';
import { loadModel } from '../../src/model/load.js';


/******************* Helpers *******************/

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const NAMES = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml', 'Composition.arxml', 'Network.arxml'];
const EXAMPLE = NAMES.map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));
const NETWORK = EXAMPLE.find((file) => file.name === 'Network.arxml')?.text ?? '';

/*the example with Network.arxml changed by edit*/
function withNetwork(edit: (text: string) => string): { name: string; text: string }[]
{
	return EXAMPLE.map((file) => ((file.name === 'Network.arxml') ? { name: file.name, text: edit(file.text) } : file));
}

function report(inputs: readonly { name: string; text: string }[], ecuPath: string): string
{
	const result = generateEcuView(inputs, ecuPath, '0.0.1');

	expect(result.issues).toEqual([]);
	return result.text;
}

function golden(name: string): string
{
	return readFileSync(new URL(`extract/${name}`, EXAMPLE_URL), 'utf8');
}


/******************* Tests *******************/

describe('extractEcu', () =>
{
	it('gives the sensor ECU its SWC, the frame it sends and the one it receives [TPS_SYST_01139, TPS_SYST_01140]', () =>
	{
		const view = extractEcu(loadModel(EXAMPLE).model, '/Ecus/SensorEcu');

		expect(view).toMatchObject({
			ecuPath: '/Ecus/SensorEcu',
			systemPath: '/System/VehicleSpeedSystem',
			components: [{ path: '/Compositions/VehicleSpeed/Sensor', typePath: '/Swcs/SpeedSensor' }],
			internalConnectors: [],
			frames: [{
				direction: 'sent',
				triggeringPath: '/Network/VehicleCan/VehicleCan_Channel/SpeedFrame',
				framePath: '/Frames/SpeedFrame',
				baudrate: 500000,
				identifier: 0x100,
				length: 2,
				pdus: [{ pduPath: '/Pdus/SpeedPdu', length: 2, startPosition: 0, signals: [{
					signalPath: '/Signals/VehicleSpeed',
					mappingPath: '/Pdus/SpeedPdu/VehicleSpeed',
					systemSignalPath: '/Signals/VehicleSpeed_System',
					startPosition: 0,
					length: 16,
					data: [{ name: 'Sensor/SpeedOut/Speed', derived: false }],
				}] }],
			}, {
				/*the dashboard's warning: nothing on SensorEcu reads it*/
				direction: 'received',
				framePath: '/Frames/WarningFrame',
				identifier: 0x200,
				length: 1,
				pdus: [{ pduPath: '/Pdus/WarningPdu', signals: [{ signalPath: '/Signals/OverSpeed', length: 8, data: [] }] }],
			}],
		});
	});


	it('finds the dashboard as the reader of the received speed, through the connector [TPS_SYST_01050]', () =>
	{
		const view = extractEcu(loadModel(EXAMPLE).model, '/Ecus/DashboardEcu');

		expect(view.frames.map((frame) => frame.direction)).toEqual(['sent', 'received']);
		expect(view.frames[1]?.pdus[0]?.signals[0]?.data).toEqual([{ name: 'Dashboard/SpeedIn/Speed', derived: true }]);
	});


	it('explains an unknown ECU, listing the ones that exist', () =>
	{
		expect(() => extractEcu(loadModel(EXAMPLE).model, '/Ecus/Nope'))
			.toThrow('"/Ecus/Nope" isn\'t an ECU-INSTANCE of this model; its ECUs: /Ecus/DashboardEcu, /Ecus/SensorEcu.');
	});
});


describe('generateEcuView', () =>
{
	it('writes the committed reports of both example ECUs', () =>
	{
		expect(report(EXAMPLE, '/Ecus/SensorEcu')).toBe(golden('SensorEcu.txt'));
		expect(report(EXAMPLE, '/Ecus/DashboardEcu')).toBe(golden('DashboardEcu.txt'));
	});


	it('lists a connector inside one ECU, and a received signal nobody on the ECU reads', () =>
	{
		const local = withNetwork((text) => text.replace('<ECU-INSTANCE-REF DEST="ECU-INSTANCE">/Ecus/DashboardEcu<', '<ECU-INSTANCE-REF DEST="ECU-INSTANCE">/Ecus/SensorEcu<'));

		expect(report(local, '/Ecus/SensorEcu')).toContain([
			'Software components on this ECU [TPS_SYST_01140]',
			'  Dashboard (/Compositions/VehicleSpeed/Dashboard): /Swcs/Dashboard',
			'  Sensor (/Compositions/VehicleSpeed/Sensor): /Swcs/SpeedSensor',
			'',
			'Connectors inside this ECU, the RTE connects them locally [TPS_SystemTemplate 14.2.2]',
			'  Speed (/Compositions/VehicleSpeed/Speed): Sensor/SpeedOut -> Dashboard/SpeedIn',
		].join('\n'));

		const dashboard = report(local, '/Ecus/DashboardEcu');

		expect(dashboard).toContain('Software components on this ECU [TPS_SYST_01140]\n  none\n');
		expect(dashboard).toContain('system signal /Signals/VehicleSpeed_System\n        no component on this ECU reads it\n');
	});


	it('takes a receiver-side mapping as it is, without the derived mark', () =>
	{
		const receiver = withNetwork((text) => text
			.replace('<CONTEXT-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">/Compositions/VehicleSpeed/Sensor<', '<CONTEXT-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">/Compositions/VehicleSpeed/Dashboard<')
			.replace('<CONTEXT-PORT-REF DEST="P-PORT-PROTOTYPE">/Swcs/SpeedSensor/SpeedOut<', '<CONTEXT-PORT-REF DEST="R-PORT-PROTOTYPE">/Swcs/Dashboard/SpeedIn<'));

		expect(report(receiver, '/Ecus/DashboardEcu')).toContain('\n        to Dashboard/SpeedIn/Speed\n');

		/*nothing maps the sender side now, so the sensor's frame carries no SWC data of its own*/
		expect(report(receiver, '/Ecus/SensorEcu')).toContain('system signal /Signals/VehicleSpeed_System\n        no component on this ECU sends it\n');
	});


	it('shows an extended identifier, CAN FD and a big-endian signal', () =>
	{
		const other = withNetwork((text) => text
			.replace('<CAN-ADDRESSING-MODE>STANDARD</CAN-ADDRESSING-MODE>', '<CAN-ADDRESSING-MODE>EXTENDED</CAN-ADDRESSING-MODE>\n                      <CAN-FD-FRAME-SUPPORT>true</CAN-FD-FRAME-SUPPORT>')
			.replace('<IDENTIFIER>256</IDENTIFIER>', '<IDENTIFIER>0x18FEF100</IDENTIFIER>')
			.replace('<PACKING-BYTE-ORDER>MOST-SIGNIFICANT-BYTE-LAST</PACKING-BYTE-ORDER>\n              <START-POSITION>0', '<PACKING-BYTE-ORDER>MOST-SIGNIFICANT-BYTE-FIRST</PACKING-BYTE-ORDER>\n              <START-POSITION>7'));
		const text = report(other, '/Ecus/SensorEcu');

		expect(text).toContain('SpeedFrame: CAN FD id 0x18FEF100 (extended), 2 bytes,');
		expect(text).toContain('VehicleSpeed: start bit 7, 16 bits, big endian,');
	});


	it('refuses a model with errors, they\'d only move into the BSW configuration', () =>
	{
		const broken = withNetwork((text) => text.replace(/\n\s*<DATA-MAPPINGS>[\s\S]*<\/DATA-MAPPINGS>/, ''));
		const result = generateEcuView(broken, '/Ecus/SensorEcu', '0.0.1');

		expect(result.text).toBe('');
		expect(result.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('[TPS_SYST_01030, TPS_SystemTemplate §14.2.3]')]);
		expect(NETWORK).toContain('<DATA-MAPPINGS>');
	});
});
