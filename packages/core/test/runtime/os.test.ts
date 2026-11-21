/***************************************************************************************************
 * @file:           os.test.ts
 * @brief:          Builds the runtime's Os with gcc against os-loop.arxml and runs its unit test in three application modes
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     02:50 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawnSync } from 'node:child_process';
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
	throw new Error('VGT_REQUIRE_GCC=1 but "gcc" isn\'t on the PATH. Os must be tested in CI.');
}

if (!hasGcc)
{
	console.warn('[os.test] skipped: "gcc" isn\'t on the PATH, install it to test the runtime\'s Os.');
}

const RUNTIME = fileURLToPath(new URL('../../../../runtime/', import.meta.url));
const FIXTURE = new URL('../fixtures/os-loop.arxml', import.meta.url);
const work = mkdtempSync(join(tmpdir(), 'vgt-os-'));
const exe = join(work, (process.platform === 'win32') ? 'Os_Test.exe' : 'Os_Test');

afterAll(() =>
{
	rmSync(work, { recursive: true, force: true });
});


/******************* Helpers *******************/

/*one run of Os_Test: its exit code (what ShutdownOS was given) and output*/
function run(args: readonly string[]): { status: number | null; stdout: string }
{
	const result = spawnSync(exe, args, { encoding: 'utf8', timeout: 20_000 });

	return { status: result.status, stdout: result.stdout.replace(/\r\n/g, '\n') };
}


/******************* Tests *******************/

describe.skipIf(!hasGcc)('the runtime\'s Os (gcc) on os-loop.arxml', () =>
{
	/*the generated Std/Platform types and os-loop.arxml's Os_Cfg.c/Os_Cfg.h in work/, then Os_Test built once*/
	beforeAll(() =>
	{
		const result = generateConfig([{ name: 'os-loop.arxml', text: readFileSync(FIXTURE, 'utf8') }], '/OsLoop_Bsw', VERSION);

		expect(result.issues).toEqual([]);
		writeFileSync(join(work, 'Std_Types.h'), stdTypesHeader(VERSION));
		writeFileSync(join(work, 'Platform_Types.h'), platformTypesHeader(VERSION));

		for (const file of result.files)
		{
			writeFileSync(join(work, file.name), file.text);
		}

		const sources = [join(RUNTIME, 'Os', 'Os.c'), join(RUNTIME, 'Os', 'Os_Host.c'), join(work, 'Os_Cfg.c'), join(RUNTIME, 'Os', 'test', 'Os_Test.c')];
		const built = spawnSync('gcc', [...FLAGS, '-I', work, '-I', join(RUNTIME, 'Os'), '-I', join(RUNTIME, 'test'), ...sources, '-o', exe], { encoding: 'utf8' });

		expect({ status: built.status, output: `${built.stdout}${built.stderr}` }).toEqual({ status: 0, output: '' });
	});


	it('OSDEFAULTAPPMODE: priorities, FULL and NON, RES_SCHEDULER, E_OS_MISSINGEND, SOFTWARE and HARDWARE counters, alarms, hooks [SWS_Os_00001, 00052 - 00070, 00285 - 00321, 00304, 00383, 00476, 00566]', () =>
	{
		expect(run([])).toEqual({ status: 0, stdout: '154 checks, 0 failed\nShutdownHook 0\n' });
	});


	it('AppMode_Other: only that mode\'s task and alarm autostart [ECUC_Os_00080, ECUC_Os_00013]', () =>
	{
		expect(run(['other'])).toEqual({ status: 0, stdout: '13 checks, 0 failed\nShutdownHook 0\n' });
	});


	it('a mode the OS doesn\'t know: ShutdownOS(E_OS_VALUE) before anything runs, its status is the exit code', () =>
	{
		expect(run(['bad'])).toEqual({ status: 8, stdout: 'ShutdownHook 8\n' });
	});
}, 60_000);
