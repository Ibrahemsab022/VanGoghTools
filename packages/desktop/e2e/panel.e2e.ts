/***************************************************************************************************
 * @file:           panel.e2e.ts
 * @brief:          The simulation panel against a real vgt-sim serve: the vehicle's doors and lamp, the speed slider
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           29-11-2026
 * Last Update:     03:25 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';


/******************* Constants *******************/

/*resolve() drops the trailing separator, see smoke.e2e.ts (CI run 46031180800)*/
const APP = resolve(fileURLToPath(new URL('..', import.meta.url)));
const EXE = (process.platform === 'win32') ? '.exe' : '';
const INTERIOR = fileURLToPath(new URL('../../../examples/interior-light', import.meta.url));
const SPEED = fileURLToPath(new URL('../../../examples/vehicle-speed', import.meta.url));
const BODY = join(INTERIOR, 'build', 'BodyEcu', `BodyEcu${EXE}`);
const DASHBOARD = join(SPEED, 'build', 'DashboardEcu', `DashboardEcu${EXE}`);

/*in CI a missing executable is a failure, not a skip (the examples' rule, see simulation.e2e.ts)*/
for (const executable of [BODY, DASHBOARD])
{
	if (!existsSync(executable) && (process.env.VGT_REQUIRE_GCC === '1'))
	{
		throw new Error(`VGT_REQUIRE_GCC=1 but ${executable} isn't built. Build it as the example's commands.txt says (vgt build).`);
	}
}


/******************* Helpers *******************/

/*opens the project on a bus of its own and starts it with the given roles; gives the app and its window*/
async function startSimulation(folder: string, roles: Record<string, string>): Promise<{ app: ElectronApplication; window: Page }>
{
	const bus = String(40000 + Math.floor(Math.random() * 20000));
	const app = await electron.launch({ args: [APP, '--project', folder], env: { ...process.env, VGT_VCAN_BUS: bus }, timeout: 30_000 });
	const window = await app.firstWindow();

	await window.getByRole('button', { name: 'Simulation' }).click();

	for (const [ecu, role] of Object.entries(roles))
	{
		await window.getByTestId(`role-${ecu}`).selectOption(role);
	}

	await window.getByRole('button', { name: 'Start' }).click();
	return { app, window };
}


/******************* Tests *******************/

test('interior-light: clicking a door, the switch or the push button with the real BodyEcu running turns the cabin lamp, the telltale and the dome light on, closing turns them off', async () =>
{
	test.skip(!existsSync(BODY), `${BODY} isn't built yet: build it with vgt build (examples/interior-light/commands.txt)`);

	const { app, window } = await startSimulation(INTERIOR, { BodyEcu: 'run', DoorEcu: 'simulate' });

	try
	{
		const door = window.getByTestId('door-FrontLeft');
		const lamp = window.getByTestId('lamp-LampState');

		/*booted, every door closed: BodyEcu says the lamp is off*/
		await expect(window.getByTestId('frame-LampFrame')).toContainText('LampState=0', { timeout: 10_000 });
		await expect(lamp).toHaveAttribute('data-on', 'false');
		await expect(door).toHaveAttribute('aria-disabled', 'false');

		await door.click();
		await expect(door).toHaveAttribute('data-open', 'true');
		await expect(lamp).toHaveAttribute('data-on', 'true');

		/*the simulated signal's field follows the bus too, not only the panel*/
		await expect(window.getByTestId('set-FrontLeft')).toHaveValue('1');

		await door.click();
		await expect(door).toHaveAttribute('data-open', 'false');
		await expect(lamp).toHaveAttribute('data-on', 'false');
		await expect(window.getByTestId('set-FrontLeft')).toHaveValue('0');

		/*the switch sets the same signal: the car's door opens with it, BodyEcu's answer lights the telltale and swaps the dome light picture*/
		const flip = window.getByTestId('switch-FrontLeft');
		const telltale = window.getByTestId('telltale-LampState');
		const picture = window.getByTestId('image-LampState');

		await expect(picture).toHaveAttribute('data-value', '0');
		await flip.click();
		await expect(flip).toHaveAttribute('aria-checked', 'true');
		await expect(door).toHaveAttribute('data-open', 'true');
		await expect(telltale).toHaveAttribute('data-on', 'true');
		await expect(picture).toHaveAttribute('data-value', '1');

		await flip.click();
		await expect(telltale).toHaveAttribute('data-on', 'false');
		await expect(picture).toHaveAttribute('data-value', '0');

		/*the push button holds RearRight open only while it's held down*/
		await window.getByTestId('button-RearRight').hover();
		await window.mouse.down();
		await expect(window.getByTestId('door-RearRight')).toHaveAttribute('data-open', 'true');
		await expect(lamp).toHaveAttribute('data-on', 'true');
		await window.mouse.up();
		await expect(window.getByTestId('door-RearRight')).toHaveAttribute('data-open', 'false');
		await expect(lamp).toHaveAttribute('data-on', 'false');
	}

	finally
	{
		await app.close();
	}
});

test('vehicle-speed: the slider sets a simulated speed, the gauge shows it and the real dashboard\'s OverSpeed lamp follows', async () =>
{
	test.skip(!existsSync(DASHBOARD), `${DASHBOARD} isn't built yet: build it with vgt build (examples/vehicle-speed/commands.txt)`);

	const { app, window } = await startSimulation(SPEED, { DashboardEcu: 'run', SensorEcu: 'simulate' });

	try
	{
		const slider = window.getByTestId('slider-VehicleSpeed');
		const gauge = window.getByTestId('gauge-VehicleSpeed');
		const lamp = window.getByTestId('lamp-OverSpeed');

		await expect(window.getByTestId('frame-WarningFrame')).toBeVisible({ timeout: 10_000 });
		await expect(slider).toBeEnabled();

		/*above the dashboard's 120 limit (examples/vehicle-speed/src/Dashboard.c)*/
		await slider.fill('130');
		await expect(gauge).toHaveText('130');
		await expect(window.getByTestId('display-VehicleSpeed')).toHaveAttribute('data-value', '130');
		await expect(lamp).toHaveAttribute('data-on', 'true');
		await expect(window.getByTestId('telltale-OverSpeed')).toHaveAttribute('data-on', 'true');

		await slider.fill('50');
		await expect(gauge).toHaveText('50');
		await expect(window.getByTestId('display-VehicleSpeed')).toHaveAttribute('data-value', '50');
		await expect(lamp).toHaveAttribute('data-on', 'false');
		await expect(window.getByTestId('telltale-OverSpeed')).toHaveAttribute('data-on', 'false');
	}

	finally
	{
		await app.close();
	}
});
