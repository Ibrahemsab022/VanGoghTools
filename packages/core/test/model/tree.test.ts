/***************************************************************************************************
 * @file:           tree.test.ts
 * @brief:          Tests for the model tree: nesting by short-name path, split packages, load order
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:24 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { readModelTree } from '../../src/model/tree.js';
import type { ModelTreeNode } from '../../src/model/tree.js';
import { fixture } from './helpers.js';


/******************* Helpers *******************/

/*the tree as "name [KIND]" lines, indented, so a test reads like vgt tree's output*/
function lines(nodes: readonly ModelTreeNode[], depth = 0): string[]
{
	return nodes.flatMap((node) => [`${'  '.repeat(depth)}${node.name} [${node.kind}]`, ...lines(node.children, depth + 1)]);
}


/******************* Tree *******************/

describe('readModelTree', () =>
{
	it('nests every element under the one its path comes from (TPS_GST_00169)', () =>
	{
		const tree = readModelTree(loadModel([fixture('swc-sender-receiver.arxml')]).model);
		const port = tree.find((node) => node.name === 'Swcs')?.children.find((node) => node.name === 'SpeedSensor')?.children.find((node) => node.name === 'SpeedOut');

		expect(port).toEqual({ name: 'SpeedOut', path: '/Swcs/SpeedSensor/SpeedOut', kind: 'P-PORT-PROTOTYPE', children: [] });
	});


	it('shows a package split over two files once, with the children of both, in load order (TPS_GST_00417)', () =>
	{
		const tree = readModelTree(loadModel([fixture('split-a.arxml'), fixture('split-b.arxml')]).model);

		expect(lines(tree)).toEqual([
			'DataTypes [AR-PACKAGE]',
			'  uint8 [IMPLEMENTATION-DATA-TYPE]',
			'Interfaces [AR-PACKAGE]',
			'  Gear_If [SENDER-RECEIVER-INTERFACE]',
			'    Gear [VARIABLE-DATA-PROTOTYPE]',
			'  Rpm_If [SENDER-RECEIVER-INTERFACE]',
			'    Rpm [VARIABLE-DATA-PROTOTYPE]',
			'Swcs [AR-PACKAGE]',
			'  Dashboard [APPLICATION-SW-COMPONENT-TYPE]',
			'    GearIn [R-PORT-PROTOTYPE]',
			'    RpmInOut [PR-PORT-PROTOTYPE]',
		]);
	});


	it('gives the interior-light example its top-level packages, the same tree on every run', () =>
	{
		const folder = new URL('../../../../examples/interior-light/', import.meta.url);
		const inputs = readdirSync(folder).filter((name) => name.endsWith('.arxml')).sort().map((name) => ({ name, text: readFileSync(new URL(name, folder), 'utf8') }));
		const tree = readModelTree(loadModel(inputs).model);

		expect(tree.map((node) => node.name)).toEqual(['BodyEcu_Bsw', 'Compositions', 'DataTypes', 'DoorEcu_Bsw', 'Swcs', 'Interfaces', 'System', 'Ecus', 'Network', 'Signals', 'Pdus', 'Frames']);
		expect(readModelTree(loadModel(inputs).model)).toEqual(tree);
	});


	it('is empty for an empty model', () =>
	{
		expect(readModelTree(loadModel([]).model)).toEqual([]);
	});
});
