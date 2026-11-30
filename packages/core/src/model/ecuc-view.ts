/***************************************************************************************************
 * @file:           ecuc-view.ts
 * @brief:          Reads ECUC configuration values together with their definitions, as plain data for forms
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     08:02 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { findChild, textOf } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import { findEcucDefinition, SUBTYPES } from './ecuc.js';
import { parseInteger } from './system.js';
import type { ArModel, EcucContainerValue, ModelEntry } from './types.js';
import { childrenOf, childText, entriesOf, readEcucModuleValues, shortNameOf } from './views.js';


/******************* Types *******************/

/** What a definition says about the values made from it, read as written (no validation here) */
export interface EcucDefinitionInfo
{
	name: string;
	path: string;

	/*the XML tag, e.g. ECUC-INTEGER-PARAM-DEF*/
	tag: string;

	/*the requirement ID in the comment just before the definition, e.g. ECUC_Com_00493 (our defs have one each)*/
	specId: string | null;
	description: string | null;
	lower: number;

	/*null means no upper limit (UPPER-MULTIPLICITY-INFINITE)*/
	upper: number | null;
	defaultValue: string | null;

	/*MIN/MAX of numbers, MIN-LENGTH/MAX-LENGTH of strings, as written (INF included)*/
	min: string | null;
	max: string | null;
	literals: string[];
	requiresIndex: boolean;
}

/** One parameter or reference a container's definition allows, with the values the container has for it */
export interface EcucFieldView
{
	kind: 'parameter' | 'reference';
	definition: EcucDefinitionInfo;
	values: string[];

	/*for references: every path in the model it may point at, empty for parameters*/
	candidates: string[];
}

/** A container value: its fields, its sub-containers and the sub-container definitions it can hold */
export interface EcucContainerView
{
	name: string;
	path: string;
	file: string;

	/*null when the DEFINITION-REF doesn't resolve, checkEcucValues reports that*/
	definition: EcucDefinitionInfo | null;
	fields: EcucFieldView[];
	containers: EcucContainerView[];
	allowed: (EcucDefinitionInfo & { count: number })[];
}

/** A module configuration and its top-level containers */
export interface EcucModuleView
{
	name: string;
	path: string;
	file: string;
	definition: EcucDefinitionInfo | null;
	containers: EcucContainerView[];
	allowed: (EcucDefinitionInfo & { count: number })[];
}


/******************* Constants *******************/

/*"<!-- [ECUC_Com_00493] -->", the way our defs name the requirement of each definition*/
const SPEC_COMMENT = /^<!--\s*\[([^\]]+)\]\s*-->$/;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to read every module configuration with, for each container, the
 * 								parameters and references its definition allows (and their values) and the containers
 * 								that can go inside, so a form can be built from it
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - EcucModuleView[]: in document order; plain data, no XML elements
 * 	Preconditions:              - None
 * 	Side effects:               Loads the bundled definitions on first use
 * 	Post Conditions:            Definitions resolve like checkEcucValues(): the user's files first, then ours. Nothing is
 * 								validated here, values that don't fit are checkEcucValues()'s job
 * 	Synch/Asynch:               Synch.
 */
export function readEcucConfig(model: ArModel): EcucModuleView[]
{
	const fileOf = (path: string): string => model.byPath.get(path)?.[0]?.file.name ?? '';

	/*every container value with its DEFINITION-REF, for the reference candidates [TPS_ECUC_02038]*/
	const containers = entriesOf(model, (tag) => tag === 'ECUC-CONTAINER-VALUE').map((entry) => ({ path: entry.path, definitionPath: childText(entry.element, 'DEFINITION-REF') }));

	const readContainer = (container: EcucContainerValue): EcucContainerView =>
	{
		const definition = resolve(model, container.definitionPath);

		/*[TPS_ECUC_03020] a choice container holds one of its CHOICES*/
		const wrapper = (definition?.element.name === 'ECUC-CHOICE-CONTAINER-DEF') ? 'CHOICES' : 'SUB-CONTAINERS';

		return {
			name: container.shortName,
			path: container.path,
			file: fileOf(container.path),
			definition: (definition === undefined) ? null : infoOf(definition),
			fields: (definition === undefined) ? [] : [
				...childrenOf(findChild(definition.element, 'PARAMETERS')).map((element) => ({
					kind: 'parameter' as const,
					definition: infoOf(childEntry(definition, element)),
					values: container.parameters.filter((value) => value.definitionPath === `${definition.path}/${shortNameOf(element)}`).map((value) => value.value ?? ''),
					candidates: [],
				})),
				...childrenOf(findChild(definition.element, 'REFERENCES')).map((element) => ({
					kind: 'reference' as const,
					definition: infoOf(childEntry(definition, element)),
					values: container.references.filter((value) => value.definitionPath === `${definition.path}/${shortNameOf(element)}`).map((value) => value.valuePath ?? ''),
					candidates: candidatesOf(model, containers, element),
				})),
			],
			containers: container.subContainers.map(readContainer),
			allowed: allowedOf(definition, wrapper, container.subContainers),
		};
	};

	return readEcucModuleValues(model).map((module) =>
	{
		const definition = resolve(model, module.definitionPath);

		return {
			name: module.shortName,
			path: module.path,
			file: fileOf(module.path),
			definition: (definition?.element.name === 'ECUC-MODULE-DEF') ? infoOf(definition) : null,
			containers: module.containers.map(readContainer),
			allowed: (definition?.element.name === 'ECUC-MODULE-DEF') ? allowedOf(definition, 'CONTAINERS', module.containers) : [],
		};
	});
}


/******************* Helpers *******************/

/*a definition by path, undefined when there's none or no path*/
function resolve(model: ArModel, path: string | undefined): ModelEntry | undefined
{
	return (path === undefined) ? undefined : findEcucDefinition(model, path);
}


/*a child definition as an entry, its path from the parent's [TPS_GST_00169]*/
function childEntry(parent: ModelEntry, element: XmlElement): ModelEntry
{
	return { path: `${parent.path}/${shortNameOf(element)}`, element, file: parent.file };
}


/*the container definitions a holder can take, with how many it already has*/
function allowedOf(definition: ModelEntry | undefined, wrapper: string, values: readonly EcucContainerValue[]): (EcucDefinitionInfo & { count: number })[]
{
	if (definition === undefined)
	{
		return [];
	}

	return childrenOf(findChild(definition.element, wrapper)).map((element) =>
	{
		const info = infoOf(childEntry(definition, element));

		return { ...info, count: values.filter((value) => value.definitionPath === info.path).length };
	});
}


/*what may be picked as a reference's target: containers of its destination(s), or elements of its destination type*/
function candidatesOf(model: ArModel, containers: readonly { path: string; definitionPath: string | undefined }[], definition: XmlElement): string[]
{
	/*[TPS_ECUC_02042] a foreign reference points at a model element of its DESTINATION-TYPE (or a subtype of it)*/
	if (definition.name === 'ECUC-FOREIGN-REFERENCE-DEF')
	{
		const type = childText(definition, 'DESTINATION-TYPE');
		const tags = (type === undefined) ? [] : (SUBTYPES[type] ?? [type]);

		return entriesOf(model, (tag) => tags.includes(tag)).map((entry) => entry.path);
	}

	/*[TPS_ECUC_02038, TPS_ECUC_03029] one destination container definition, or one of several for a choice reference*/
	const single = childText(definition, 'DESTINATION-REF');
	const destinations = (single !== undefined) ? [single] : childrenOf(findChild(definition, 'DESTINATION-REFS')).map((element) => textOf(element).trim());

	return containers.filter((container) => (container.definitionPath !== undefined) && destinations.includes(container.definitionPath)).map((container) => container.path);
}


/*the plain-data summary of one definition*/
function infoOf(entry: ModelEntry): EcucDefinitionInfo
{
	const element = entry.element;
	const description = findChild(findChild(element, 'DESC') ?? element, 'L-2');
	const upper = (childText(element, 'UPPER-MULTIPLICITY-INFINITE') === 'true') ? null : (parseInteger(childText(element, 'UPPER-MULTIPLICITY')) ?? null);

	return {
		name: shortNameOf(element),
		path: entry.path,
		tag: element.name,
		specId: specIdOf(entry),
		description: (description === undefined) ? null : textOf(description).trim(),
		lower: parseInteger(childText(element, 'LOWER-MULTIPLICITY')) ?? 0,
		upper,
		defaultValue: childText(element, 'DEFAULT-VALUE') ?? null,
		min: childText(element, 'MIN') ?? childText(element, 'MIN-LENGTH') ?? null,
		max: childText(element, 'MAX') ?? childText(element, 'MAX-LENGTH') ?? null,
		literals: childrenOf(findChild(element, 'LITERALS')).map(shortNameOf),
		requiresIndex: childText(element, 'REQUIRES-INDEX') === 'true',
	};
}


/*the ID in the comment right before the definition (only whitespace between), null when there's none*/
function specIdOf(entry: ModelEntry): string | null
{
	const parent = parentOf(entry.file.doc.root, entry.element);
	const siblings = parent?.children ?? [];

	for (let i = siblings.indexOf(entry.element) - 1; i >= 0; i--)
	{
		const node = siblings[i];

		if ((node?.kind === 'text') && (node.value.trim() === ''))
		{
			continue;
		}

		return ((node?.kind === 'comment') ? SPEC_COMMENT.exec(node.raw)?.[1] : undefined) ?? null;
	}

	return null;
}


/*the element that holds child, searched from root (definitions nest only a few levels)*/
function parentOf(root: XmlElement, child: XmlElement): XmlElement | undefined
{
	for (const node of root.children)
	{
		if (node === child)
		{
			return root;
		}

		if (node.kind === 'element')
		{
			const found = parentOf(node, child);

			if (found !== undefined)
			{
				return found;
			}
		}
	}

	return undefined;
}
