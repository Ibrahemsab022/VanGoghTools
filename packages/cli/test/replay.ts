/***************************************************************************************************
 * @file:           replay.ts
 * @brief:          Test helpers: replay vgt commands in an in-memory folder and compare with a committed example
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     09:04 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { expect } from 'vitest';

import {
	checkBehaviors, checkEcucValues, checkReferences, findSchema, loadBundledDefinitions, loadModel, loadSchemaIndex, loadSubtypes, schemaCacheDir,
	validateAgainstSchema,
} from '@vangoghtools/core';

import { run } from '../src/cli.js';
import type { CliIo } from '../src/cli.js';


/******************* Types *******************/

/** One vgt command to replay; with fails, a mistake that must be refused with that text in its output */
export interface Step
{
	args: string[];
	fails?: string;
}


/******************* Setup *******************/

/*needs the real schema like every authoring command: skipped without it, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
export const schemaDir = schemaCacheDir(process.env, process.platform, homedir());
export const xsdPath = findSchema(schemaDir);

if ((xsdPath === undefined) && (process.env['VGT_REQUIRE_SCHEMA'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${schemaDir}. The CI "schema fetch" step must run before the tests.`);
}

if (xsdPath === undefined)
{
	console.warn(`[replay tests] skipped: no verified R22-11 schema in ${schemaDir}. Run "vgt schema fetch" to enable them.`);
}


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to read the vgt lines of a command file as argument lists, comments
 * 								and blank lines skipped
 * 	Parameters:                 - url: the file, like an example's commands.txt
 * 	Returns:                    - string[][]: one argument list per vgt line, without the "vgt"
 * 	Synch/Asynch:               Synch.
 */
export function commandsOf(url: URL): string[][]
{
	return readFileSync(url, 'utf8').split('\n')
		.map((line) => line.trim())
		.filter((line) => line.startsWith('vgt '))
		.map((line) => line.split(/\s+/).slice(1));
}


/**
 * 	Description:                This Function is used to give the CLI an in-memory folder with the real schema (loaded once),
 * 								writes land in the map and no program runs
 * 	Parameters:                 - files: path -> text, the folder's contents
 * 	Returns:                    - CliIo: what run() takes
 * 	Synch/Asynch:               Synch.
 */
export function memoryFolder(files: Map<string, string>): CliIo
{
	const schema = loadSchemaIndex(xsdPath ?? '');
	const subtypes = loadSubtypes(xsdPath ?? '');

	return {
		readFile: (path) =>
		{
			const text = files.get(path);

			if (text === undefined)
			{
				throw new Error(`ENOENT: no such file or directory, open '${path}'`);
			}

			return text;
		},
		schemaDir,
		fetchSchema: () => Promise.reject(new Error('no network in tests')),
		findSchema: () => xsdPath,
		validateSchema: validateAgainstSchema,
		loadSubtypes: () => subtypes,
		loadSchemaIndex: () => schema,
		writeFile: (path, text) => { files.set(path, text); },
		listArxml: (dir) => [...files.keys()].filter((path) => (dirname(path) === dir) && path.endsWith('.arxml')).sort(),
		runProgram: () => { throw new Error('no programs run in this test'); },
	};
}


/**
 * 	Description:                This Function is used to read a committed example file without the hand-added comment
 * 								lines before <AUTOSAR> (SPDX + description)
 * 	Parameters:                 - name: the file, by name inside exampleUrl or as a URL
 * 								- exampleUrl: the example's folder
 * 	Returns:                    - string: the file as the vgt commands write it
 * 	Synch/Asynch:               Synch.
 */
export function committedWithoutComments(name: string | URL, exampleUrl: URL): string
{
	const text = readFileSync((typeof name === 'string') ? new URL(name, exampleUrl) : name, 'utf8');
	const root = text.indexOf('<AUTOSAR');

	return text.slice(0, root).replace(/<!--[\s\S]*?-->\n/g, '') + text.slice(root);
}


/**
 * 	Description:                This Function is used to replay commands in memory and check they give exactly the committed
 * 								example, and that it passes the schema and every model check; the model files and the ECUs
 * 								are the ones committed in the example's folder and bsw/
 * 	Parameters:                 - exampleUrl: the example's folder
 * 								- steps: the commands, the example's commands.txt by default; a mistake must be refused
 * 								  with its text and change nothing
 * 	Returns:                    - void (expect() fails the test)
 * 	Synch/Asynch:               Asynch (returns a Promise).
 */
export async function replayExample(exampleUrl: URL, steps: readonly Step[] = commandsOf(new URL('commands.txt', exampleUrl)).map((args) => ({ args }))): Promise<void>
{
	const names = readdirSync(exampleUrl).filter((name) => name.endsWith('.arxml')).sort();
	const ecus = readdirSync(new URL('bsw/', exampleUrl)).sort();

	/*the application sources step 13 builds with, as the student wrote them*/
	const files = new Map(readdirSync(new URL('src/', exampleUrl)).map((name) => [join('src', name), readFileSync(new URL(`src/${name}`, exampleUrl), 'utf8')]));
	const io = memoryFolder(files);

	for (const step of steps)
	{
		const before = new Map(files);
		const result = await run(step.args, io);

		if (step.fails === undefined)
		{
			expect(result, step.args.join(' ')).toMatchObject({ exitCode: 0 });
		}

		else
		{
			expect(result.exitCode, step.args.join(' ')).toBe(1);
			expect(result.output, step.args.join(' ')).toContain(step.fails);
			expect(files, step.args.join(' ')).toEqual(before);
		}
	}

	/*the model files, the ECU views in extract/, the contract headers in gen/, each ECU's config headers in bsw/<Ecu>/ and its RTE in rte/<Ecu>/*/
	const generated = [...files.keys()].filter((path) => dirname(path) === 'gen');
	const views = [...files.keys()].filter((path) => dirname(path) === 'extract');
	const configs = [...files.keys()].filter((path) => ['bsw', 'rte'].includes(dirname(dirname(path))));

	expect([...files.keys()].filter((path) => dirname(path) === '.').sort()).toEqual(names);
	expect(generated.map((path) => basename(path)).sort()).toEqual(readdirSync(new URL('gen/', exampleUrl)).sort());
	expect(views.map((path) => basename(path)).sort()).toEqual(readdirSync(new URL('extract/', exampleUrl)).sort());
	expect(configs.map((path) => path.split(sep).join('/')).sort()).toEqual(['bsw', 'rte'].flatMap((folder) => ecus.flatMap((ecu) => readdirSync(new URL(`${folder}/${ecu}/`, exampleUrl)).map((name) => `${folder}/${ecu}/${name}`))).sort());

	for (const name of names)
	{
		expect(files.get(name), name).toBe(committedWithoutComments(name, exampleUrl));
	}

	/*of each build folder only the Makefile is committed, the rest is what steps 10-12 and the runtime give*/
	for (const ecu of ecus)
	{
		expect(files.get(join('build', ecu, 'Makefile')), ecu).toBe(readFileSync(new URL(`build/${ecu}/Makefile`, exampleUrl), 'utf8'));
	}

	/*the simulator's bus description (step 14), stored under --out as typed*/
	expect(files.get('sim/bus.json')).toBe(readFileSync(new URL('sim/bus.json', exampleUrl), 'utf8'));

	for (const path of [...generated, ...views, ...configs])
	{
		expect(files.get(path), path).toBe(readFileSync(new URL(path.split(sep).join('/'), exampleUrl), 'utf8'));
	}

	const inputs = names.map((name) => ({ name, text: files.get(name) ?? '' }));
	const { model, issues } = loadModel(inputs);

	expect(await validateAgainstSchema(inputs, { xsdPath: xsdPath ?? '', preload: [join(dirname(xsdPath ?? ''), 'xml.xsd')] })).toEqual([]);
	expect([...issues, ...checkReferences(model, loadSubtypes(xsdPath ?? '')), ...checkBehaviors(model)]).toEqual([]);

	/*the derived BSW configurations are complete: no errors and no missing values either*/
	expect(checkEcucValues(model, loadBundledDefinitions())).toEqual([]);
}
