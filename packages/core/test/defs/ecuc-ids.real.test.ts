/***************************************************************************************************
 * @file:           ecuc-ids.real.test.ts
 * @brief:          Checks every ID comment of our ECUC definitions against the R22-11 SWS PDFs (fetched, never shipped)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           11-11-2026
 * Last Update:     10:14 PM, Wednesday, November 18, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';

import { schemaCacheDir } from '../../src/schema/fetch.js';
import { type Definition, definitionFiles, definitionsOf } from './helpers.js';


/******************* Setup *******************/

interface SpecDocument
{
	module: string;
	file: string;
	sha256: string;
	pages?: [number, number];
}

const SPECS = JSON.parse(readFileSync(new URL('../../../../scripts/specs-R22-11.json', import.meta.url), 'utf8')) as { release: string; documents: SpecDocument[] };
const DIR = join(dirname(dirname(schemaCacheDir(process.env, process.platform, homedir()))), 'specs', SPECS.release);

/*a file only counts with its pinned bytes, so the text we search is always the same*/
const ready = SPECS.documents.every((doc) => existsSync(join(DIR, doc.file)) && (createHash('sha256').update(readFileSync(join(DIR, doc.file))).digest('hex') === doc.sha256));

if (!ready && (process.env['VGT_REQUIRE_SPECS'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SPECS=1 but the R22-11 SWS PDFs aren't in ${DIR} with their pinned hashes. The CI "fetch specs" step (node scripts/fetch-specs.mjs) must run before the tests.`);
}

if (!ready)
{
	console.warn(`[ecuc-ids.real.test] skipped: the R22-11 SWS PDFs aren't in ${DIR}. Run "node scripts/fetch-specs.mjs" to enable it.`);
}

/*points from the page edge that belong to the running header or footer*/
const MARGIN = 60;

/*what each definition tag looks like in an SWS "Type" field (whitespace removed)*/
const SWS_TYPES: Readonly<Record<string, string>> = {
	'ECUC-BOOLEAN-PARAM-DEF': 'TypeEcucBooleanParamDef',
	'ECUC-INTEGER-PARAM-DEF': 'TypeEcucIntegerParamDef',
	'ECUC-FLOAT-PARAM-DEF': 'TypeEcucFloatParamDef',
	'ECUC-ENUMERATION-PARAM-DEF': 'TypeEcucEnumerationParamDef',
	'ECUC-STRING-PARAM-DEF': 'TypeEcucStringParamDef',
	'ECUC-REFERENCE-DEF': 'TypeReferenceto',
	'ECUC-SYMBOLIC-NAME-REFERENCE-DEF': 'TypeSymbolicnamereferenceto',
	'ECUC-CHOICE-REFERENCE-DEF': 'TypeChoice',
	'ECUC-FOREIGN-REFERENCE-DEF': 'TypeForeignreferenceto',
	'ECUC-FUNCTION-NAME-DEF': 'TypeEcucFunctionNameDef',
};


/******************* Helpers *******************/

/*the PDF's text (all pages or a range), hyphenated line breaks joined and every whitespace removed: layout can't matter*/
async function flatText(doc: SpecDocument): Promise<string>
{
	const task = getDocument({ data: new Uint8Array(readFileSync(join(DIR, doc.file))), verbosity: 0 });
	const pdf = await task.promise;
	const [from, to] = doc.pages ?? [1, pdf.numPages];
	let text = '';

	for (let number = from; number <= to; number++)
	{
		const page = await pdf.getPage(number);
		const height = page.getViewport({ scale: 1 }).height;
		const content = await page.getTextContent();

		/*the running header and footer ("Specification of ...", "12 of 224 Document ID ...") sit in the top and bottom
		  margins; dropping them by position keeps a table that breaks across pages in one piece*/
		text += content.items.map((item) => ((('str' in item) && (item.transform[5] > MARGIN) && (item.transform[5] < (height - MARGIN))) ? `${item.str}${item.hasEOL ? '\n' : ' '}` : '')).join('');
	}

	await task.destroy();
	return text.replace(/-\s*\n\s*/g, '').replace(/\s+/g, '');
}


/*why a definition doesn't match an SWS table, undefined when one of the tables with its ID matches*/
function swsMismatch(item: Definition, text: string): string | undefined
{
	const blocks = text.split('SWSItem[').filter((block) => block.startsWith(`${item.id ?? ''}]`));
	const label = (item.tag === 'ECUC-MODULE-DEF') ? 'ModuleName' : (item.tag === 'ECUC-PARAM-CONF-CONTAINER-DEF') ? 'ContainerName' : (item.tag === 'ECUC-CHOICE-CONTAINER-DEF') ? 'ChoiceContainerName' : 'ParameterName';
	const problems = blocks.map((block) =>
	{
		const parents = (/ParentContainer(.*?)Description/.exec(block)?.[1] ?? '').split(',');

		if (!block.includes(`${label}${item.name}`))
		{
			return `names something else than ${label.replace('Name', '')} "${item.name}"`;
		}

		/*a table split over two pages carries the continuation marks and the next page's header right after the
		  parent ("PduRBswModules5Specificationof...", "ComUserModuleCnfAUTOSARCPR22-11"); a name never goes on
		  with a digit or with the running header, so that still counts*/
		if ((item.parent !== undefined) && !parents.some((parent) => (parent === item.parent) || new RegExp(`^${item.parent ?? ''}([^A-Za-z]|AUTOSARCPR22-11)`).test(parent)))
		{
			return `has parent container "${parents.join(', ')}", not "${item.parent}"`;
		}

		const type = SWS_TYPES[item.tag];
		return ((type !== undefined) && !block.includes(type)) ? `isn't of type ${type.replace('Type', '')} (we wrote ${item.tag})` : undefined;
	});

	return (blocks.length === 0) ? 'no "SWS Item" table has this ID' : problems.includes(undefined) ? undefined : problems.join('; ');
}


/*EcuC has no SWS: TPS_SystemTemplate C.1.7 lists each one as "BSW Context <path> BSW Parameter BSW Type <name> <TAG> ... [ID]"*/
function systemTemplateMismatch(item: Definition, text: string): string | undefined
{
	const end = text.indexOf(`[${item.id ?? ''}]`);
	const row = (end < 0) ? '' : text.slice(text.lastIndexOf('BSWModuleBSWContext', end), end);

	if (end < 0)
	{
		return 'TPS_SystemTemplate C.1.7 has no row with this ID';
	}

	if (!row.includes(`BSWParameterBSWType${item.name}${item.tag}`))
	{
		return `its C.1.7 row isn't "${item.name}" of type ${item.tag}`;
	}

	return row.includes(`${item.parent ?? ''}BSWParameter`) ? undefined : `its C.1.7 row isn't inside "${item.parent ?? ''}"`;
}


/******************* Tests *******************/

describe.skipIf(!ready)('ECUC definition IDs against the R22-11 SWS PDFs', () =>
{
	const definitions = definitionFiles().flatMap((file) => definitionsOf(file.name.replace('.arxml', ''), file.text));

	for (const doc of SPECS.documents)
	{
		it(`matches every ${doc.module} definition with its table in ${doc.file}`, async () =>
		{
			const text = await flatText(doc);
			const mine = definitions.filter((item) => (item.specModule === doc.module) && (item.id !== 'none'));
			const wrong = mine.map((item) => [item, (doc.module === 'EcuC') ? systemTemplateMismatch(item, text) : swsMismatch(item, text)] as const)
				.filter(([, problem]) => problem !== undefined)
				.map(([item, problem]) => `[${item.id ?? ''}] ${item.parent ?? '-'}/${item.name}: ${problem ?? ''}`);

			expect(mine.length).toBeGreaterThan(0);
			expect(wrong).toEqual([]);
		});
	}
}, 120_000);
