/***************************************************************************************************
 * @file:           cli.test.ts
 * @brief:          Tests for the vgt command-line argument handling
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:15 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { run } from '../src/cli.js';


/******************* Helpers *******************/

/*a fake file system: only the files listed exist, anything else fails like a missing file would*/
function filesFrom(names: readonly string[]): (path: string) => string
{
	const texts = new Map(names.map((name) => [name, readFileSync(new URL(`../../core/test/fixtures/${name}`, import.meta.url), 'utf8')]));

	return (path) =>
	{
		const text = texts.get(path);

		if (text === undefined)
		{
			throw new Error(`ENOENT: no such file or directory, open '${path}'`);
		}

		return text;
	};
}


const NO_FILES = filesFrom([]);


/******************* Tests *******************/

describe('vgt', () =>
{
	it('prints the version and the target AUTOSAR release', () =>
	{
		expect(run(['--version'], NO_FILES)).toEqual({ exitCode: 0, output: 'VanGoghTools 0.0.1 (AUTOSAR Classic R22-11)' });
	});


	it('rejects unknown arguments with usage and exit code 1', () =>
	{
		const result = run(['--bogus'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('Usage: vgt');
	});


	it('shows usage when called with no arguments', () =>
	{
		expect(run([], NO_FILES).exitCode).toBe(1);
	});
});


describe('vgt check', () =>
{
	it('passes a clean model and says so', () =>
	{
		const result = run(['check', 'swc-sender-receiver.arxml'], filesFrom(['swc-sender-receiver.arxml']));

		expect(result).toEqual({ exitCode: 0, output: 'OK: 1 file checked, no problems found.' });
	});


	it('checks split files together, so cross-file references resolve', () =>
	{
		const result = run(['check', 'split-a.arxml', 'split-b.arxml'], filesFrom(['split-a.arxml', 'split-b.arxml']));

		expect(result.exitCode).toBe(0);
	});


	it('lists every problem as file:line:col and fails on errors', () =>
	{
		const result = run(['check', 'broken-refs.arxml'], filesFrom(['broken-refs.arxml']));
		const lines = result.output.split('\n');

		expect(result.exitCode).toBe(1);
		expect(lines.filter((line) => /^broken-refs\.arxml:\d+:\d+: (error|warning): /.test(line))).toHaveLength(5);
		expect(lines.at(-1)).toBe('3 errors, 2 warnings in 1 file.');
	});


	it('reports a file it can\'t read instead of crashing', () =>
	{
		const result = run(['check', 'missing.arxml'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('missing.arxml: error: can\'t read the file');
	});


	it('needs at least one file', () =>
	{
		const result = run(['check'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('Usage: vgt');
	});
});
