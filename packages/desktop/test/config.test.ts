/***************************************************************************************************
 * @file:           config.test.ts
 * @brief:          Tests for the Configuration tab's main-process side: the config data, the dry run and generate
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     09:13 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { author, findSchema, generateBuild, loadSchemaIndex, loadSubtypes, schemaCacheDir, VERSION } from '@vangoghtools/core';
import type { AuthorAction, ProgramResult } from '@vangoghtools/core';

import { exportBus, generateContractHeaders, generateProject } from '../src/config.js';
import { editProject } from '../src/design.js';
import { loadProject } from '../src/project.js';


/******************* Setup *******************/

const EXAMPLE = fileURLToPath(new URL('../../../examples/interior-light/', import.meta.url));

/*editing needs the cached schema, like design.test: skipped without it, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
const dir = schemaCacheDir(process.env, process.platform, homedir());
const xsdPath = findSchema(dir);

if ((xsdPath === undefined) && (process.env['VGT_REQUIRE_SCHEMA'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${dir}. The CI "schema fetch" step must run before the tests.`);
}

/*every temporary folder a test made, removed after it*/
const made: string[] = [];

afterEach(() =>
{
	for (const folder of made.splice(0))
	{
		rmSync(folder, { recursive: true, force: true });
	}
});


/******************* Helpers *******************/

/*a copy of the example's .arxml files (and src/ when asked), so nothing touches the committed ones*/
function exampleCopy(withSrc: boolean): string
{
	const folder = mkdtempSync(join(tmpdir(), 'vgt-config-'));
	made.push(folder);

	for (const name of readdirSync(EXAMPLE).filter((file) => file.endsWith('.arxml')))
	{
		cpSync(join(EXAMPLE, name), join(folder, name));
	}

	if (withSrc)
	{
		cpSync(join(EXAMPLE, 'src'), join(folder, 'src'), { recursive: true });
	}

	return folder;
}


/*every file of a folder by name*/
function filesOf(folder: string): Map<string, string>
{
	return new Map(readdirSync(folder).map((name) => [name, readFileSync(join(folder, name), 'utf8')]));
}


/*what the CLI writes for an edit: core author() over the same files (vgt config set runs exactly this)*/
function cliText(folder: string, file: string, action: AuthorAction): string
{
	const files = readdirSync(folder).filter((name) => name.endsWith('.arxml')).sort().map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }));

	return author({ files, target: file, schema: loadSchemaIndex(xsdPath ?? ''), subtypes: loadSubtypes(xsdPath ?? '') }, action).text;
}


/******************* Tests *******************/

describe('readConfig', () =>
{
	it('gives the project its module configurations, ECUs and the module definitions to add', () =>
	{
		const project = loadProject(EXAMPLE);

		if (project.kind !== 'loaded')
		{
			throw new Error(project.message);
		}

		expect(project.config.ecus).toEqual([{ name: 'DoorEcu', path: '/Ecus/DoorEcu' }, { name: 'BodyEcu', path: '/Ecus/BodyEcu' }]);
		expect(project.config.moduleDefinitions).toEqual(['Can', 'CanIf', 'Com', 'Det', 'EcuC', 'EcuM', 'Os', 'PduR', 'Rte']);
		expect(project.config.modules.filter((module) => module.file === 'DoorEcu_Bsw.arxml').map((module) => module.path)).toContain('/DoorEcu_Bsw/Com');
	});
});


describe('editProject for configuration values', () =>
{
	const pdu = '/BodyEcu_Bsw/Com/ComConfig/DoorPdu';


	it.skipIf(xsdPath === undefined)('sets a parameter the same way vgt config set does', () =>
	{
		const folder = exampleCopy(false);
		const action = { kind: 'configSet', containerPath: pdu, name: 'ComIPduSignalProcessing', value: 'DEFERRED', append: false } as const;
		const expected = cliText(folder, 'BodyEcu_Bsw.arxml', action);

		expect(editProject(folder, 'BodyEcu_Bsw.arxml', action)).toMatchObject({ ok: true, message: `Set ECUC-TEXTUAL-PARAM-VALUE ${pdu}/ComIPduSignalProcessing in BodyEcu_Bsw.arxml` });
		expect(readFileSync(join(folder, 'BodyEcu_Bsw.arxml'), 'utf8')).toBe(expected);
	});


	it.skipIf(xsdPath === undefined)('checks without writing in a dry run, and says why a value is refused (TPS_ECUC_02027)', () =>
	{
		const folder = exampleCopy(false);
		const before = readFileSync(join(folder, 'BodyEcu_Bsw.arxml'), 'utf8');
		const set = (value: string): AuthorAction => ({ kind: 'configSet', containerPath: pdu, name: 'ComIPduHandleId', value, append: false });

		expect(editProject(folder, 'BodyEcu_Bsw.arxml', set('7'), false)).toMatchObject({ ok: true });

		const refused = editProject(folder, 'BodyEcu_Bsw.arxml', set('70000'), false);

		expect(refused.ok).toBe(false);
		expect(refused.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('ComIPduHandleId = "70000": outside the allowed range 0..65535 [TPS_ECUC_02027]')]);
		expect(readFileSync(join(folder, 'BodyEcu_Bsw.arxml'), 'utf8')).toBe(before);
	});
});


describe('generateProject', () =>
{
	it('writes what vgt generate contract/config/rte/build write, in the example layout', async () =>
	{
		const folder = exampleCopy(true);
		const result = await generateProject(folder, '/DoorEcu_Bsw');

		expect(result.ok).toBe(true);
		expect(result.lines).toHaveLength(4);
		expect(result.lines[3]).toContain('build/DoorEcu');

		/*byte-identical to the committed outputs of commands.txt steps 10-13 (rule 11)*/
		for (const sub of ['gen', 'bsw/DoorEcu', 'rte/DoorEcu'])
		{
			expect(filesOf(join(folder, sub))).toEqual(filesOf(join(EXAMPLE, sub)));
		}

		expect(readFileSync(join(folder, 'build/DoorEcu/Makefile'), 'utf8')).toBe(readFileSync(join(EXAMPLE, 'build/DoorEcu/Makefile'), 'utf8'));

		const inputs = readdirSync(EXAMPLE).filter((name) => name.endsWith('.arxml')).sort().map((name) => ({ name, text: readFileSync(join(EXAMPLE, name), 'utf8') }));

		for (const file of generateBuild(inputs, '/DoorEcu_Bsw', '../../src', VERSION).files)
		{
			expect(readFileSync(join(folder, 'build/DoorEcu', file.name), 'utf8')).toBe(file.text);
		}
	});


	it('skips the build folder when a SWC has no source file yet, and says which one', async () =>
	{
		const folder = exampleCopy(false);
		const result = await generateProject(folder, '/DoorEcu_Bsw');

		expect(result.ok).toBe(false);
		expect(result.lines[3]).toContain('src/DoorSensor.c');
		expect(existsSync(join(folder, 'gen', 'Rte_DoorSensor.h'))).toBe(true);
		expect(existsSync(join(folder, 'build'))).toBe(false);
	});


	it('writes nothing for a package that isn\'t an ECU\'s configuration', async () =>
	{
		const folder = exampleCopy(true);
		const result = await generateProject(folder, '/NoSuch_Bsw');

		expect(result.ok).toBe(false);
		expect(existsSync(join(folder, 'gen'))).toBe(false);
	});


	it('runs make in the build folder afterwards when asked, like vgt build, and shows its output', async () =>
	{
		const folder = exampleCopy(true);
		const calls: string[][] = [];
		const run = (command: string, args: readonly string[]): Promise<ProgramResult> =>
		{
			calls.push([command, ...args]);
			return Promise.resolve({ status: 0, output: 'gcc ...\n', missing: false });
		};
		const result = await generateProject(folder, '/DoorEcu_Bsw', run);

		expect(calls).toEqual([['make', '-C', join(folder, 'build/DoorEcu')]]);
		expect(result).toMatchObject({ ok: true, issues: [] });
		expect(result.lines.slice(4)).toEqual(['gcc ...', `Built ${join(folder, 'build/DoorEcu', 'DoorEcu')}.`]);
	});


	it('doesn\'t run make when the build folder was skipped', async () =>
	{
		const folder = exampleCopy(false);
		const result = await generateProject(folder, '/DoorEcu_Bsw', () => { throw new Error('make must not run'); });

		expect(result.ok).toBe(false);
	});
});


describe('generateContractHeaders', () =>
{
	it('writes what vgt generate contract writes, with no ECU configured yet', () =>
	{
		const folder = exampleCopy(false);

		for (const name of readdirSync(folder).filter((file) => file.endsWith('_Bsw.arxml') || (file === 'Network.arxml')))
		{
			rmSync(join(folder, name));
		}

		expect(generateContractHeaders(folder)).toMatchObject({ ok: true, issues: [] });
		expect(filesOf(join(folder, 'gen'))).toEqual(filesOf(join(EXAMPLE, 'gen')));
	});
});


describe('exportBus', () =>
{
	it('writes sim/bus.json exactly like vgt export bus', () =>
	{
		const folder = exampleCopy(false);

		expect(exportBus(folder)).toMatchObject({ ok: true, issues: [] });
		expect(readFileSync(join(folder, 'sim', 'bus.json'), 'utf8')).toBe(readFileSync(join(EXAMPLE, 'sim', 'bus.json'), 'utf8'));
	});


	it('writes nothing when the model has an issue, and lists it', () =>
	{
		const folder = exampleCopy(false);

		rmSync(join(folder, 'Network.arxml'));

		expect(exportBus(folder).ok).toBe(false);
		expect(existsSync(join(folder, 'sim'))).toBe(false);
	});
});
