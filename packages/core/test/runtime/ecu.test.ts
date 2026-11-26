/***************************************************************************************************
 * @file:           ecu.test.ts
 * @brief:          Builds both vehicle-speed ECUs from the generated files and the runtime, boots them on one virtual bus and watches the speed arrive
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     05:30 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { generateConfig } from '../../src/generate/config.js';
import { generateContract } from '../../src/generate/contract.js';
import { generateRte } from '../../src/generate/rte.js';
import { VERSION } from '../../src/index.js';


/******************* Setup *******************/

const FLAGS = ['-std=c99', '-pedantic', '-Wall', '-Wextra', '-Werror'];

const hasGcc = spawnSync('gcc', ['--version'], { encoding: 'utf8' }).status === 0;

/*CI sets VGT_REQUIRE_GCC=1: there a missing compiler is a failure, never a quiet skip*/
if (!hasGcc && (process.env['VGT_REQUIRE_GCC'] === '1'))
{
	throw new Error('VGT_REQUIRE_GCC=1 but "gcc" isn\'t on the PATH. The example ECUs must be booted in CI.');
}

if (!hasGcc)
{
	console.warn('[ecu.test] skipped: "gcc" isn\'t on the PATH, install it to boot the example ECUs.');
}

const RUNTIME = fileURLToPath(new URL('../../../../runtime/', import.meta.url));
const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const SRC = fileURLToPath(new URL('src/', EXAMPLE_URL));
const work = mkdtempSync(join(tmpdir(), 'vgt-ecu-'));
const exe = (name: string): string => join(work, (process.platform === 'win32') ? `${name}.exe` : name);

/*Winsock lives in its own library*/
const LIBS = (process.platform === 'win32') ? ['-lws2_32'] : [];

/*the whole stack under the RTE, the same for both ECUs*/
const MODULES = ['Os/Os.c', 'Os/Os_Host.c', 'EcuM/EcuM.c', 'EcuM/EcuM_Main.c', 'CanSM/CanSM.c', 'Com/Com.c', 'PduR/PduR.c', 'CanIf/CanIf.c', 'Can/Can.c', 'VCan/VCan.c', 'VCan/VCan_Os.c', 'Det/Det.c'].map((path) => join(RUNTIME, path));
const GENERATED = ['Can_Cfg.c', 'CanIf_Cfg.c', 'PduR_Cfg.c', 'Com_Cfg.c', 'Os_Cfg.c', 'EcuM_Callout_Stubs.c'];
const FOLDERS = ['Os', 'EcuM', 'CanSM', 'Com', 'PduR', 'CanIf', 'Can', 'ComStack', 'Det', 'VCan'].map((folder) => join(RUNTIME, folder));

/*how many speeds the dashboard has to show, and how long that may take*/
const SPEEDS = 20;
const TIMEOUT_MS = 30_000;

const running: ChildProcess[] = [];

afterAll(() =>
{
	running.forEach((child) => { child.kill(); });
	rmSync(work, { recursive: true, force: true });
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


/*writes generated files into a folder of work/*/
function writeAll(folder: string, files: readonly { name: string; text: string }[]): string
{
	const path = join(work, folder);

	mkdirSync(path, { recursive: true });
	files.forEach((file) => { writeFileSync(join(path, file.name), file.text); });

	return path;
}


/*one virtual ECU: the runtime, its generated configuration and RTE, and its application; gcc's status and output*/
function build(ecu: string, application: string): { status: number | null; output: string }
{
	const all = inputs();
	const config = generateConfig(all, `/${ecu}_Bsw`, VERSION);
	const rte = generateRte(all, `/${ecu}_Bsw`, VERSION);

	expect([...config.issues, ...rte.issues]).toEqual([]);

	const bsw = writeAll(`${ecu}-bsw`, config.files);
	const rteFolder = writeAll(`${ecu}-rte`, rte.files);
	const includes = [join(work, 'gen'), bsw, rteFolder, ...FOLDERS, SRC].flatMap((folder) => ['-I', folder]);
	const sources = [...MODULES, ...GENERATED.map((name) => join(bsw, name)), join(rteFolder, 'Rte.c'), application];
	const result = spawnSync('gcc', [...FLAGS, ...includes, ...sources, '-o', exe(ecu), ...LIBS], { encoding: 'utf8' });

	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}


/*a bus of our own, so parallel runs on one host don't hear each other*/
function randomBus(): number
{
	return 40000 + Math.floor(Math.random() * 9000);
}


/******************* Tests *******************/

describe.skipIf(!hasGcc)('the vehicle-speed example as two virtual ECUs (gcc): EcuM boots each one, the Os schedules its runnables (roadmap X4)', () =>
{
	/*the contract headers both applications compile against*/
	beforeAll(() =>
	{
		const contract = generateContract(inputs(), VERSION);

		expect(contract.issues).toEqual([]);
		writeAll('gen', contract.files);
	});


	it('SensorEcu sends a rising speed every 10 ms and DashboardEcu shows it: EcuM_Init, StartOS, Task_Startup, Task_Bsw and the runnables [SWS_EcuM_02411, SWS_EcuM_02806]', async () =>
	{
		expect(build('SensorEcu', join(SRC, 'SpeedSensor.c'))).toEqual({ status: 0, output: '' });
		expect(build('DashboardEcu', join(RUNTIME, 'EcuM', 'test', 'Probe_Dashboard.c'))).toEqual({ status: 0, output: '' });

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
