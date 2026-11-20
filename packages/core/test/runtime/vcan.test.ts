/***************************************************************************************************
 * @file:           vcan.test.ts
 * @brief:          Builds the virtual CAN bus with gcc and lets two processes exchange frames over it
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { platformTypesHeader, stdTypesHeader } from '../../src/generate/templates.js';
import { VERSION } from '../../src/index.js';


/******************* Setup *******************/

const FLAGS = ['-std=c99', '-pedantic', '-Wall', '-Wextra', '-Werror'];

const hasGcc = spawnSync('gcc', ['--version'], { encoding: 'utf8' }).status === 0;

/*CI sets VGT_REQUIRE_GCC=1: there a missing compiler is a failure, never a quiet skip*/
if (!hasGcc && (process.env['VGT_REQUIRE_GCC'] === '1'))
{
	throw new Error('VGT_REQUIRE_GCC=1 but "gcc" isn\'t on the PATH. The virtual CAN bus must be tested in CI.');
}

if (!hasGcc)
{
	console.warn('[vcan.test] skipped: "gcc" isn\'t on the PATH, install it to test the virtual CAN bus.');
}

const RUNTIME = fileURLToPath(new URL('../../../../runtime/', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'vgt-vcan-'));
const peer = join(work, (process.platform === 'win32') ? 'VCan_Peer.exe' : 'VCan_Peer');

/*Winsock lives in its own library*/
const LIBS = (process.platform === 'win32') ? ['-lws2_32'] : [];

afterAll(() =>
{
	rmSync(work, { recursive: true, force: true });
});


/******************* Helpers *******************/

/*one peer process: its exit code and output; onLine sees each stdout line as it comes*/
function run(args: readonly string[], port: number, onLine: (line: string) => void = () => undefined): Promise<{ status: number | null; output: string }>
{
	return new Promise((resolve) =>
	{
		const child = spawn(peer, args, { env: { ...process.env, VGT_VCAN_BUS: String(port) } });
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

describe.skipIf(!hasGcc)('the virtual CAN bus (runtime/VCan), two processes', () =>
{
	beforeAll(() =>
	{
		writeFileSync(join(work, 'Std_Types.h'), stdTypesHeader(VERSION));
		writeFileSync(join(work, 'Platform_Types.h'), platformTypesHeader(VERSION));

		const result = spawnSync('gcc', [...FLAGS, '-I', work, '-I', join(RUNTIME, 'VCan'), join(RUNTIME, 'VCan', 'VCan.c'), join(RUNTIME, 'VCan', 'VCan_Os.c'), join(RUNTIME, 'VCan', 'test', 'VCan_Peer.c'), '-o', peer, ...LIBS], { encoding: 'utf8' });

		expect({ status: result.status, output: `${result.stdout}${result.stderr}` }).toEqual({ status: 0, output: '' });
	});


	it('echoes every frame from one process to the other, standard and extended ids, 0 to 8 bytes, and never back to its sender', async () =>
	{
		/*a bus of our own, so parallel runs on one host don't hear each other*/
		const port = 40000 + Math.floor(Math.random() * 9000);
		let ready: () => void = () => undefined;
		const pongReady = new Promise<void>((resolve) => { ready = resolve; });
		const pong = run(['pong', '18'], port, (line) => { if (line === 'ready') { ready(); } });

		await pongReady;

		const ping = await run(['ping', '18'], port);

		expect(ping).toEqual({ status: 0, output: 'ping: 18 of 18 echoed\n' });
		expect(await pong).toEqual({ status: 0, output: 'ready\npong: echoed 18 of 18\n' });
	});


	it('refuses a VGT_VCAN_BUS that isn\'t a port number', async () =>
	{
		const result = await new Promise<{ status: number | null; output: string }>((resolve) =>
		{
			const child = spawn(peer, ['ping', '1'], { env: { ...process.env, VGT_VCAN_BUS: 'not-a-port' } });
			let output = '';

			child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
			child.on('close', (status) => { resolve({ status, output: output.replace(/\r\n/g, '\n') }); });
		});

		expect(result).toEqual({ status: 1, output: 'can\'t join the virtual CAN bus\n' });
	});
}, 30_000);
