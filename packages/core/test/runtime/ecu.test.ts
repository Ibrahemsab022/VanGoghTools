/***************************************************************************************************
 * @file:           ecu.test.ts
 * @brief:          Builds both vehicle-speed ECUs with their generated Makefile, boots them on one virtual bus and watches the speed arrive
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     06:45 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { generateBuild } from '../../src/generate/build.js';
import { VERSION } from '../../src/index.js';


/******************* Setup *******************/

const hasGcc = spawnSync('gcc', ['--version'], { encoding: 'utf8' }).status === 0;

/*GNU make is "mingw32-make" in a plain MinGW install*/
const MAKE = ['make', 'mingw32-make'].find((name) => spawnSync(name, ['--version'], { encoding: 'utf8' }).status === 0);
const hasToolchain = hasGcc && (MAKE !== undefined);

/*CI sets VGT_REQUIRE_GCC=1: there a missing compiler or make is a failure, never a quiet skip*/
if (!hasToolchain && (process.env['VGT_REQUIRE_GCC'] === '1'))
{
	throw new Error('VGT_REQUIRE_GCC=1 but "gcc" or "make" (or "mingw32-make") isn\'t on the PATH. The example ECUs must be built and booted in CI.');
}

if (!hasToolchain)
{
	console.warn('[ecu.test] skipped: "gcc" or "make" isn\'t on the PATH, install both to build and boot the example ECUs.');
}

const RUNTIME = fileURLToPath(new URL('../../../../runtime/', import.meta.url));
const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const SRC = fileURLToPath(new URL('src/', EXAMPLE_URL));
const work = mkdtempSync(join(tmpdir(), 'vgt-ecu-'));
const exe = (name: string): string => join(work, name, (process.platform === 'win32') ? `${name}.exe` : name);

/*how many speeds the dashboard has to show, and how long that may take*/
const SPEEDS = 20;
const TIMEOUT_MS = 30_000;

const running: ChildProcess[] = [];

afterAll(() =>
{
	running.forEach((child) => { child.kill(); });
	/*on Windows a killed ECU may still hold its .exe for a moment, so the delete retries (EPERM/EBUSY)*/
	rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});


/******************* Helpers *******************/

/*the example's .arxml files; for DashboardEcu the OS calls the probe's PostTaskHook (test only)*/
function inputs(): { name: string; text: string }[]
{
	return readdirSync(EXAMPLE_URL).filter((name) => name.endsWith('.arxml')).sort().map((name) =>
	{
		const text = readFileSync(new URL(name, EXAMPLE_URL), 'utf8');
		const hooked = text.replace(/(OsHooks\/OsPostTaskHook<\/DEFINITION-REF>\s*<VALUE>)false/, '$1true');

		expect((name !== 'DashboardEcu_Bsw.arxml') || (hooked !== text)).toBe(true);
		return { name, text: (name === 'DashboardEcu_Bsw.arxml') ? hooked : text };
	});
}


/*one virtual ECU built the way "vgt build" does it: its generated build folder in work/<ecu>/, then make; the
  application folder is work/app/ (a copy of the example's src/, so it's on the same drive as the build folder),
  and DashboardEcu links the probe in place of Dashboard.c through make's APP_SRCS; make's status and output*/
function build(ecu: string, application: string | undefined): { status: number | null; output: string }
{
	const result = generateBuild(inputs(), `/${ecu}_Bsw`, '../app', VERSION);

	expect(result.issues).toEqual([]);
	result.files.forEach((file) =>
	{
		mkdirSync(dirname(join(work, ecu, file.name)), { recursive: true });
		writeFileSync(join(work, ecu, file.name), file.text);
	});

	const overrides = (application === undefined) ? [] : [`APP_SRCS=../app/${application}`];
	const made = spawnSync(MAKE ?? 'make', ['-s', '-C', join(work, ecu), ...overrides], { encoding: 'utf8' });

	return { status: made.status, output: `${made.stdout}${made.stderr}` };
}


/*a bus of our own, so parallel runs on one host don't hear each other*/
function randomBus(): number
{
	return 40000 + Math.floor(Math.random() * 9000);
}


/******************* Tests *******************/

describe.skipIf(!hasToolchain)('the vehicle-speed example as two virtual ECUs built by their generated Makefiles (gcc, make): EcuM boots each one, the Os schedules its runnables (roadmap X4, X5)', () =>
{
	/*the applications both ECUs build with, and the probe next to them*/
	beforeAll(() =>
	{
		mkdirSync(join(work, 'app'));
		readdirSync(SRC).forEach((name) => { copyFileSync(join(SRC, name), join(work, 'app', name)); });
		copyFileSync(join(RUNTIME, 'EcuM', 'test', 'Probe_Dashboard.c'), join(work, 'app', 'Probe_Dashboard.c'));
	});


	it('SensorEcu sends a rising speed every 10 ms and DashboardEcu shows it: EcuM_Init, StartOS, Task_Startup, Task_Bsw and the runnables [SWS_EcuM_02411, SWS_EcuM_02806]', async () =>
	{
		expect(build('SensorEcu', undefined)).toEqual({ status: 0, output: '' });
		expect(build('DashboardEcu', 'Probe_Dashboard.c')).toEqual({ status: 0, output: '' });

		const env = { ...process.env, VGT_VCAN_BUS: String(randomBus()) };
		const started = Date.now();
		const speeds: number[] = [];
		let output = '';

		const shown = new Promise<void>((resolve) =>
		{
			const dashboard = spawn(exe('DashboardEcu'), [], { env });

			running.push(dashboard);
			dashboard.stdout.on('data', (chunk: Buffer) =>
			{
				output += chunk.toString();
				speeds.splice(0, speeds.length, ...[...output.matchAll(/^speed (\d+)\r?$/gm)].map((match) => Number(match[1])));

				if (speeds.length >= SPEEDS)
				{
					resolve();
				}
			});
			dashboard.on('close', () => { resolve(); });
			setTimeout(resolve, TIMEOUT_MS);
		});

		running.push(spawn(exe('SensorEcu'), [], { env }));
		await shown;
		running.forEach((child) => { child.kill(); });

		/*the speed climbs 1 km/h per 10 ms run; a frame overwritten before the dashboard read it skips a value, so only
		  "rising" is checked, not "+1 each time", and the time is logged, not asserted (Sleep is coarse on Windows)*/
		console.log(`[ecu.test] ${speeds.length} speeds in ${Date.now() - started} ms: ${speeds.slice(0, 8).join(', ')}, ...`);
		expect(output.replace(/\r\n/g, '\n').split('\n').filter((line) => (line !== '') && !/^speed \d+$/.test(line))).toEqual([]);
		expect(speeds.length).toBeGreaterThanOrEqual(SPEEDS);
		expect(speeds.every((speed, index) => (speed >= 1) && (speed <= 250) && ((index === 0) || (speed > (speeds[index - 1] ?? 0))))).toBe(true);
	});
}, 90_000);
