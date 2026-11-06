/***************************************************************************************************
 * @file:           index.test.ts
 * @brief:          Tests for the core package's public constants
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     02:26 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { TARGET_AUTOSAR_RELEASE, VERSION } from '../src/index.js';


/******************* Tests *******************/

describe('core constants', () =>
{
	it('keeps VERSION in sync with package.json', () =>
	{
		/*if someone bumps package.json and forgets the constant, this catches it*/
		const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

		expect(VERSION).toBe(pkg.version);
	});


	it('targets AUTOSAR Classic R22-11 only', () =>
	{
		expect(TARGET_AUTOSAR_RELEASE).toBe('R22-11');
	});
});
