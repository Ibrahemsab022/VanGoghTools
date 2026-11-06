/***************************************************************************************************
 * @file:           cli.ts
 * @brief:          Argument handling for the vgt command, kept free of process I/O so it's testable
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     02:31 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { TARGET_AUTOSAR_RELEASE, VERSION } from '@vangoghtools/core';


/******************* Types *******************/

export interface CliResult
{
	exitCode: number;
	output: string;
}


/******************* Constants *******************/

const USAGE = 'Usage: vgt --version';


/******************* Functions *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to run vgt with the given command-line arguments
 * 	Parameters:                 - args: the arguments after the program name (process.argv.slice(2))
 * 	Returns:                    - CliResult: the exit code and the text to print
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, the caller does the printing
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
export function run(args: readonly string[]): CliResult
{
	/*only --version for now, everything else gets the usage line*/
	if ((args.length === 1) && (args[0] === '--version'))
	{
		return { exitCode: 0, output: `VanGoghTools ${VERSION} (AUTOSAR Classic ${TARGET_AUTOSAR_RELEASE})` };
	}

	return { exitCode: 1, output: USAGE };
}
