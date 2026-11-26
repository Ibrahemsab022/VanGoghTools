/***************************************************************************************************
 * @file:           can.test.ts
 * @brief:          Builds the runtime's Can driver with gcc against can-loop.arxml, runs its unit test and two virtual ECUs
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     05:36 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { generateConfig } from '../../src/generate/config.js';
import { platformTypesHeader, stdTypesHeader } from '../../src/generate/templates.js';
import { VERSION } from '../../src/index.js';


/******************* Setup *******************/

const FLAGS = ['-std=c99', '-pedantic', '-Wall', '-Wextra', '-Werror'];

const hasGcc = spawnSync('gcc', ['--version'], { encoding: 'utf8' }).status === 0;

/*CI sets VGT_REQUIRE_GCC=1: there a missing compiler is a failure, never a quiet skip*/
if (!hasGcc && (process.env['VGT_REQUIRE_GCC'] === '1'))
{
	throw new Error('VGT_REQUIRE_GCC=1 but "gcc" isn\'t on the PATH. The Can driver must be tested in CI.');
}

if (!hasGcc)
{
	console.warn('[can.test] skipped: "gcc" isn\'t on the PATH, install it to test the runtime\'s Can driver.');
}

const RUNTIME = fileURLToPath(new URL('../../../../runtime/', import.meta.url));
const STUBS = fileURLToPath(new URL('../fixtures/stubs/', import.meta.url));
const FIXTURE = new URL('../fixtures/can-loop.arxml', import.meta.url);
const work = mkdtempSync(join(tmpdir(), 'vgt-can-'));
const exe = (name: string): string => join(work, (process.platform === 'win32') ? `${name}.exe` : name);

/*Winsock lives in its own library*/
const LIBS = (process.platform === 'win32') ? ['-lws2_32'] : [];

/*the driver with everything it needs: Det, the virtual bus, the generated Can_Cfg.c*/
const DRIVER = [join(RUNTIME, 'Can', 'Can.c'), join(work, 'Can_Cfg.c'), join(RUNTIME, 'Det', 'Det.c'), join(RUNTIME, 'VCan', 'VCan.c'), join(RUNTIME, 'VCan', 'VCan_Os.c')];
const INCLUDES = [work, join(RUNTIME, 'Com'), join(RUNTIME, 'PduR'), join(RUNTIME, 'CanIf'), join(RUNTIME, 'Can'), join(RUNTIME, 'ComStack'), join(RUNTIME, 'Det'), join(RUNTIME, 'VCan'), join(RUNTIME, 'CanSM'), join(RUNTIME, 'test'), STUBS].flatMap((folder) => ['-I', folder]);

afterAll(() =>
{
	rmSync(work, { recursive: true, force: true });
});


/******************* Helpers *******************/

/*a bus of our own, so parallel runs on one host don't hear each other*/
function randomBus(): number
{
	return 40000 + Math.floor(Math.random() * 9000);
}


/*builds one test program with the driver, gcc's status and output*/
function build(name: string, test: string): { status: number | null; output: string }
{
	const result = spawnSync('gcc', [...FLAGS, ...INCLUDES, ...DRIVER, join(RUNTIME, 'Can', 'test', test), '-o', exe(name), ...LIBS], { encoding: 'utf8' });

	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}


/*one peer process: its exit code and output; onLine sees each stdout line as it comes*/
function run(args: readonly string[], port: number, onLine: (line: string) => void = () => undefined): Promise<{ status: number | null; output: string }>
{
	return new Promise((resolve) =>
	{
		const child = spawn(exe('Can_Peer'), args, { env: { ...process.env, VGT_VCAN_BUS: String(port) } });
		let output = '';

		child.stdout.on('data', (chunk: Buffer) =>
		{
			output += chunk.toString();
			output.replace(/\r\n/g, '\n').split('\n').slice(0, -1).forEach(onLine);
		});
		child.on('close', (status) => { resolve({ status, output: output.replace(/\r\n/g, '\n') }); });
	});
}


/******************* Tests *******************/

describe.skipIf(!hasGcc)('the runtime\'s Can driver (gcc), on the virtual bus', () =>
{
	/*the generated Std/Platform types and can-loop.arxml's configuration (Can_Cfg.c/.h, Det, ComStack) in work/*/
	beforeAll(() =>
	{
		const result = generateConfig([{ name: 'can-loop.arxml', text: readFileSync(FIXTURE, 'utf8') }], '/CanLoop_Bsw', VERSION);

		expect(result.issues).toEqual([]);
		writeFileSync(join(work, 'Std_Types.h'), stdTypesHeader(VERSION));
		writeFileSync(join(work, 'Platform_Types.h'), platformTypesHeader(VERSION));

		for (const file of result.files)
		{
			writeFileSync(join(work, file.name), file.text);
		}
	});


	it('Can_Test: state machine, every development error, CAN_BUSY, confirmations, filters and id types [SWS_Can_00103 - 91019]', () =>
	{
		const program = build('Can_Test', 'Can_Test.c');

		expect(program).toEqual({ status: 0, output: '' });

		const result = spawnSync(exe('Can_Test'), { encoding: 'utf8', env: { ...process.env, VGT_VCAN_BUS: String(randomBus()) }, timeout: 20_000 });

		expect({ status: result.status, stdout: result.stdout.replace(/\r\n/g, '\n') }).toEqual({ status: 0, stdout: '65 checks, 0 failed\n' });
	});


	it('two virtual ECUs exchange frames through Can_Write and Can_MainFunction_Read, each one confirmed (roadmap X2)', async () =>
	{
		const port = randomBus();
		let ready: () => void = () => undefined;
		const answerReady = new Promise<void>((resolve) => { ready = resolve; });

		expect(build('Can_Peer', 'Can_Peer.c')).toEqual({ status: 0, output: '' });

		const answer = run(['answer', '16'], port, (line) => { if (line === 'ready') { ready(); } });

		await answerReady;

		expect(await run(['ask', '16'], port)).toEqual({ status: 0, output: 'ask: 16 of 16 answered\n' });
		expect(await answer).toEqual({ status: 0, output: 'ready\nanswer: 16 of 16 answered, 16 confirmed\n' });
	});
}, 60_000);
