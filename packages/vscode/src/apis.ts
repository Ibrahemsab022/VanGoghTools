/***************************************************************************************************
 * @file:           apis.ts
 * @brief:          Which SWC an open C file belongs to, and the Rte APIs it may call (no VS Code imports)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     12:59 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { readRteApis } from '@vangoghtools/core';
import type { RteApisResult } from '@vangoghtools/core';


/******************* Types *******************/

/** A SWC's code file: the project folder it's in and the SWC type it implements */
export interface SwcFile
{
	folder: string;
	swc: string;
}


/******************* Globals *******************/

/*the last answer per folder and SWC, kept while no .arxml of the folder changed (names + modification times)*/
const cache = new Map<string, { key: string; result: RteApisResult }>();


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to tell which SWC a C file implements, from the project layout:
 * 								<folder>/src/<Swc>.c, the same layout "vgt generate build --src src" builds
 * 	Parameters:                 - file: the file's path
 * 	Returns:                    - SwcFile | null: the project folder and SWC name, null for any other file
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function swcOfFile(file: string): SwcFile | null
{
	const match = /^(\w+)\.c$/.exec(basename(file));

	if ((match === null) || (basename(dirname(file)) !== 'src'))
	{
		return null;
	}

	return { folder: dirname(dirname(file)), swc: match[1] ?? '' };
}


/**
 * 	Description:                This Function is used to list the Rte APIs one SWC may call, read from every .arxml of its
 * 								project folder (the same list as "vgt rte apis <folder> --swc <Swc>")
 * 	Parameters:                 - folder: the project folder
 * 								- swc: the SWC type's short name
 * 	Returns:                    - RteApisResult: the APIs, or the model errors that stop them
 * 	Preconditions:              - None
 * 	Side effects:               Reads the folder; remembers the answer until an .arxml file changes
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     When the SWC isn't in the model or has no code (readRteApis says why)
 */
export function apisFor(folder: string, swc: string): RteApisResult
{
	const files = readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.arxml')).sort();
	const key = files.map((name) => `${name}@${statSync(join(folder, name)).mtimeMs}`).join('|');
	const id = join(folder, swc);
	const known = cache.get(id);

	if (known?.key === key)
	{
		return known.result;
	}

	const result = readRteApis(files.map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') })), swc);
	cache.set(id, { key, result });

	return result;
}
