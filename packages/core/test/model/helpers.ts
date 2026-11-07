/***************************************************************************************************
 * @file:           helpers.ts
 * @brief:          Shared test helpers: read a fixture, find where a snippet sits, walk down to an element
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     11:17 AM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { expect } from 'vitest';

import { lineColumnOf } from '../../src/xml/parse.js';
import { findChild } from '../../src/xml/serialize.js';
import type { XmlDocument, XmlElement } from '../../src/xml/types.js';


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


/** Walks down from the root by tag names, always taking the first match */
export function at(doc: XmlDocument, ...names: string[]): XmlElement
{
	let element = doc.root;

	for (const name of names)
	{
		const child = findChild(element, name);

		if (child === undefined)
		{
			throw new Error(`test document has no <${name}> inside <${element.name}>`);
		}

		element = child;
	}

	return element;
}
