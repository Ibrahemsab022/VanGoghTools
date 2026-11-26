/***************************************************************************************************
 * @file:           com.test.ts
 * @brief:          Builds the runtime's Com with gcc against com-loop.arxml, runs its unit test and two virtual ECUs on the whole stack
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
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
	throw new Error('VGT_REQUIRE_GCC=1 but "gcc" isn\'t on the PATH. Com must be tested in CI.');
}

if (!hasGcc)
{
	console.warn('[com.test] skipped: "gcc" isn\'t on the PATH, install it to test the runtime\'s Com.');
}

const RUNTIME = fileURLToPath(new URL('../../../../runtime/', import.meta.url));
const STUBS = fileURLToPath(new URL('../fixtures/stubs/', import.meta.url));
const FIXTURE = new URL('../fixtures/com-loop.arxml', import.meta.url);
const work = mkdtempSync(join(tmpdir(), 'vgt-com-'));
const exe = (name: string): string => join(work, (process.platform === 'win32') ? `${name}.exe` : name);

/*Winsock lives in its own library*/
const LIBS = (process.platform === 'win32') ? ['-lws2_32'] : [];

/*Com alone, PduR and the RTE faked by the test; and Com with everything below it for the two virtual ECUs*/
const COM = [join(RUNTIME, 'Com', 'Com.c'), join(work, 'Com_Cfg.c'), join(RUNTIME, 'Det', 'Det.c')];
const STACK = [...COM, join(RUNTIME, 'PduR', 'PduR.c'), join(work, 'PduR_Cfg.c'), join(RUNTIME, 'CanIf', 'CanIf.c'), join(work, 'CanIf_Cfg.c'), join(RUNTIME, 'Can', 'Can.c'), join(work, 'Can_Cfg.c'), join(RUNTIME, 'VCan', 'VCan.c'), join(RUNTIME, 'VCan', 'VCan_Os.c')];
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


/*builds one test program with its sources, gcc's status and output*/
function build(name: string, sources: readonly string[], test: string): { status: number | null; output: string }
{
	const result = spawnSync('gcc', [...FLAGS, ...INCLUDES, ...sources, join(RUNTIME, 'Com', 'test', test), '-o', exe(name), ...LIBS], { encoding: 'utf8' });

	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}


/*one peer process: its exit code and output; onLine sees each stdout line as it comes*/
function run(args: readonly string[], port: number, onLine: (line: string) => void = () => undefined): Promise<{ status: number | null; output: string }>
{
	return new Promise((resolve) =>
	{
		const child = spawn(exe('Com_Peer'), args, { env: { ...process.env, VGT_VCAN_BUS: String(port) } });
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

describe.skipIf(!hasGcc)('the runtime\'s Com (gcc), alone and on PduR, CanIf, Can and the virtual bus', () =>
{
	/*the generated Std/Platform types and com-loop.arxml's configuration (Com, PduR, CanIf, Can, Rte, Det, ComStack) in work/*/
	beforeAll(() =>
	{
		const result = generateConfig([{ name: 'com-loop.arxml', text: readFileSync(FIXTURE, 'utf8') }], '/ComLoop_Bsw', VERSION);

		expect(result.issues).toEqual([]);
		writeFileSync(join(work, 'Std_Types.h'), stdTypesHeader(VERSION));
		writeFileSync(join(work, 'Platform_Types.h'), platformTypesHeader(VERSION));

		for (const file of result.files)
		{
			writeFileSync(join(work, file.name), file.text);
		}
	});


	it('Com_Test: the packed bytes of TPS_SystemTemplate Figures 6.8 and 6.9, sign extension, transfer properties, short and deferred I-PDUs, every development error [SWS_Com_00007 - 91014]', () =>
	{
		expect(build('Com_Test', COM, 'Com_Test.c')).toEqual({ status: 0, output: '' });

		const result = spawnSync(exe('Com_Test'), { encoding: 'utf8', timeout: 20_000 });

		expect({ status: result.status, stdout: result.stdout.replace(/\r\n/g, '\n') }).toEqual({ status: 0, stdout: '60 checks, 0 failed\n' });
	});


	it('two virtual ECUs exchange signals from Com_SendSignal to Rte_COMCbk and Com_ReceiveSignal through the whole stack (roadmap X3c)', async () =>
	{
		const port = randomBus();
		let ready: () => void = () => undefined;
		const answerReady = new Promise<void>((resolve) => { ready = resolve; });

		expect(build('Com_Peer', STACK, 'Com_Peer.c')).toEqual({ status: 0, output: '' });

		const answer = run(['answer', '16'], port, (line) => { if (line === 'ready') { ready(); } });

		await answerReady;

		expect(await run(['ask', '16'], port)).toEqual({ status: 0, output: 'ask: 16 of 16 answered\n' });
		expect(await answer).toEqual({ status: 0, output: 'ready\nanswer: 16 of 16 answered\n' });
	});
}, 60_000);
