/***************************************************************************************************
 * @file:           tree.ts
 * @brief:          The model as a tree of short-name paths: packages, elements and what's inside them
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:23 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import type { ArModel } from './types.js';


/******************* Types *******************/

/** One identifiable element: its short name, absolute path, XML tag (e.g. AR-PACKAGE) and what it contains */
export interface ModelTreeNode
{
	name: string;
	path: string;
	kind: string;
	children: ModelTreeNode[];
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to turn the model's path index into a tree
 * 	Parameters:                 - model: the loaded model
 * 	Returns:                    - ModelTreeNode[]: the top-level packages, each with its children
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Same model gives the same tree: the order is the order the files were loaded in,
 * 								top to bottom inside each file
 * 	Synch/Asynch:               Synch.
 */
export function readModelTree(model: ArModel): ModelTreeNode[]
{
	const roots: ModelTreeNode[] = [];
	const byPath = new Map<string, ModelTreeNode>();

	/*byPath holds a parent before its children, the loader walks every file top-down*/
	for (const [path, entries] of model.byPath)
	{
		const first = entries[0];

		if (first === undefined)
		{
			continue;
		}

		/*a package split over files is one node, its tag comes from where it shows up first [TPS_GST_00417]*/
		const cut = path.lastIndexOf('/');
		const node: ModelTreeNode = { name: path.slice(cut + 1), path, kind: first.element.name, children: [] };
		byPath.set(path, node);

		/*[TPS_GST_00169] the parent's path is the same path without its last short name*/
		const parent = byPath.get(path.slice(0, cut));

		if (parent === undefined)
		{
			roots.push(node);
		}

		else
		{
			parent.children.push(node);
		}
	}

	return roots;
}
