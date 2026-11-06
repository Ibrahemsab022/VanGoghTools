/***************************************************************************************************
 * @file:           cli.test.ts
 * @brief:          Tests for the vgt command-line argument handling
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:03 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { run } from '../src/cli.js';
import type { CliIo } from '../src/cli.js';


/******************* Helpers *******************/

/*a fake environment: only the listed fixtures exist, and fetching the schema fails unless a fake is given*/
function filesFrom(names: readonly string[], fetchSchema?: CliIo['fetchSchema']): CliIo
{
	const texts = new Map(names.map((name) => [name, readFileSync(new URL(`../../core/test/fixtures/${name}`, import.meta.url), 'utf8')]));

	return {
		readFile: (path) =>
		{
			const text = texts.get(path);

			if (text === undefined)
			{
				throw new Error(`ENOENT: no such file or directory, open '${path}'`);
			}

			return text;
		},
		schemaDir: '/cache/schema/R22-11',
		fetchSchema: fetchSchema ?? (() => Promise.reject(new Error('no network in tests'))),
	};
}


const NO_FILES = filesFrom([]);


/******************* Tests *******************/

describe('vgt', () =>
{
	it('prints the version and the target AUTOSAR release', async () =>
	{
		expect(await run(['--version'], NO_FILES)).toEqual({ exitCode: 0, output: 'VanGoghTools 0.0.1 (AUTOSAR Classic R22-11)' });
	});


	it('rejects unknown arguments with usage and exit code 1', async () =>
	{
		const result = await run(['--bogus'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('Usage: vgt');
	});


	it('shows usage when called with no arguments', async () =>
	{
		expect((await run([], NO_FILES)).exitCode).toBe(1);
	});
});


describe('vgt check', () =>
{
	it('passes a clean model and says so', async () =>
	{
		const result = await run(['check', 'swc-sender-receiver.arxml'], filesFrom(['swc-sender-receiver.arxml']));

		expect(result).toEqual({ exitCode: 0, output: 'OK: 1 file checked, no problems found.' });
	});


	it('checks split files together, so cross-file references resolve', async () =>
	{
		const result = await run(['check', 'split-a.arxml', 'split-b.arxml'], filesFrom(['split-a.arxml', 'split-b.arxml']));

		expect(result.exitCode).toBe(0);
	});


	it('lists every problem as file:line:col and fails on errors', async () =>
	{
		const result = await run(['check', 'broken-refs.arxml'], filesFrom(['broken-refs.arxml']));
		const lines = result.output.split('\n');

		expect(result.exitCode).toBe(1);
		expect(lines.filter((line) => /^broken-refs\.arxml:\d+:\d+: (error|warning): /.test(line))).toHaveLength(5);
		expect(lines.at(-1)).toBe('3 errors, 2 warnings in 1 file.');
	});


	it('reports a file it can\'t read instead of crashing', async () =>
	{
		const result = await run(['check', 'missing.arxml'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('missing.arxml: error: can\'t read the file');
	});


	it('needs at least one file', async () =>
	{
		const result = await run(['check'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('Usage: vgt');
	});
});


describe('vgt schema fetch', () =>
{
	it('reports where the schema went and whose terms apply', async () =>
	{
		const io = filesFrom([], (options) => Promise.resolve({ dir: options.dir, xsdPath: `${options.dir}/AUTOSAR_00051.xsd`, alreadyCached: false }));
		const result = await run(['schema', 'fetch'], io);

		expect(result.exitCode).toBe(0);
		expect(result.output).toContain('/cache/schema/R22-11/AUTOSAR_00051.xsd');
		expect(result.output).toContain('_disclaimer.txt');
	});


	it('says when nothing had to be downloaded', async () =>
	{
		const io = filesFrom([], (options) => Promise.resolve({ dir: options.dir, xsdPath: `${options.dir}/AUTOSAR_00051.xsd`, alreadyCached: true }));

		expect((await run(['schema', 'fetch'], io)).output).toContain('already cached');
	});


	it('passes --from on to the fetcher', async () =>
	{
		let seen: string | undefined;
		const io = filesFrom([], (options) =>
		{
			seen = options.fromZip;
			return Promise.resolve({ dir: options.dir, xsdPath: 'x', alreadyCached: false });
		});

		const result = await run(['schema', 'fetch', '--from', 'manual.zip'], io);

		expect(seen).toBe('manual.zip');
		expect(result.output).toContain('imported from manual.zip');
	});


	it('turns a failed fetch into exit code 1 with the reason', async () =>
	{
		const result = await run(['schema', 'fetch'], filesFrom([]));

		expect(result).toEqual({ exitCode: 1, output: 'error: no network in tests' });
	});


	it('rejects unknown schema arguments with the usage text', async () =>
	{
		expect((await run(['schema', 'fetch', '--bogus'], filesFrom([]))).output).toContain('Usage: vgt');
		expect((await run(['schema', 'fetch', '--from'], filesFrom([]))).exitCode).toBe(1);
	});
});
