#!/usr/bin/env node
/***************************************************************************************************
 * @file:           main.ts
 * @brief:          Entry point of the vgt command, wires run() to the real process
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     06:01 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { fetchSchema, findSchema, loadSchemaIndex, loadSubtypes, schemaCacheDir, validateAgainstSchema } from '@vangoghtools/core';

import { run } from './cli.js';


/******************* Main *******************/

const result = await run(process.argv.slice(2), {
	readFile: (path) => readFileSync(path, 'utf8'),
	schemaDir: schemaCacheDir(process.env, process.platform, homedir()),
	fetchSchema,
	findSchema: (dir) => findSchema(dir),
	validateSchema: validateAgainstSchema,
	loadSubtypes,
	loadSchemaIndex,
	writeFile: (path, text) =>
	{
		/*generated headers go into a folder that may not exist yet*/
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, text, 'utf8');
	},

	/*sorted, so the model loads in the same order on every OS*/
	listArxml: (dir) => readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.arxml')).sort().map((name) => join(dir, name)),

	/*make's output is shown as it is, so the student sees the gcc call and its warnings*/
	runProgram: (command, args) =>
	{
		const result = spawnSync(command, args, { encoding: 'utf8' });
		const missing = (result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';

		return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}`, missing };
	},
});

/*errors go to stderr so scripts piping our output don't get the usage text*/
if (result.exitCode === 0)
{
	console.log(result.output);
}

else
{
	console.error(result.output);
}

process.exitCode = result.exitCode;
