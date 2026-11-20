/***************************************************************************************************
 * @file:           runtime.test.ts
 * @brief:          Builds and runs the C unit tests of the runtime (runtime/) with gcc, against generated configuration
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     01:38 PM, Friday, November 20, 2026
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

/*the runtime is MISRA-oriented C99, so it has to build without a single warning*/
const FLAGS = ['-std=c99', '-pedantic', '-Wall', '-Wextra', '-Werror'];

const hasGcc = spawnSync('gcc', ['--version'], { encoding: 'utf8' }).status === 0;

/*CI sets VGT_REQUIRE_GCC=1: there a missing compiler is a failure, never a quiet skip*/
if (!hasGcc && (process.env['VGT_REQUIRE_GCC'] === '1'))
{
	throw new Error('VGT_REQUIRE_GCC=1 but "gcc" isn\'t on the PATH. The runtime\'s C tests must run in CI.');
}

if (!hasGcc)
{
	console.warn('[runtime.test] skipped: "gcc" isn\'t on the PATH, install it to build and run the runtime\'s C tests.');
}

const RUNTIME = fileURLToPath(new URL('../../../../runtime/', import.meta.url));
const FIXTURE = new URL('../fixtures/det-hooks.arxml', import.meta.url);
const work = mkdtempSync(join(tmpdir(), 'vgt-runtime-'));

/*how long a stop test may run before it counts as stopped; a Det that returns ends far sooner*/
const STOP_MS = 1500;

afterAll(() =>
{
	rmSync(work, { recursive: true, force: true });
});


/******************* Helpers *******************/

/*a program's stdout with Windows line ends (\r\n from the C runtime's text mode) read as \n*/
function stdoutOf(run: { stdout: string }): string
{
	return run.stdout.replace(/\r\n/g, '\n');
}


/*builds one test program from runtime sources (paths below runtime/) into work/<name>, gcc's output if it fails*/
function build(name: string, sources: readonly string[]): { status: number | null; output: string; path: string }
{
	const path = join(work, (process.platform === 'win32') ? `${name}.exe` : name);
	const includes = [work, 'Det', 'ComStack', 'test'].flatMap((folder) => ['-I', (folder === work) ? work : join(RUNTIME, folder)]);
	const result = spawnSync('gcc', [...FLAGS, ...includes, ...sources.map((source) => join(RUNTIME, source)), '-o', path], { encoding: 'utf8' });

	return { status: result.status, output: `${result.stdout}${result.stderr}`, path };
}


/******************* Tests *******************/

describe.skipIf(!hasGcc)('the runtime\'s C tests (gcc), against the configuration generated from det-hooks.arxml', () =>
{
	/*the generated Std/Platform types and the fixture's Det_Cfg.h, Det_Externals.h and ComStack_Cfg.h, all in work/*/
	beforeAll(() =>
	{
		const result = generateConfig([{ name: 'det-hooks.arxml', text: readFileSync(FIXTURE, 'utf8') }], '/TestEcu_Bsw', VERSION);

		expect(result.issues).toEqual([]);
		writeFileSync(join(work, 'Std_Types.h'), stdTypesHeader(VERSION));
		writeFileSync(join(work, 'Platform_Types.h'), platformTypesHeader(VERSION));

		for (const file of result.files)
		{
			writeFileSync(join(work, file.name), file.text);
		}
	});


	it('ComStack_Types.h: the types of SWS_CommunicationStackTypes, sized by ComStack_Cfg.h', () =>
	{
		const program = build('ComStack_Test', ['ComStack/test/ComStack_Test.c']);

		expect({ status: program.status, output: program.output }).toEqual({ status: 0, output: '' });
		const run = spawnSync(program.path, { encoding: 'utf8' });

		expect({ status: run.status, stdout: stdoutOf(run) }).toEqual({ status: 0, stdout: '10 checks, 0 failed\n' });
	});


	it('Det: init, hooks in configuration order, callouts and their results, no recursion, version info [SWS_Det_00008 - 01003]', () =>
	{
		const program = build('Det_Test', ['Det/Det.c', 'Det/test/Det_Test.c']);

		expect({ status: program.status, output: program.output }).toEqual({ status: 0, output: '' });
		const run = spawnSync(program.path, { encoding: 'utf8' });

		expect({ status: run.status, stdout: stdoutOf(run) }).toEqual({ status: 0, stdout: '29 checks, 0 failed\n' });
	});


	/*each mode must still be running when it's killed; what it printed before shows which hooks ran*/
	it.each([
		['uninit', 'before Det_Init it stops without calling a hook [SWS_Det_00208]', ''],
		['hooks', 'after the error hooks it stops [SWS_Det_00026]', 'hook B\nhook A\n'],
		['nested', 'reported from inside a callout it stops without the error hooks [SWS_Det_00026]', 'runtime callout\n'],
	])('Det_ReportError never returns: %s, %s', (mode, _title, printed) =>
	{
		const program = build('Det_Stop', ['Det/Det.c', 'Det/test/Det_Stop.c']);

		expect({ status: program.status, output: program.output }).toEqual({ status: 0, output: '' });

		const run = spawnSync(program.path, [mode], { encoding: 'utf8', timeout: STOP_MS });

		expect(run.error?.message ?? '').toContain('ETIMEDOUT');
		expect(stdoutOf(run)).toBe(printed);
	});
}, 30_000);
