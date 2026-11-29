/***************************************************************************************************
 * @file:           project.test.ts
 * @brief:          Tests for loadProject: an example's tree and problems, a broken model, a folder without ARXML
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     10:39 PM, Sunday, November 29, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { loadProject } from '../src/project.js';


/******************* Helpers *******************/

const EXAMPLE = fileURLToPath(new URL('../../../examples/interior-light/', import.meta.url));

/*every temporary folder a test made, removed after it*/
const made: string[] = [];

function tempFolder(): string
{
	const folder = mkdtempSync(join(tmpdir(), 'vgt-desktop-'));
	made.push(folder);
	return folder;
}

afterEach(() =>
{
	for (const folder of made.splice(0))
	{
		rmSync(folder, { recursive: true, force: true });
	}
});


/******************* loadProject *******************/

describe('loadProject', () =>
{
	it('gives the interior-light example its tree and no problems, the same as vgt tree and vgt check', () =>
	{
		const project = loadProject(EXAMPLE);

		expect(project.kind).toBe('loaded');

		if (project.kind === 'loaded')
		{
			expect(project.issues).toEqual([]);
			expect(project.tree.find((node) => node.name === 'Swcs')?.children.map((node) => node.path)).toContain('/Swcs/InteriorLight');
		}
	});


	it('lists a broken model\'s problems by file and line (TPS_GST_00169)', () =>
	{
		const folder = tempFolder();

		for (const file of readdirSync(EXAMPLE).filter((name) => name.endsWith('.arxml')))
		{
			copyFileSync(join(EXAMPLE, file), join(folder, file));
		}

		/*the lamp's SWC goes missing, so whatever points at it doesn't resolve any more*/
		const swc = join(folder, 'InteriorLight.arxml');
		writeFileSync(swc, readFileSync(swc, 'utf8').replace('<SHORT-NAME>InteriorLight</SHORT-NAME>', '<SHORT-NAME>Gone</SHORT-NAME>'));

		const project = loadProject(folder);

		expect(project.kind).toBe('loaded');

		if (project.kind === 'loaded')
		{
			expect(project.issues.length).toBeGreaterThan(0);
			expect(project.issues.every((issue) => issue.file.endsWith('.arxml') && (issue.line > 0))).toBe(true);

			/*sorted like vgt check: file, then line, then column*/
			const keys = project.issues.map((issue) => [issue.file, issue.line, issue.column] as const);
			const sorted = [...keys].sort((a, b) => a[0].localeCompare(b[0]) || (a[1] - b[1]) || (a[2] - b[2]));
			expect(keys).toEqual(sorted);
		}
	});


	it('loads a folder without .arxml files as an empty project, and explains one that doesn\'t exist', () =>
	{
		const empty = tempFolder();

		/*empty, so the Design tab can start a model there*/
		expect(loadProject(empty)).toMatchObject({ kind: 'loaded', folder: empty, tree: [], issues: [], design: { files: [], dataTypes: [], interfaces: [], components: [], compositions: [] } });
		expect(loadProject(join(empty, 'nope'))).toMatchObject({ kind: 'failed', message: expect.stringContaining('couldn\'t be read') });
	});
});
