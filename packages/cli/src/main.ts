#!/usr/bin/env node
/***************************************************************************************************
 * @file:           main.ts
 * @brief:          Entry point of the vgt command, wires run() to the real process
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:35 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

import { fetchSchema, findSchema, loadSubtypes, schemaCacheDir, validateAgainstSchema } from '@vangoghtools/core';

import { run } from './cli.js';


/******************* Main *******************/

const result = await run(process.argv.slice(2), {
	readFile: (path) => readFileSync(path, 'utf8'),
	schemaDir: schemaCacheDir(process.env, process.platform, homedir()),
	fetchSchema,
	findSchema: (dir) => findSchema(dir),
	validateSchema: validateAgainstSchema,
	loadSubtypes,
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
