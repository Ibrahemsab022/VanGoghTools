/***************************************************************************************************
 * @file:           cli.ts
 * @brief:          Argument handling for the vgt command, kept free of process I/O so it's testable
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:15 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { checkReferences, loadModel, TARGET_AUTOSAR_RELEASE, VERSION } from '@vangoghtools/core';
import type { ModelIssue } from '@vangoghtools/core';


/******************* Types *******************/

export interface CliResult
{
	exitCode: number;
	output: string;
}


/******************* Constants *******************/

const USAGE = 'Usage: vgt --version\n       vgt check <file.arxml>...';


/******************* Functions *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to run vgt with the given command-line arguments
 * 	Parameters:                 - args: the arguments after the program name (process.argv.slice(2))
 * 								- readFile: reads a file as UTF-8 text, throws if it can't (passed in so tests need no disk)
 * 	Returns:                    - CliResult: the exit code and the text to print
 * 	Preconditions:              - None
 * 	Side effects:               Only what readFile does, the caller does the printing
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
export function run(args: readonly string[], readFile: (path: string) => string): CliResult
{
	if ((args.length === 1) && (args[0] === '--version'))
	{
		return { exitCode: 0, output: `VanGoghTools ${VERSION} (AUTOSAR Classic ${TARGET_AUTOSAR_RELEASE})` };
	}

	if ((args[0] === 'check') && (args.length > 1))
	{
		return check(args.slice(1), readFile);
	}

	return { exitCode: 1, output: USAGE };
}


/**************************************************************************************************************
 * 	Description:                This Function is used to load ARXML files together and report every problem
 * 	Parameters:                 - paths: the files to check, loaded as one model so cross-file references resolve
 * 								- readFile: reads a file as UTF-8 text
 * 	Returns:                    - CliResult: one "file:line:col: severity: message" line per issue plus a summary,
 * 								  exit code 1 if there's at least one error (warnings alone pass)
 * 	Preconditions:              - paths is not empty
 * 	Side effects:               Only what readFile does
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
function check(paths: readonly string[], readFile: (path: string) => string): CliResult
{
	const inputs: { name: string; text: string }[] = [];
	const lines: string[] = [];
	let errors = 0;

	/*a file we can't read is an error too, but the others still get checked*/
	for (const path of paths)
	{
		try
		{
			inputs.push({ name: path, text: readFile(path) });
		}

		catch (error)
		{
			lines.push(`${path}: error: can't read the file (${error instanceof Error ? error.message : String(error)})`);
			errors++;
		}
	}

	const { model, issues } = loadModel(inputs);
	const allIssues: ModelIssue[] = [...issues, ...checkReferences(model)];

	for (const issue of allIssues)
	{
		lines.push(`${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);
	}

	errors += allIssues.filter((issue) => issue.severity === 'error').length;
	const warnings = allIssues.filter((issue) => issue.severity === 'warning').length;
	const files = `${paths.length} file${(paths.length === 1) ? '' : 's'}`;

	if (lines.length === 0)
	{
		return { exitCode: 0, output: `OK: ${files} checked, no problems found.` };
	}

	lines.push(`${errors} error${(errors === 1) ? '' : 's'}, ${warnings} warning${(warnings === 1) ? '' : 's'} in ${files}.`);

	return { exitCode: (errors > 0) ? 1 : 0, output: lines.join('\n') };
}
