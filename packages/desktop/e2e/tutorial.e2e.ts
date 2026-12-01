/***************************************************************************************************
 * @file:           tutorial.e2e.ts
 * @brief:          The tutorials' app steps against the real app: 01-03 from an empty folder give examples/seatbelt,
 * 					and with VGT_SCREENSHOTS=1 the pictures of docs/tutorials/img are taken on the way (04's too)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     06:47 PM, Tuesday, December 1, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron as electron, expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { findSchema, schemaCacheDir } from '@vangoghtools/core';

import { addRows, committedWithoutComments, submit } from './helpers.js';


/******************* Constants *******************/

/*resolve() drops the trailing separator, see smoke.e2e.ts (CI run 46031180800)*/
const APP = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SEATBELT = fileURLToPath(new URL('../../../examples/seatbelt', import.meta.url));
const INTERIOR = fileURLToPath(new URL('../../../examples/interior-light', import.meta.url));
const BODY = join(INTERIOR, 'build', 'BodyEcu', (process.platform === 'win32') ? 'BodyEcu.exe' : 'BodyEcu');
const IMAGES = fileURLToPath(new URL('../../../docs/tutorials/img', import.meta.url));
const ECUS = ['SeatEcu', 'ClusterEcu'];

/*npm run tutorial:screens: the same steps, with a picture of the window at each one the tutorials show*/
const SCREENSHOTS = process.env.VGT_SCREENSHOTS === '1';

/*editing needs the cached schema, building make and gcc, the simulation vgt-sim: each part is skipped without its
  tool, and a failure in CI (VGT_REQUIRE_SCHEMA=1, VGT_REQUIRE_GCC=1)*/
const SCHEMA_DIR = schemaCacheDir(process.env, process.platform, homedir());
const HAS_SCHEMA = findSchema(SCHEMA_DIR) !== undefined;
const HAS_MAKE = ['make', 'mingw32-make'].some((make) => spawnSync(make, ['--version']).status === 0);
const HAS_SIM = spawnSync('vgt-sim', ['--version']).status === 0;

if (!HAS_SCHEMA && (process.env.VGT_REQUIRE_SCHEMA === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${SCHEMA_DIR}. Run "vgt schema fetch" before the UI tests.`);
}

if (!HAS_MAKE && (process.env.VGT_REQUIRE_GCC === '1'))
{
	throw new Error('VGT_REQUIRE_GCC=1 but there\'s no "make" (or "mingw32-make") on the PATH.');
}


/******************* Helpers *******************/

/*a picture of the window for the tutorials, only when they're being taken; the last edit's or generate's result is
  scrolled into view first, it's what the picture is about*/
async function shot(window: Page, name: string): Promise<void>
{
	if (SCREENSHOTS)
	{
		const result = window.locator('[data-testid="edit-result"], [data-testid="generate-result"]').first();

		if (await result.count() > 0)
		{
			await result.evaluate((element) => element.scrollIntoView({ block: 'start' }));
		}

		mkdirSync(IMAGES, { recursive: true });
		await window.screenshot({ path: join(IMAGES, `${name}.png`) });
	}
}


/*whether a box is drawn fully inside another one: what a student sees has to fit (the form fields, the diagram)*/
async function isInside(inner: Locator, outer: Locator): Promise<boolean>
{
	const [a, b] = [await inner.boundingBox(), await outer.boundingBox()];

	return (a !== null) && (b !== null) && (a.x >= b.x) && (a.y >= b.y) && ((a.x + a.width) <= (b.x + b.width)) && ((a.y + a.height) <= (b.y + b.height));
}


/*every file of a folder by name*/
function filesOf(folder: string): Map<string, string>
{
	return new Map(readdirSync(folder).map((name) => [name, readFileSync(join(folder, name), 'utf8')]));
}


/*one package's Generate in the Configuration tab, with or without make, waiting for its last line*/
async function generate(window: Page, ecu: string, make: boolean, last: string): Promise<void>
{
	const form = window.getByRole('form', { name: 'Generate' });

	await form.getByLabel('Package', { exact: true }).selectOption(`/${ecu}_Bsw`);
	await form.getByLabel('Build with make', { exact: true }).setChecked(make);
	await form.getByRole('button', { name: 'Generate' }).click();
	await expect(window.getByTestId('generate-result')).toContainText(last, { timeout: 60_000 });
}


/******************* Tests *******************/

test('tutorials 01-03 in the app, mistakes included, build exactly examples/seatbelt', async () =>
{
	test.skip(!HAS_SCHEMA, `no R22-11 schema in ${SCHEMA_DIR}: run "vgt schema fetch" first`);
	test.setTimeout(240_000);

	/*named like the tutorials' folder, the pictures show its name*/
	const parent = mkdtempSync(join(tmpdir(), 'vgt-tutorial-e2e-'));
	const folder = join(parent, 'seatbelt');

	mkdirSync(folder);
	const bus = String(40000 + Math.floor(Math.random() * 20000));
	const app = await electron.launch({ args: [APP, '--project', folder], env: { ...process.env, VGT_VCAN_BUS: bus }, colorScheme: 'light', timeout: 30_000 });

	try
	{
		const window = await app.firstWindow();
		const pick = (name: string): Promise<void> => window.getByRole('navigation').getByRole('button', { name, exact: true }).click();

		await window.setViewportSize({ width: 1280, height: 800 });
		await window.getByRole('button', { name: 'Design' }).click();

		/*01 §2 the data types*/
		await submit(window, 'New data type', { Path: '/DataTypes/boolean' }, 'Added IMPLEMENTATION-DATA-TYPE /DataTypes/boolean to DataTypes.arxml');
		await submit(window, 'New data type', { Path: '/DataTypes/SeatState_T', 'Type of': '/DataTypes/boolean' }, 'Added IMPLEMENTATION-DATA-TYPE /DataTypes/SeatState_T to DataTypes.arxml');
		await submit(window, 'New data type', { Path: '/DataTypes/Reminder_T', 'Type of': '/DataTypes/boolean' }, 'Added IMPLEMENTATION-DATA-TYPE /DataTypes/Reminder_T to DataTypes.arxml');
		await shot(window, '01-data-types');

		/*01 §3 the interfaces*/
		await addRows(window, 'New interface', 'Add data element', 1);

		/*a long type path used to push its field out of the card*/
		const interfaceForm = window.getByRole('form', { name: 'New interface' });
		await interfaceForm.getByLabel('Data 2 type').selectOption('/DataTypes/SeatState_T');
		expect(await isInside(interfaceForm.getByLabel('Data 2 type'), interfaceForm)).toBe(true);
		await submit(window, 'New interface', {
			Path: '/Interfaces/Seat_If', 'Data 1 name': 'Occupied', 'Data 1 type': '/DataTypes/SeatState_T', 'Data 2 name': 'Buckled', 'Data 2 type': '/DataTypes/SeatState_T',
		}, 'Added SENDER-RECEIVER-INTERFACE /Interfaces/Seat_If to Interfaces.arxml');
		await submit(window, 'New interface', { Path: '/Interfaces/Reminder_If', 'Data 1 name': 'Reminder', 'Data 1 type': '/DataTypes/Reminder_T' }, 'Added SENDER-RECEIVER-INTERFACE /Interfaces/Reminder_If to Interfaces.arxml');

		/*01 §4 the seat sensor*/
		await submit(window, 'New component', { Path: '/Swcs/SeatSensor' }, 'Added APPLICATION-SW-COMPONENT-TYPE /Swcs/SeatSensor to SeatSensor.arxml');
		await pick('SeatSensor');
		await submit(window, 'Add port', { Name: 'SeatOut', Direction: 'provided', Interface: '/Interfaces/Seat_If' }, 'Added P-PORT-PROTOTYPE /Swcs/SeatSensor/SeatOut to SeatSensor.arxml');
		await addRows(window, 'Add runnable', 'Add data access', 2);
		await submit(window, 'Add runnable', {
			Name: 'SeatSensor_Run', 'Access 1 role': 'sends', 'Access 1 data': 'SeatOut/Occupied', 'Access 2 role': 'sends', 'Access 2 data': 'SeatOut/Buckled',
		}, 'Added RUNNABLE-ENTITY /Swcs/SeatSensor/SeatSensor_Behavior/SeatSensor_Run to SeatSensor.arxml');
		await submit(window, 'Add event', { Name: 'Ev_10ms', Trigger: 'timing', 'Period (s)': '0.01', Starts: 'SeatSensor_Run' }, 'Added TIMING-EVENT /Swcs/SeatSensor/SeatSensor_Behavior/Ev_10ms to SeatSensor.arxml');
		await shot(window, '01-seat-sensor');

		/*01 §5 the reminder, its runnable first with the mistake: sending through the R-port*/
		await submit(window, 'New component', { Path: '/Swcs/SeatbeltReminder' }, 'Added APPLICATION-SW-COMPONENT-TYPE /Swcs/SeatbeltReminder to SeatbeltReminder.arxml');
		await pick('SeatbeltReminder');
		await submit(window, 'Add port', { Name: 'SeatIn', Direction: 'required', Interface: '/Interfaces/Seat_If' }, 'Added R-PORT-PROTOTYPE /Swcs/SeatbeltReminder/SeatIn to SeatbeltReminder.arxml');
		await submit(window, 'Add port', { Name: 'ReminderOut', Direction: 'provided', Interface: '/Interfaces/Reminder_If' }, 'Added P-PORT-PROTOTYPE /Swcs/SeatbeltReminder/ReminderOut to SeatbeltReminder.arxml');
		await addRows(window, 'Add runnable', 'Add data access', 3);
		await submit(window, 'Add runnable', {
			'Name': 'SeatbeltReminder_Run',
			'Access 1 role': 'sends', 'Access 1 data': 'SeatIn/Occupied',
			'Access 2 role': 'receives', 'Access 2 data': 'SeatIn/Buckled',
			'Access 3 role': 'sends', 'Access 3 data': 'ReminderOut/Reminder',
		}, '"SeatIn" is a R port. A send point needs a P or PR port [constr_2004].', false);
		await shot(window, '01-mistake-send-point');

		/*the form keeps what was typed after a refusal, only the wrong role changes*/
		await submit(window, 'Add runnable', { 'Access 1 role': 'receives' }, 'Added RUNNABLE-ENTITY /Swcs/SeatbeltReminder/SeatbeltReminder_Behavior/SeatbeltReminder_Run to SeatbeltReminder.arxml');
		await submit(window, 'Add event', { Name: 'Ev_10ms', Trigger: 'timing', 'Period (s)': '0.01', Starts: 'SeatbeltReminder_Run' }, 'Added TIMING-EVENT /Swcs/SeatbeltReminder/SeatbeltReminder_Behavior/Ev_10ms to SeatbeltReminder.arxml');

		/*01 §6 the composition, its connector first with the mistake: two different interfaces*/
		await submit(window, 'New composition', { Path: '/Compositions/Seatbelt' }, 'Added COMPOSITION-SW-COMPONENT-TYPE /Compositions/Seatbelt to Composition.arxml');
		await pick('Seatbelt');
		await submit(window, 'Add component', { Name: 'Seat', Type: '/Swcs/SeatSensor' }, 'Added SW-COMPONENT-PROTOTYPE /Compositions/Seatbelt/Seat to Composition.arxml');
		await submit(window, 'Add component', { Name: 'Warning', Type: '/Swcs/SeatbeltReminder' }, 'Added SW-COMPONENT-PROTOTYPE /Compositions/Seatbelt/Warning to Composition.arxml');
		await submit(window, 'Add connector', { Name: 'SeatState', Provider: 'Warning/ReminderOut', Requester: 'Warning/SeatIn' }, '"/Interfaces/Reminder_If" has no data element "Occupied"', false);
		await expect(window.getByTestId('edit-result')).toContainText('[constr_1069]');
		await shot(window, '01-mistake-connector');
		await submit(window, 'Add connector', { Provider: 'Seat/SeatOut' }, 'Added ASSEMBLY-SW-CONNECTOR /Compositions/Seatbelt/SeatState to Composition.arxml');

		/*both boxes in view, not only the first one*/
		const diagram = window.getByTestId('composition-diagram');
		await expect.poll(async () => (await isInside(window.getByTestId('node-Seat'), diagram)) && (await isInside(window.getByTestId('node-Warning'), diagram))).toBe(true);
		await shot(window, '01-composition');

		/*01 §7 the contract headers, §8 the student's code*/
		await window.getByRole('form', { name: 'Generate contract headers' }).getByRole('button', { name: 'Generate' }).click();
		await expect(window.getByTestId('edit-result')).toContainText('contract-phase headers in gen: ');
		await shot(window, '01-contract');
		cpSync(join(SEATBELT, 'src'), join(folder, 'src'), { recursive: true });

		/*02 §1 the system, the ECUs and the CAN cluster*/
		await submit(window, 'New system', { 'Path': '/System/SeatbeltSystem', 'Root composition': '/Compositions/Seatbelt' }, 'Added SYSTEM /System/SeatbeltSystem to Network.arxml');

		for (const ecu of ECUS)
		{
			await submit(window, 'New ECU', { Path: `/Ecus/${ecu}` }, `Added ECU-INSTANCE /Ecus/${ecu} to Network.arxml`);
		}

		await addRows(window, 'New CAN cluster', 'Add ECU', 1);
		await submit(window, 'New CAN cluster', { 'Path': '/Network/CarCan', 'Baudrate': '500000', 'ECU 1': '/Ecus/SeatEcu', 'ECU 2': '/Ecus/ClusterEcu' }, 'Added CAN-CLUSTER /Network/CarCan to Network.arxml');

		/*02 §2 signals, PDUs and frames*/
		await submit(window, 'New signal', { 'Path': '/Signals/Occupied', 'Length (bits)': '1' }, 'Added I-SIGNAL /Signals/Occupied to Network.arxml');
		await submit(window, 'New signal', { 'Path': '/Signals/Buckled', 'Length (bits)': '1' }, 'Added I-SIGNAL /Signals/Buckled to Network.arxml');
		await addRows(window, 'New PDU', 'Add signal', 1);
		await submit(window, 'New PDU', {
			'Path': '/Pdus/SeatPdu', 'Length (bytes)': '1', 'Signal 1': '/Signals/Occupied', 'Signal 1 start bit': '0', 'Signal 2': '/Signals/Buckled', 'Signal 2 start bit': '1',
		}, 'Added I-SIGNAL-I-PDU /Pdus/SeatPdu to Network.arxml');
		await submit(window, 'New frame', { 'Path': '/Frames/SeatFrame', 'CAN cluster': '/Network/CarCan', 'Id': '0x100', 'PDU': '/Pdus/SeatPdu', 'Sender': '/Ecus/SeatEcu', 'Receiver 1': '/Ecus/ClusterEcu' },
			'Added CAN-FRAME /Frames/SeatFrame to Network.arxml');
		await submit(window, 'New signal', { 'Path': '/Signals/Reminder', 'Length (bits)': '1' }, 'Added I-SIGNAL /Signals/Reminder to Network.arxml');
		await submit(window, 'New PDU', { 'Path': '/Pdus/ReminderPdu', 'Length (bytes)': '1', 'Signal 1': '/Signals/Reminder', 'Signal 1 start bit': '0' }, 'Added I-SIGNAL-I-PDU /Pdus/ReminderPdu to Network.arxml');
		await submit(window, 'New frame', { 'Path': '/Frames/ReminderFrame', 'CAN cluster': '/Network/CarCan', 'Id': '0x200', 'PDU': '/Pdus/ReminderPdu', 'Sender': '/Ecus/ClusterEcu', 'Receiver 1': '/Ecus/SeatEcu' },
			'Added CAN-FRAME /Frames/ReminderFrame to Network.arxml');
		await shot(window, '02-network');

		/*02 §3 the mapping, the reminder's ECU first with the mistake: its data has no signal yet*/
		const mapping = '/System/SeatbeltSystem/SeatbeltSystem_Mapping';
		const system = '/System/SeatbeltSystem';

		await submit(window, 'Map component', { System: system, Component: 'Seat', ECU: '/Ecus/SeatEcu' }, `Added SWC-TO-ECU-MAPPING ${mapping}/Seat_To_SeatEcu to Network.arxml`);
		await submit(window, 'Map component', { System: system, Component: 'Warning', ECU: '/Ecus/ClusterEcu' }, 'no SENDER-RECEIVER-TO-SIGNAL-MAPPING says which system signal carries it', false);
		await expect(window.getByTestId('edit-result')).toContainText('[TPS_SYST_01030, TPS_SystemTemplate §14.2.3]');
		await shot(window, '02-mistake-mapping');

		for (const [data, signal] of [['Seat/SeatOut/Occupied', 'Occupied'], ['Seat/SeatOut/Buckled', 'Buckled'], ['Warning/ReminderOut/Reminder', 'Reminder']])
		{
			await submit(window, 'Map data', { 'System': system, 'Data': data ?? '', 'System signal': `/Signals/${signal ?? ''}_System` }, `Added SENDER-RECEIVER-TO-SIGNAL-MAPPING ${mapping} to Network.arxml`);
		}

		await submit(window, 'Map component', { System: system, Component: 'Warning', ECU: '/Ecus/ClusterEcu' }, `Added SWC-TO-ECU-MAPPING ${mapping}/Warning_To_ClusterEcu to Network.arxml`);

		/*02 §5 derive, then the mistake: a value out of range, refused while typing*/
		await window.getByRole('button', { name: 'Configuration' }).click();

		const derive = window.getByRole('form', { name: 'Derive configuration' });

		for (const ecu of ECUS)
		{
			await derive.getByLabel('ECU', { exact: true }).selectOption(`/Ecus/${ecu}`);
			await derive.getByRole('button', { name: 'Derive' }).click();
			await expect(window.getByTestId('edit-result')).toContainText(`/${ecu}_Bsw into ${ecu}_Bsw.arxml`);
		}

		await shot(window, '02-derive');

		const tree = window.getByRole('navigation', { name: 'Module tree' });

		for (const path of ['/ClusterEcu_Bsw/Com/ComConfig', '/ClusterEcu_Bsw/Com/ComConfig/SeatPdu'])
		{
			await tree.locator(`li[data-path="${path}"]`).getByRole('button', { name: path.split('/').pop(), exact: true }).first().click();
		}

		const handle = window.getByRole('region', { name: 'Container SeatPdu' }).getByTestId('field-ComIPduHandleId');

		await handle.getByLabel('ComIPduHandleId', { exact: true }).fill('70000');
		await expect(handle.getByTestId('check-ComIPduHandleId')).toContainText('outside the allowed range 0..65535 [TPS_ECUC_02027]');
		await shot(window, '02-mistake-range');
		/*back to the derived value, the file's own: nothing left to check*/
		await handle.getByLabel('ComIPduHandleId', { exact: true }).fill('1');
		await expect(handle.getByTestId('check-ComIPduHandleId')).toHaveCount(0);

		/*02 §6 generate, 03 §1 build*/
		for (const ecu of ECUS)
		{
			await generate(window, ecu, false, `Generated the build folder of ${ecu} in build/${ecu}`);
		}

		await shot(window, '02-generate');

		if (HAS_MAKE)
		{
			for (const ecu of ECUS)
			{
				await generate(window, ecu, true, `Built ${join(folder, 'build', ecu, ecu)}.`);
			}

			await shot(window, '03-build');
		}

		/*03 §2 the panel, §3 the bus*/
		mkdirSync(join(folder, 'sim'), { recursive: true });
		cpSync(join(SEATBELT, 'sim', 'panel.json'), join(folder, 'sim', 'panel.json'));
		await window.getByRole('button', { name: 'Simulation' }).click();
		await window.getByRole('button', { name: 'Export bus' }).click();
		await expect(window.getByTestId('role-ClusterEcu')).toBeVisible();

		/*03 §4 run it: the real ClusterEcu answers the simulated seat, the telltale shows its answer*/
		if (HAS_MAKE && HAS_SIM)
		{
			await window.getByTestId('role-ClusterEcu').selectOption('run');
			await window.getByTestId('role-SeatEcu').selectOption('simulate');
			await window.getByRole('button', { name: 'Start' }).click();
			await expect(window.getByTestId('frame-ReminderFrame')).toContainText('Reminder=0', { timeout: 10_000 });

			await window.getByTestId('switch-Occupied').click();
			await expect(window.getByTestId('telltale-Reminder')).toHaveAttribute('data-on', 'true');
			await expect(window.getByTestId('frame-ReminderFrame')).toContainText('Reminder=1');
			await shot(window, '03-simulation');

			await window.getByTestId('switch-Buckled').click();
			await expect(window.getByTestId('telltale-Reminder')).toHaveAttribute('data-on', 'false');
			await window.getByRole('button', { name: 'Stop' }).click();
		}

		/*byte for byte the seatbelt example: the model, the generated files, the Makefiles and the bus*/
		for (const name of readdirSync(SEATBELT).filter((file) => file.endsWith('.arxml')))
		{
			expect(readFileSync(join(folder, name), 'utf8'), name).toBe(committedWithoutComments(SEATBELT, name));
		}

		for (const sub of ['gen', ...ECUS.flatMap((ecu) => [`bsw/${ecu}`, `rte/${ecu}`])])
		{
			expect(filesOf(join(folder, sub)), sub).toEqual(filesOf(join(SEATBELT, sub)));
		}

		for (const ecu of ECUS)
		{
			expect(readFileSync(join(folder, 'build', ecu, 'Makefile'), 'utf8'), ecu).toBe(readFileSync(join(SEATBELT, 'build', ecu, 'Makefile'), 'utf8'));
		}

		expect(readFileSync(join(folder, 'sim', 'bus.json'), 'utf8')).toBe(readFileSync(join(SEATBELT, 'sim', 'bus.json'), 'utf8'));
		expect(existsSync(join(folder, 'extract'))).toBe(false);
	}

	finally
	{
		await app.close();
		rmSync(parent, { recursive: true, force: true });
	}
});


test('tutorial 04\'s picture: interior-light\'s panel with a door open and the real BodyEcu answering', async () =>
{
	/*panel.e2e tests the panel, this only takes the picture*/
	test.skip(!SCREENSHOTS || !HAS_SIM || !existsSync(BODY), 'only with VGT_SCREENSHOTS=1, vgt-sim and a built BodyEcu');

	/*a copy, so the picture shows no path of the machine it was taken on*/
	const parent = mkdtempSync(join(tmpdir(), 'vgt-tutorial-e2e-'));
	const folder = join(parent, 'interior-light');
	const bus = String(40000 + Math.floor(Math.random() * 20000));

	cpSync(INTERIOR, folder, { recursive: true });

	const app = await electron.launch({ args: [APP, '--project', folder], env: { ...process.env, VGT_VCAN_BUS: bus }, colorScheme: 'light', timeout: 30_000 });

	try
	{
		const window = await app.firstWindow();

		await window.setViewportSize({ width: 1280, height: 800 });
		await window.getByRole('button', { name: 'Simulation' }).click();
		await window.getByTestId('role-BodyEcu').selectOption('run');
		await window.getByTestId('role-DoorEcu').selectOption('simulate');
		await window.getByRole('button', { name: 'Start' }).click();
		await expect(window.getByTestId('frame-LampFrame')).toContainText('LampState=0', { timeout: 10_000 });

		await window.getByTestId('door-FrontLeft').click();
		await expect(window.getByTestId('lamp-LampState')).toHaveAttribute('data-on', 'true');
		await shot(window, '04-panel');
		await window.getByRole('button', { name: 'Stop' }).click();
	}

	finally
	{
		await app.close();
		rmSync(parent, { recursive: true, force: true });
	}
});
