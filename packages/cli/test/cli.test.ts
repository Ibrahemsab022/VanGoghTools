/***************************************************************************************************
 * @file:           cli.test.ts
 * @brief:          Tests for the vgt command-line argument handling
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     02:31 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { run } from '../src/cli.js';


/******************* Tests *******************/

describe('vgt', () =>
{
	it('prints the version and the target AUTOSAR release', () =>
	{
		expect(run(['--version'])).toEqual({ exitCode: 0, output: 'VanGoghTools 0.0.1 (AUTOSAR Classic R22-11)' });
	});


	it('rejects unknown arguments with usage and exit code 1', () =>
	{
		const result = run(['--bogus']);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('Usage: vgt');
	});


	it('shows usage when called with no arguments', () =>
	{
		expect(run([]).exitCode).toBe(1);
	});
});
