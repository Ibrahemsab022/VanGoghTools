/***************************************************************************************************
 * @file:           project.ts
 * @brief:          Loads a project folder for the app: its model tree and its problems, through the core only
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     08:06 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { checkModel, readModelTree } from '@vangoghtools/core';
import type { ModelIssue, ModelTreeNode } from '@vangoghtools/core';

import { readConfig } from './config.js';
import type { Config } from './config.js';
import { readDesign } from './design.js';
import type { Design } from './design.js';


/******************* Types *******************/

/** What the window shows: the folder's tree and problems, or why the folder couldn't be opened */
export type Project =
	| { kind: 'loaded'; folder: string; name: string; tree: ModelTreeNode[]; issues: ModelIssue[]; design: Design; config: Config }
	| { kind: 'failed'; folder: string; name: string; message: string };


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to load every .arxml of a folder and check it, like vgt tree + vgt check
 * 	Parameters:                 - folder: the project folder (not searched recursively, the same as the CLI)
 * 	Returns:                    - Project: the tree and the problems sorted by file, line and column,
 * 								  or a message saying why nothing could be loaded
 * 	Preconditions:              - None
 * 	Side effects:               Reads the folder
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function loadProject(folder: string): Project
{
	const name = basename(folder);

	try
	{
		/*sorted, so the tree has the same order on every OS; issues name the file only, the folder is in the title*/
		/*a folder without .arxml files loads empty, the Design tab starts a model there*/
		const files = readdirSync(folder).filter((file) => file.toLowerCase().endsWith('.arxml')).sort();
		const inputs = files.map((file) => ({ name: file, text: readFileSync(join(folder, file), 'utf8') }));
		const order = new Map(files.map((file, index) => [file, index]));
		const { issues, model } = checkModel(inputs);

		issues.sort((a, b) => ((order.get(a.file) ?? -1) - (order.get(b.file) ?? -1)) || (a.line - b.line) || (a.column - b.column));

		return { kind: 'loaded', folder, name, tree: readModelTree(model), issues, design: readDesign(model), config: readConfig(model) };
	}

	catch (error)
	{
		return { kind: 'failed', folder, name, message: `${folder} couldn't be read (${(error instanceof Error) ? error.message : String(error)}).` };
	}
}
