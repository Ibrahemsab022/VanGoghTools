/***************************************************************************************************
 * @file:           helpers.ts
 * @brief:          Test helpers for our ECUC definitions: the files and every definition with its ID comment
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           11-11-2026
 * Last Update:     09:45 PM, Wednesday, November 25, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';

import { parseXml } from '../../src/xml/parse.js';
import { childElements, findChild, textOf } from '../../src/xml/serialize.js';
import type { XmlElement } from '../../src/xml/types.js';


/******************* Types *******************/

/** One definition element (module, container, parameter or reference) and the ID comment right before it */
export interface Definition
{
	module: string;
	tag: string;
	name: string;

	/*short name of the container (or module) it sits in, undefined for the module itself*/
	parent: string | undefined;

	/*from <!-- [ECUC_X_n] -->, undefined with no comment, 'none' for an explicit [no public ID]*/
	id: string | undefined;

	/*the module whose SWS defines it: its own, except COM's ComUserModuleCnf that the Rte hosts [ECUC_Com_10030]*/
	specModule: string;
	element: XmlElement;
}


/******************* Constants *******************/

export const MODULES = ['EcuC', 'Can', 'CanIf', 'PduR', 'Com', 'Os', 'Rte', 'Det', 'EcuM'];

/*the definition element tags we write; literals aren't definitions of their own in the SWS tables*/
export const DEFINITION_TAGS: ReadonlySet<string> = new Set([
	'ECUC-MODULE-DEF', 'ECUC-PARAM-CONF-CONTAINER-DEF', 'ECUC-CHOICE-CONTAINER-DEF', 'ECUC-BOOLEAN-PARAM-DEF', 'ECUC-INTEGER-PARAM-DEF', 'ECUC-FLOAT-PARAM-DEF',
	'ECUC-ENUMERATION-PARAM-DEF', 'ECUC-STRING-PARAM-DEF', 'ECUC-REFERENCE-DEF', 'ECUC-SYMBOLIC-NAME-REFERENCE-DEF', 'ECUC-CHOICE-REFERENCE-DEF',
	'ECUC-FOREIGN-REFERENCE-DEF', 'ECUC-FUNCTION-NAME-DEF',
]);


/******************* Helpers *******************/

/** The 5 definition files as { name, text } */
export function definitionFiles(): { name: string; text: string }[]
{
	return MODULES.map((module) => ({ name: `${module}.arxml`, text: readFileSync(new URL(`../../defs/R22-11/${module}.arxml`, import.meta.url), 'utf8') }));
}


/** Every definition element of one file, in document order */
export function definitionsOf(module: string, text: string): Definition[]
{
	const found: Definition[] = [];

	const walk = (element: XmlElement, parent: string | undefined, specModule: string): void =>
	{
		let comment: string | undefined;

		for (const node of element.children)
		{
			if (node.kind === 'comment')
			{
				comment = node.raw;
			}

			else if (node.kind === 'element')
			{
				const isDefinition = DEFINITION_TAGS.has(node.name);
				const name = textOf(findChild(node, 'SHORT-NAME') ?? node).trim();

				if (isDefinition)
				{
					const id = (comment === undefined) ? undefined : (/^<!-- \[(ECUC_[A-Za-z]+_\d+)\] -->$/.exec(comment)?.[1] ?? (comment.startsWith('<!-- [no public ID]') ? 'none' : undefined));
					found.push({ module, tag: node.name, name, parent, id, specModule: (name === 'ComUserModuleCnf') ? 'Com' : specModule, element: node });
				}

				walk(node, isDefinition ? name : parent, (isDefinition && (name === 'ComUserModuleCnf')) ? 'Com' : specModule);
				comment = undefined;
			}

			else if ((node.kind !== 'text') || (node.value.trim() !== ''))
			{
				comment = undefined;
			}
		}
	};

	walk(parseXml(text).root, undefined, module);
	return found;
}


/** Short names of an element's children inside each wrapper, for the sorting check */
export function siblingNames(element: XmlElement): string[][]
{
	return childElements(element).filter((child) => childElements(child).some((item) => DEFINITION_TAGS.has(item.name)))
		.map((wrapper) => childElements(wrapper).filter((item) => DEFINITION_TAGS.has(item.name)).map((item) => textOf(findChild(item, 'SHORT-NAME') ?? item).trim()));
}
