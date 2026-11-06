/***************************************************************************************************
 * @file:           validate.ts
 * @brief:          Validates ARXML files against the cached XSD and turns schema errors into readable issues
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:34 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { validateXML } from 'xmllint-wasm';

import type { ModelIssue } from '../model/types.js';


/******************* Types *******************/

/** The schema to validate against: the main XSD plus files it imports (xml.xsd for AUTOSAR) */
export interface SchemaFiles
{
	xsdPath: string;
	preload: readonly string[];
}


/******************* Constants *******************/

/*how many names of an "Expected is one of" list we show before cutting it short*/
const MAX_LISTED = 8;

/*schema errors come from the schema itself, so that's what we cite (no made-up requirement IDs)*/
const SOURCE_NOTE = '(R22-11 schema AUTOSAR_00051.xsd)';

/*64k pages of 64 KiB = 4 GiB ceiling, memory only grows as big files need it*/
const MAX_MEMORY_PAGES = 65536;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to validate files against the XSD in one xmllint call
 * 	Parameters:                 - files: the files as { name, text }
 * 								- schema: the main XSD and the files it imports
 * 	Returns:                    - Promise of ModelIssue[]: one error per schema violation, at the element's start tag
 * 	Preconditions:              - The files are well-formed XML (parse them first, xmllint would report that again)
 * 	Side effects:               Reads the schema files
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch.
 * 	Throws:                     Error if a schema file can't be read
 */
export async function validateAgainstSchema(files: readonly { name: string; text: string }[], schema: SchemaFiles): Promise<ModelIssue[]>
{
	const xsd = { fileName: basename(schema.xsdPath), contents: readSchemaFile(schema.xsdPath) };
	const preload = schema.preload.map((path) => ({ fileName: basename(path), contents: readSchemaFile(path) }));

	if (files.length === 0)
	{
		return [];
	}

	/*neutral names for xmllint (it rejects odd file names), mapped back to ours by index*/
	const result = await validateXML({
		xml: files.map((file, index) => ({ fileName: `input-${index}.arxml`, contents: file.text })),
		schema: [xsd],
		preload,
		maxMemoryPages: MAX_MEMORY_PAGES,

		/*libxml2's streaming reader: same errors and lines, but no full in-memory document per file*/
		stream: true,
	});

	const issues: ModelIssue[] = [];

	for (const error of result.errors)
	{
		const index = /^input-(\d+)\.arxml$/.exec(error.loc?.fileName ?? '')?.[1];
		const file = (index === undefined) ? undefined : files[Number(index)];

		if ((error.loc === null) || (file === undefined))
		{
			/*xmllint adds a "<file> fails to validate" summary per bad file, the real errors are already listed*/
			if (!/ fails to validate$/.test(error.message))
			{
				issues.push({ severity: 'error', file: '(schema)', line: 1, column: 1, message: `${cleanMessage(error.message)} ${SOURCE_NOTE}` });
			}

			continue;
		}

		const line = error.loc.lineNumber;
		issues.push({ severity: 'error', file: file.name, line, column: columnOf(file.text, line, error.message), message: `${cleanMessage(error.message)} ${SOURCE_NOTE}` });
	}

	return issues;
}


/******************* Helpers *******************/

/*reads a schema file, a missing one most likely means the cache was cleaned*/
export function readSchemaFile(path: string): string
{
	try
	{
		return readFileSync(path, 'utf8');
	}

	catch (error)
	{
		const reason = (error instanceof Error) ? error.message : String(error);

		throw new Error(`can't read the schema file ${path} (${reason}). Run "vgt schema fetch" to download it again.`, { cause: error });
	}
}


/**
 * 	Description:                This Function is used to make an xmllint message readable for students
 * 	Parameters:                 - message: xmllint's message, e.g. "Schemas validity error : Element '{ns}X': ..."
 * 	Returns:                    - string: without the prefix and namespaces, long "expected" lists shortened
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function cleanMessage(message: string): string
{
	const text = message.replace(/^Schemas validity error\s*:\s*/, '').replace(/\{[^}]*\}/g, '').trim();

	return text.replace(/Expected is one of \(\s*([^)]*?)\s*\)/, (_whole, list: string) =>
	{
		const names = list.split(/\s*,\s*/);
		const shown = names.slice(0, MAX_LISTED).join(', ');

		/*no count: libxml2 itself stops listing after 10 names without saying so, the real total is unknown*/
		return (names.length > MAX_LISTED) ? `Expected is one of: ${shown}, ... and more` : `Expected is one of: ${shown}`;
	});
}


/*xmllint only gives a line, so we find the named element's start tag on that line for the column*/
function columnOf(text: string, line: number, message: string): number
{
	const name = /Element '(?:\{[^}]*\})?([^']+)'/.exec(message)?.[1];
	let start = 0;

	for (let i = 1; (i < line) && (start !== -1); i++)
	{
		start = text.indexOf('\n', start);
		start = (start === -1) ? -1 : start + 1;
	}

	if ((name === undefined) || (start === -1))
	{
		return 1;
	}

	const end = text.indexOf('\n', start);
	const lineText = text.slice(start, (end === -1) ? text.length : end);

	/*'<NAME' followed by whitespace, '>' or '/', so <SHORT-NAME doesn't match <SHORT-NAME-PATTERN*/
	const match = new RegExp(`<${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s/>]|$)`).exec(lineText);

	return (match === null) ? 1 : match.index + 1;
}
