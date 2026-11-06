#!/usr/bin/env node
/***************************************************************************************************
 * @file:           main.ts
 * @brief:          Entry point of the vgt command, wires run() to the real process
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:15 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';

import { run } from './cli.js';


/******************* Main *******************/

const result = run(process.argv.slice(2), (path) => readFileSync(path, 'utf8'));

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
