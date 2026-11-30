/***************************************************************************************************
 * @file:           build.test.ts
 * @brief:          Tests for the build generator: one ECU's build folder with its Makefile
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     09:02 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { generateBuild, makeBuild } from '../../src/generate/build.js';
import type { ProgramResult } from '../../src/generate/build.js';
import { generateConfig } from '../../src/generate/config.js';
import { generateContract } from '../../src/generate/contract.js';
import { generateRte } from '../../src/generate/rte.js';
import { VERSION } from '../../src/index.js';


/******************* Helpers *******************/

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const RUNTIME_URL = new URL('../../../../runtime/', import.meta.url);
const EXAMPLE = readdirSync(EXAMPLE_URL).filter((name) => name.endsWith('.arxml')).sort().map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));

/*what commands.txt passes: --src src --out build/<Ecu>*/
const SRC = '../../src';

/*the files of one subfolder of the build folder, without the folder*/
function under(files: readonly { name: string; text: string }[], folder: string): { name: string; text: string }[]
{
	return files.filter((file) => file.name.startsWith(`${folder}/`)).map((file) => ({ name: file.name.slice(folder.length + 1), text: file.text }));
}


/******************* Tests *******************/

describe('generateBuild: the vehicle-speed example', () =>
{
	it.each(['SensorEcu', 'DashboardEcu'])('%s: the Makefile is exactly the committed build/%s/Makefile (golden file)', (ecu) =>
	{
		const result = generateBuild(EXAMPLE, `/${ecu}_Bsw`, SRC, VERSION);

		expect(result.issues).toEqual([]);
		expect([result.ecu, result.applications]).toEqual([ecu, [(ecu === 'SensorEcu') ? 'SpeedSensor' : 'Dashboard']]);
		expect(result.files.find((file) => file.name === 'Makefile')?.text).toBe(readFileSync(new URL(`build/${ecu}/Makefile`, EXAMPLE_URL), 'utf8'));
	});


	it('gen/, bsw/ and rte/ hold exactly what the contract, config and RTE generators give', () =>
	{
		const files = generateBuild(EXAMPLE, '/SensorEcu_Bsw', SRC, VERSION).files;

		expect(under(files, 'gen')).toEqual(generateContract(EXAMPLE, VERSION).files);
		expect(under(files, 'bsw')).toEqual(generateConfig(EXAMPLE, '/SensorEcu_Bsw', VERSION).files);
		expect(under(files, 'rte')).toEqual(generateRte(EXAMPLE, '/SensorEcu_Bsw', VERSION).files);
	});


	it('runtime/ is a byte copy of the runtime modules the configured ones need, and never their test/ folders', () =>
	{
		const runtime = under(generateBuild(EXAMPLE, '/SensorEcu_Bsw', SRC, VERSION).files, 'runtime');

		expect([...new Set(runtime.map((file) => file.name.split('/')[0]))]).toEqual(['Can', 'CanIf', 'CanSM', 'Com', 'ComStack', 'Det', 'EcuM', 'Os', 'PduR', 'VCan']);
		expect(runtime.filter((file) => file.name.includes('/test/') || !/\.[ch]$/.test(file.name))).toEqual([]);

		for (const file of runtime)
		{
			expect(file.text, file.name).toBe(readFileSync(new URL(file.name, RUNTIME_URL), 'utf8'));
		}
	});


	it('the Makefile compiles every generated .c and the application of each SWC on the ECU, and holds no absolute path (rule 15)', () =>
	{
		const makefile = generateBuild(EXAMPLE, '/DashboardEcu_Bsw', SRC, VERSION).files.find((file) => file.name === 'Makefile')?.text ?? '';

		expect(makefile).toContain('\tbsw/EcuM_Callout_Stubs.c \\\n');
		expect(makefile).toContain('\trte/Rte.c\n');
		expect(makefile).toContain('APP_SRCS = \\\n\t$(SRC)/Dashboard.c\n');
		expect(makefile).toContain('SRC = ../../src\n');
		expect(makefile).not.toMatch(/(^|\s)(\/|[A-Za-z]:)[^\s]/m);
	});


	it('gives byte-identical files on every run (rule 11)', () =>
	{
		expect(generateBuild(EXAMPLE, '/DashboardEcu_Bsw', SRC, VERSION)).toEqual(generateBuild(EXAMPLE, '/DashboardEcu_Bsw', SRC, VERSION));
	});
});


describe('generateBuild: what it refuses', () =>
{
	it('an application folder with a blank in it, which make would split into two words', () =>
	{
		expect(() => generateBuild(EXAMPLE, '/SensorEcu_Bsw', '../../my src', VERSION)).toThrow('make splits paths at blanks');
	});


	it('a package that isn\'t there, like the other generators', () =>
	{
		expect(() => generateBuild(EXAMPLE, '/NoSuchEcu_Bsw', SRC, VERSION)).toThrow('isn\'t a package of this folder');
	});


	it('nothing at all when a generator has issues: the RTE\'s reason (no ComHandleId) comes through with its spec ID [SWS_Rte_03007]', () =>
	{
		const noHandle = /<ECUC-NUMERICAL-PARAM-VALUE>\s*<DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">\/VanGoghTools\/EcucDefs\/Com\/ComConfig\/ComSignal\/ComHandleId<\/DEFINITION-REF>\s*<VALUE>0<\/VALUE>\s*<\/ECUC-NUMERICAL-PARAM-VALUE>/;
		const broken = EXAMPLE.map((file) => ((file.name === 'SensorEcu_Bsw.arxml') ? { name: file.name, text: file.text.replace(noHandle, '') } : file));
		const result = generateBuild(broken, '/SensorEcu_Bsw', SRC, VERSION);

		expect(broken).not.toEqual(EXAMPLE);
		expect(result.files).toEqual([]);
		expect(result.issues.map((issue) => issue.message).join('\n')).toContain('[SWS_Rte_06023, SWS_Rte_03007]');
	});
});


describe('makeBuild', () =>
{
	/*a runner that answers per program (missing when it isn't listed) and remembers the calls*/
	const runner = (answers: Record<string, ProgramResult>): { calls: string[][]; run: (command: string, args: readonly string[]) => Promise<ProgramResult> } =>
	{
		const calls: string[][] = [];

		return {
			calls,
			run: (command, args) =>
			{
				calls.push([command, ...args]);
				return Promise.resolve(answers[command] ?? { status: null, output: '', missing: true });
			},
		};
	};

	it('runs make in the build folder and names the executable after its output', async () =>
	{
		const { calls, run } = runner({ make: { status: 0, output: 'gcc -std=c99 ...\n', missing: false } });

		expect(await makeBuild('build/SensorEcu', 'SensorEcu', run)).toEqual({ ok: true, lines: ['gcc -std=c99 ...', `Built ${join('build/SensorEcu', 'SensorEcu')}.`] });
		expect(calls).toEqual([['make', '-C', 'build/SensorEcu']]);
	});


	it('falls back to mingw32-make, and explains how to get make when neither is there', async () =>
	{
		const mingw = runner({ 'mingw32-make': { status: 0, output: '', missing: false } });

		expect((await makeBuild('out', 'Ecu', mingw.run)).ok).toBe(true);
		expect(mingw.calls.map((call) => call[0])).toEqual(['make', 'mingw32-make']);

		const none = await makeBuild('out', 'Ecu', runner({}).run);

		expect(none.ok).toBe(false);
		expect(none.lines[0]).toContain('there\'s no "make" (or "mingw32-make") on the PATH');
	});


	it('passes make\'s output on when the build fails', async () =>
	{
		const { run } = runner({ make: { status: 2, output: 'Com.c:1: error: boom\n', missing: false } });

		expect(await makeBuild('out', 'Ecu', run)).toEqual({ ok: false, lines: ['Com.c:1: error: boom', 'error: make failed in out, see its output above.'] });
	});
});
