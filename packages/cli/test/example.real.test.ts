/***************************************************************************************************
 * @file:           example.real.test.ts
 * @brief:          Replays the examples' commands.txt and compares with the committed example files (helpers in replay.ts)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     09:04 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { run } from '../src/cli.js';
import { commandsOf, committedWithoutComments as committedIn, memoryFolder, replayExample, xsdPath } from './replay.js';


/******************* Setup *******************/

const EXAMPLE_URL = new URL('../../../examples/vehicle-speed/', import.meta.url);
const NAMES = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml', 'Composition.arxml', 'Network.arxml', 'SensorEcu_Bsw.arxml', 'DashboardEcu_Bsw.arxml'];

/*C4's hand-made SensorEcu configuration (EcuC, Com, PduR), kept as a test of the config commands*/
const CONFIG_COMMANDS = commandsOf(new URL('fixtures/config-commands.txt', import.meta.url));
const CONFIG_FIXTURE = new URL('../../core/test/fixtures/ecuc-sensor-bsw.arxml', import.meta.url);


/******************* Helpers *******************/

/*a committed vehicle-speed file without its comment lines, what the commands write*/
function committedWithoutComments(name: string | URL): string
{
	return committedIn(name, EXAMPLE_URL);
}


/******************* Tests *******************/

/*interior-light: four BOOLEAN signals in one I-PDU, typed from their data [ECUC_Com_00127]. 30 s per test: a replay
  takes about 4.5 s here, more on a Windows runner (the default is 5 s)*/
describe.skipIf(xsdPath === undefined)('examples/interior-light/commands.txt - real R22-11 schema', () =>
{
	it('builds exactly the committed example, and it passes the schema and the model checks', async () =>
	{
		await replayExample(new URL('../../../examples/interior-light/', import.meta.url));
	});
}, 30_000);


/*seatbelt: the tutorials' project (docs/tutorials/), two BOOLEAN signals in one I-PDU*/
describe.skipIf(xsdPath === undefined)('examples/seatbelt/commands.txt - real R22-11 schema', () =>
{
	it('builds exactly the committed example, and it passes the schema and the model checks', async () =>
	{
		await replayExample(new URL('../../../examples/seatbelt/', import.meta.url));
	});
}, 30_000);


describe.skipIf(xsdPath === undefined)('examples/vehicle-speed/commands.txt - real R22-11 schema', () =>
{
	it('builds exactly the committed example, and it passes the schema and the model checks', async () =>
	{
		await replayExample(EXAMPLE_URL);
	});

	it('leaves the files alone when a command would break the model, and says why', async () =>
	{
		const files = new Map(NAMES.map((name) => [name, committedWithoutComments(name)]));
		const before = new Map(files);
		const io = memoryFolder(files);

		/*a second port with the same name, and a dashboard runnable sending through its R-port*/
		const duplicate = await run(['port', 'add', 'Dashboard.arxml', '/Swcs/Dashboard', 'SpeedIn', '--requires', '/Interfaces/VehicleSpeed_If'], io);
		const wrongWay = await run(['runnable', 'add', 'Dashboard.arxml', '/Swcs/Dashboard', 'Dashboard_Tx', '--sends', 'SpeedIn/Speed'], io);
		const missing = await run(['port', 'add', 'Dashboard.arxml', '/Swcs/Dashboard', 'X', '--provides', '/Interfaces/Nope'], io);

		expect(duplicate.exitCode).toBe(1);
		expect(duplicate.output).toMatch(/^error: Dashboard\.arxml was not changed, this edit would break the model:\nDashboard\.arxml:\d+:\d+: error: .*\[constr_2508\]/);
		expect(wrongWay.output).toContain('is a R port');
		expect(missing.output).toBe('error: "/Interfaces/Nope" doesn\'t exist in any .arxml file of this folder. References use absolute short-name paths like /Package/Element [TPS_GST_00169].');
		expect(files).toEqual(before);
	});


	it('says what a config command did: the defaults it wrote, the value it set, what it removed', async () =>
	{
		const files = new Map(NAMES.map((name) => [name, committedWithoutComments(name)]));
		const io = memoryFolder(files);
		const paths = '/SensorEcu_Bsw/PduR/PduRRoutingPaths';

		expect((await run(['config', 'add', 'SensorEcu_Bsw.arxml', `${paths}/Spare`, '--def', 'PduRSrcPdu'], io)).output).toBe([
			`Added ECUC-CONTAINER-VALUE ${paths}/Spare to SensorEcu_Bsw.arxml`,
			`  default ${paths}/Spare/PduRSrcPduUpTxConf = true`,
		].join('\n'));
		expect((await run(['config', 'set', 'SensorEcu_Bsw.arxml', `${paths}/Spare`, 'PduRSourcePduHandleId=1'], io)).output)
			.toBe(`Set ECUC-NUMERICAL-PARAM-VALUE ${paths}/Spare/PduRSourcePduHandleId = 1 in SensorEcu_Bsw.arxml`);
		expect((await run(['config', 'remove', 'SensorEcu_Bsw.arxml', `${paths}/Spare`, '--value', 'PduRSrcPduUpTxConf'], io)).output)
			.toBe(`Removed ECUC-NUMERICAL-PARAM-VALUE ${paths}/Spare/PduRSrcPduUpTxConf from SensorEcu_Bsw.arxml`);
		expect((await run(['config', 'remove', 'SensorEcu_Bsw.arxml', `${paths}/Spare`], io)).output)
			.toBe(`Removed ECUC-CONTAINER-VALUE ${paths}/Spare from SensorEcu_Bsw.arxml`);
		expect(files.get('SensorEcu_Bsw.arxml')).toBe(committedWithoutComments('SensorEcu_Bsw.arxml'));
	});


	it('removes an element with vgt element remove, and refuses while something still refers to it', async () =>
	{
		const files = new Map(NAMES.map((name) => [name, committedWithoutComments(name)]));
		const io = memoryFolder(files);

		await run(['port', 'add', 'Dashboard.arxml', '/Swcs/Dashboard', 'Spare', '--requires', '/Interfaces/VehicleSpeed_If'], io);
		expect((await run(['element', 'remove', 'Dashboard.arxml', '/Swcs/Dashboard/Spare'], io)).output).toBe('Removed R-PORT-PROTOTYPE /Swcs/Dashboard/Spare from Dashboard.arxml');
		expect(files.get('Dashboard.arxml')).toBe(committedWithoutComments('Dashboard.arxml'));

		const used = await run(['element', 'remove', 'Interfaces.arxml', '/Interfaces/VehicleSpeed_If'], io);

		expect(used.exitCode).toBe(1);
		expect(used.output).toMatch(/^error: Interfaces\.arxml was not changed, this edit would break the model:\n/);
		expect(files.get('Interfaces.arxml')).toBe(committedWithoutComments('Interfaces.arxml'));
		expect((await run(['element', 'remove', 'Interfaces.arxml'], io)).output).toBe('Usage: vgt element remove <file.arxml> </Path/To/Element>');
	});


	it('says what config derive covers and lists the virtual-ECU profile values with their reason', async () =>
	{
		const files = new Map(NAMES.filter((name) => !name.endsWith('_Bsw.arxml')).map((name) => [name, committedWithoutComments(name)]));
		const lines = (await run(['config', 'derive', 'Sensor.arxml', '--ecu', '/Ecus/SensorEcu'], memoryFolder(files))).output.split('\n');

		expect(lines.slice(0, 2)).toEqual([
			'Derived the BSW configuration of /Ecus/SensorEcu into Sensor.arxml: EcuC, Com, PduR, CanIf, Can, Det, Os, Rte, EcuM (78 containers)',
			'Virtual-ECU profile values, the extract doesn\'t say these (change them with "vgt config set"):',
		]);
		expect(lines).toContain('  /SensorEcu_Bsw/Can/CanConfigSet/VehicleCan_Channel/Baudrate_500k/CanControllerSeg2 = 2  (bit timing: 16 time quanta, sample point at 87.5 %)');
	});


	it('builds SensorEcu\'s configuration by hand with config add / set, exactly as the C4 fixture', async () =>
	{
		const models = NAMES.filter((name) => !name.endsWith('_Bsw.arxml'));
		const files = new Map(models.map((name) => [name, committedWithoutComments(name)]));
		const io = memoryFolder(files);

		for (const args of CONFIG_COMMANDS)
		{
			expect(await run(args, io), args.join(' ')).toMatchObject({ exitCode: 0 });
		}

		expect(files.get('SensorEcu_Bsw.arxml')).toBe(committedWithoutComments(CONFIG_FIXTURE));
	});
}, 120_000);
