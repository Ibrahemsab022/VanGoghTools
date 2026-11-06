/***************************************************************************************************
 * @file:           helpers.ts
 * @brief:          Shared helpers for the model tests: read a fixture, find where a snippet sits
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:09 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { expect } from 'vitest';

import { lineColumnOf } from '../../src/xml/parse.js';


/******************* Helpers *******************/

/** Reads a fixture from test/fixtures as a { name, text } input for loadModel */
export function fixture(name: string): { name: string; text: string }
{
	return { name, text: readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8') };
}


/** Line/column of the nth occurrence of a snippet, so tests don't hardcode line numbers */
export function where(text: string, snippet: string, nth = 0): { line: number; column: number }
{
	let at = text.indexOf(snippet);

	for (let i = 0; i < nth; i++)
	{
		at = text.indexOf(snippet, at + 1);
	}

	expect(at).toBeGreaterThanOrEqual(0);

	return lineColumnOf(text, at);
}
