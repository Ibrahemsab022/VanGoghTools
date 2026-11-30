/***************************************************************************************************
 * @file:           simulation.e2e.ts
 * @brief:          The simulation workspace against a real vgt-sim serve and the real BodyEcu: set, record, replay
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:07 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron as electron, expect, test } from '@playwright/test';


/******************* Constants *******************/

/*resolve() drops the trailing separator, see smoke.e2e.ts (CI run 46031180800)*/
const APP = resolve(fileURLToPath(new URL('..', import.meta.url)));
const EXAMPLE = fileURLToPath(new URL('../../../examples/interior-light', import.meta.url));
const BODY = join(EXAMPLE, 'build', 'BodyEcu', (process.platform === 'win32') ? 'BodyEcu.exe' : 'BodyEcu');

/*in CI a missing executable is a failure, not a skip (the examples' rule, see tests/test_interior_light.py)*/
if (!existsSync(BODY) && (process.env.VGT_REQUIRE_GCC === '1'))
{
	throw new Error(`VGT_REQUIRE_GCC=1 but ${BODY} isn't built. Run "vgt build examples/interior-light --package /BodyEcu_Bsw --src examples/interior-light/src --out examples/interior-light/build/BodyEcu".`);
}


/******************* Tests *******************/

test('runs BodyEcu next to a simulated DoorEcu: the trace in both modes, a set door turns the lamp on, a recording of it replays', async () =>
{
	test.skip(!existsSync(BODY), `${BODY} isn't built yet: build it with vgt build (examples/interior-light/commands.txt)`);

	/*a bus of its own, so another simulation on this machine can't get in the way*/
	const bus = String(40000 + Math.floor(Math.random() * 20000));
	const folder = mkdtempSync(join(tmpdir(), 'vgt-e2e-'));
	const log = join(folder, 'door.log');
	const app = await electron.launch({ args: [APP, '--project', EXAMPLE], env: { ...process.env, VGT_VCAN_BUS: bus }, timeout: 30_000 });

	try
	{
		const window = await app.firstWindow();
		const lamp = window.getByTestId('frame-LampFrame');
		const status = window.getByTestId('sim-status');

		/*the native dialogs can't be clicked by a test, so they answer with the log file right away*/
		await app.evaluate(({ dialog }, file) =>
		{
			dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
			dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
		}, log);

		await window.getByRole('button', { name: 'Simulation' }).click();
		await window.getByTestId('role-BodyEcu').selectOption('run');
		await window.getByTestId('role-DoorEcu').selectOption('simulate');
		await window.getByRole('button', { name: 'Start' }).click();

		/*booted, every door closed: the lamp is off*/
		await expect(lamp).toContainText('LampState=0', { timeout: 10_000 });

		/*the fixed row: DoorFrame is 1 byte from DoorEcu, which the simulator sends every 10 ms (the poll rides out a late one)*/
		const door = window.getByTestId('frame-DoorFrame').locator('td');
		await expect(door.nth(2)).toHaveText('1');
		await expect(door.nth(4)).toHaveText('DoorEcu');
		await expect.poll(async () => Number(await door.nth(7).textContent())).toBeGreaterThan(5);
		await expect.poll(async () => Number(await door.nth(7).textContent())).toBeLessThan(50);

		/*scrolling: a line per frame, the oldest dropped after the last 1000; back to fixed, one row per id again*/
		await window.getByTestId('trace-scrolling').click();
		await expect(window.getByTestId('frame-DoorFrame')).toHaveCount(0);
		await expect.poll(() => window.getByTestId('line-DoorFrame').count()).toBeGreaterThan(1);
		await expect.poll(() => window.locator('.trace tbody tr').count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(1000);
		await expect(window.locator('.trace tbody tr')).toHaveCount(1000);
		await window.getByTestId('trace-fixed').click();
		await expect(window.getByTestId('frame-DoorFrame')).toHaveCount(1);
		await expect(window.getByTestId('line-DoorFrame')).toHaveCount(0);

		/*a door opens while it's recorded: the lamp goes on, and stays on in the recording's last frames*/
		await window.getByRole('button', { name: 'Record…' }).click();
		await expect(status).toContainText('Recording to');
		await window.getByTestId('set-FrontLeft').fill('1');
		await expect(window.getByTestId('frame-DoorFrame')).toContainText('FrontLeft=1');
		await expect(lamp).toContainText('LampState=1');
		await window.getByRole('button', { name: 'Stop recording' }).click();
		await expect(status).toHaveText('Recording stopped.');
		await window.getByRole('button', { name: 'Stop', exact: true }).click();
		await expect(status).toHaveText('Stopped.');

		/*again without DoorEcu: nobody sends the doors, the lamp is off until the recording plays them back*/
		await window.getByTestId('role-DoorEcu').selectOption('off');
		await window.getByRole('button', { name: 'Start' }).click();
		await expect(lamp).toContainText('LampState=0', { timeout: 10_000 });
		await expect(window.getByTestId('frame-DoorFrame')).toHaveCount(0);

		await window.getByRole('button', { name: 'Replay…' }).click();
		await expect(status).toHaveText(/^Replayed [1-9]\d* frames\.$/, { timeout: 15_000 });
		await expect(window.getByTestId('frame-DoorFrame')).toContainText('FrontLeft=1');
		await expect(lamp).toContainText('LampState=1');
	}

	finally
	{
		await app.close();
		rmSync(folder, { recursive: true, force: true });
	}
});
