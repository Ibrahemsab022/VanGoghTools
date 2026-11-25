/***************************************************************************************************
 * @file:           config.ts
 * @brief:          Edits ECUC configuration values (vgt config add / set / remove) through the authoring Builder
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           14-11-2026
 * Last Update:     09:42 PM, Wednesday, November 25, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import type { ElementSpec } from '../xml/edit.js';
import { childElements, findChild } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import type { Applied, AuthorAction, Builder } from './author.js';
import { identifier } from './author.js';
import { findEcucDefinition, loadBundledDefinitions, TEXTUAL_DEFS } from './ecuc.js';
import { parseInteger } from './system.js';
import type { ModelEntry } from './types.js';
import { childrenOf, childText, lastName, shortNameOf } from './views.js';


/******************* Constants *******************/

/*where "--def Com" points: VanGoghTools' own definitions*/
const OUR_DEFS = '/VanGoghTools/EcucDefs/';

/*the two kinds of value that hold others*/
const HOLDER_TAGS: ReadonlySet<string> = new Set(['ECUC-MODULE-CONFIGURATION-VALUES', 'ECUC-CONTAINER-VALUE']);


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to add a module configuration or a container value
 * 	Parameters:                 - builder: lookups and insertion for the target file
 * 								- action: the new value's path, the short name (or path) of its definition and its index, if any
 * 	Returns:                    - Applied: the new value
 * 	Preconditions:              - None
 * 	Side effects:               Writes the value, with every mandatory parameter that has a default
 * 	Post Conditions:            Values sorted by definition name, then index (if any), then short name [TPS_ECUC_06066, TPS_ECUC_06067]
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error when the parent or the definition doesn't fit
 */
export function configAdd(builder: Builder, action: Extract<AuthorAction, { kind: 'configAdd' }>): Applied
{
	const parentPath = action.path.slice(0, action.path.lastIndexOf('/'));
	const parent = builder.model.byPath.get(parentPath)?.[0];

	/*under a package (or one that doesn't exist yet): a whole module configuration*/
	if ((parent === undefined) || (parent.element.name === 'AR-PACKAGE'))
	{
		const definitionPath = action.definition.startsWith('/') ? action.definition : `${OUR_DEFS}${action.definition}`;
		const definition = findEcucDefinition(builder.model, definitionPath);

		if (definition?.element.name !== 'ECUC-MODULE-DEF')
		{
			const known = [...loadBundledDefinitions().byPath.values()].flatMap((list) => ((list[0]?.element.name === 'ECUC-MODULE-DEF') ? [shortNameOf(list[0].element)] : []));

			throw new Error(`"${definitionPath}" isn't a module definition, so there's nothing to configure. A module configuration names its ECUC-MODULE-DEF; VanGoghTools ships: ${known.sort().join(', ')} [constr_3591].`);
		}

		/*[constr_3590] the variant is needed at code generation time, pre-compile until post-build comes with C6*/
		return builder.packageElement(action.path, 'ECUC-MODULE-CONFIGURATION-VALUES', [
			definitionRef(definition),
			{ name: 'IMPLEMENTATION-CONFIG-VARIANT', text: 'VARIANT-PRE-COMPILE' },
		]);
	}

	/*under a module or container: one of the container definitions its definition allows there*/
	const holder = ownHolder(builder, parentPath, 'the parent of a new container');
	const holderDefinition = definitionOf(builder, holder);
	const wrapper = (holder.element.name === 'ECUC-MODULE-CONFIGURATION-VALUES') ? 'CONTAINERS' : 'SUB-CONTAINERS';

	/*[TPS_ECUC_03020] inside a choice value the definitions to pick from are the choices*/
	const definitionWrapper = (holderDefinition.element.name === 'ECUC-CHOICE-CONTAINER-DEF') ? 'CHOICES' : wrapper;
	const definition = childDefinition(holderDefinition, [definitionWrapper], action.definition, 'container', 'TPS_ECUC_03019');
	const name = identifier(lastName(action.path));

	if ((definition.element.name !== 'ECUC-PARAM-CONF-CONTAINER-DEF') && (definition.element.name !== 'ECUC-CHOICE-CONTAINER-DEF'))
	{
		throw new Error(`"${definition.path}" is an ${definition.element.name}; vgt config only builds ECUC-PARAM-CONF-CONTAINER-DEF and ECUC-CHOICE-CONTAINER-DEF containers so far.`);
	}

	const defaults = defaultsOf(definition);

	/*[TPS_ECUC_06072] the index goes between SHORT-NAME and DEFINITION-REF (EcucIndexableValue in the R22-11 schema)*/
	const index = (action.index === undefined) ? [] : [{ name: 'INDEX', text: String(action.index) }];

	builder.insertInto(holder.element, wrapper, {
		name: 'ECUC-CONTAINER-VALUE',
		children: [
			{ name: 'SHORT-NAME', text: name },
			...index,
			definitionRef(definition),
			...((defaults.length === 0) ? [] : [{ name: 'PARAMETER-VALUES', children: defaults.map((item) => item.spec) }]),
		],
	}, sortedBefore(holder.element, wrapper, [lastName(definition.path), name], action.index));

	for (const item of defaults)
	{
		builder.written.push({ tag: item.spec.name, path: `${action.path}/${item.name}`, value: item.value });
	}

	return { tag: 'ECUC-CONTAINER-VALUE', path: action.path };
}


/**
 * 	Description:                This Function is used to set a parameter or reference value of a container
 * 	Parameters:                 - builder: lookups and insertion for the target file
 * 								- action: the container, the definition's short name, the value, append or replace
 * 	Returns:                    - Applied: the value element, verb Set
 * 	Preconditions:              - None
 * 	Side effects:               Replaces every value of that definition (or adds one more with append)
 * 	Post Conditions:            The value itself is checked by checkEcucValues() in the after-check, not here
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error when the container, the definition or a reference target doesn't fit
 */
export function configSet(builder: Builder, action: Extract<AuthorAction, { kind: 'configSet' }>): Applied
{
	const container = ownHolder(builder, action.containerPath, 'the container a value is set in');

	if (container.element.name !== 'ECUC-CONTAINER-VALUE')
	{
		throw new Error(`"${action.containerPath}" is a module configuration, it only holds containers. Parameters and references are set in a container, e.g. ${action.containerPath}/<Container>.`);
	}

	const definition = childDefinition(definitionOf(builder, container), ['PARAMETERS', 'REFERENCES'], action.name, 'parameter or reference', 'TPS_ECUC_03038, TPS_ECUC_03039');
	const tag = definition.element.name;
	let spec: ElementSpec;

	if (tag === 'ECUC-INSTANCE-REFERENCE-DEF')
	{
		throw new Error(`${action.name} is an instance reference; vgt config can't set those yet.`);
	}

	else if (tag.endsWith('REFERENCE-DEF'))
	{
		/*[TPS_GST_00173] DEST is what the target really is, the after-check tells if it's the right container [TPS_ECUC_02038]*/
		const target = builder.model.byPath.get(action.value)?.[0];

		if (target === undefined)
		{
			throw new Error(`"${action.value}" doesn't exist in any .arxml file of this folder. ${action.name} points at its target by absolute short-name path, like /Package/Module/Container [TPS_GST_00169].`);
		}

		spec = { name: 'ECUC-REFERENCE-VALUE', children: [definitionRef(definition), { name: 'VALUE-REF', attributes: { DEST: target.element.name }, text: action.value }] };
	}

	else
	{
		/*[TPS_ECUC_02126] enumerations and strings are textual, the rest numerical*/
		spec = { name: TEXTUAL_DEFS.has(tag) ? 'ECUC-TEXTUAL-PARAM-VALUE' : 'ECUC-NUMERICAL-PARAM-VALUE', children: [definitionRef(definition), { name: 'VALUE', text: action.value }] };
	}

	const wrapper = (spec.name === 'ECUC-REFERENCE-VALUE') ? 'REFERENCE-VALUES' : 'PARAMETER-VALUES';

	if (!action.append)
	{
		valuesOf(container.element, [wrapper], (path) => path === definition.path).forEach((element) => builder.remove(element));
	}

	builder.insertInto(container.element, wrapper, spec, sortedBefore(container.element, wrapper, [action.name, action.value]));

	return { tag: spec.name, path: `${action.containerPath}/${action.name}`, verb: 'Set', value: action.value };
}


/**
 * 	Description:                This Function is used to remove a module or container value, or every value of one
 * 								parameter or reference of a container
 * 	Parameters:                 - builder: lookups and removal for the target file
 * 								- action: the path, and the definition's short name when only values go
 * 	Returns:                    - Applied: what was removed, verb Removed
 * 	Preconditions:              - None
 * 	Side effects:               Removes the elements, and wrappers they leave empty [TPS_ASR_00016]
 * 	Post Conditions:            References to something removed are caught by the after-check
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error when there's nothing like that in the target file
 */
export function configRemove(builder: Builder, action: Extract<AuthorAction, { kind: 'configRemove' }>): Applied
{
	const holder = ownHolder(builder, action.path, 'what config remove takes out');

	if (action.value === undefined)
	{
		builder.remove(holder.element);
		return { tag: holder.element.name, path: action.path, verb: 'Removed' };
	}

	const name = action.value;
	const wrappers = ['PARAMETER-VALUES', 'REFERENCE-VALUES'];
	const values = valuesOf(holder.element, wrappers, (path) => lastName(path) === name);
	const [first] = values;

	if (first === undefined)
	{
		const known = [...new Set(valuesOf(holder.element, wrappers, () => true).map((element) => lastName(childText(element, 'DEFINITION-REF') ?? '')))];

		throw new Error(`"${action.path}" has no value of ${name}; it has: ${known.join(', ') || 'no values'}.`);
	}

	values.forEach((element) => builder.remove(element));
	return { tag: first.name, path: `${action.path}/${name}`, verb: 'Removed' };
}


/******************* Helpers *******************/

/*a module or container value that lives in the target file, because the command changes it*/
function ownHolder(builder: Builder, path: string, what: string): ModelEntry
{
	const entry = builder.model.byPath.get(path)?.[0];

	if ((entry === undefined) || !HOLDER_TAGS.has(entry.element.name))
	{
		throw new Error(`"${path}" isn't a module configuration or container value in any .arxml file of this folder, but ${what} must be one. Create it with "vgt config add".`);
	}

	if (entry.file !== builder.file)
	{
		throw new Error(`"${path}" is in ${entry.file.name}, not in ${builder.file.name}. Give the file it's in.`);
	}

	return entry;
}


/*the definition a module or container value points at, it says what may go inside [constr_3591, constr_3592]*/
function definitionOf(builder: Builder, holder: ModelEntry): ModelEntry
{
	const path = childText(holder.element, 'DEFINITION-REF');
	const definition = (path === undefined) ? undefined : findEcucDefinition(builder.model, path);

	if (definition === undefined)
	{
		throw new Error(`"${holder.path}" points at ${(path === undefined) ? 'no definition' : `"${path}", a definition VanGoghTools doesn't have`}, so it can't tell what may go inside. Run "vgt check" and fix that first [constr_3591, constr_3592].`);
	}

	return definition;
}


/*the child definition with that short name inside the given wrappers of a definition, or an error listing the allowed ones*/
function childDefinition(parent: ModelEntry, wrappers: readonly string[], name: string, what: string, rule: string): ModelEntry
{
	const children = wrappers.flatMap((wrapper) => childrenOf(findChild(parent.element, wrapper)));
	const element = children.find((child) => shortNameOf(child) === name);

	if (element === undefined)
	{
		const allowed = children.map(shortNameOf).join(', ') || 'none';

		throw new Error(`"${name}" isn't a ${what} of ${parent.path}. A value uses one of the definitions of its parent's definition; allowed here: ${allowed} [${rule}].`);
	}

	return { path: `${parent.path}/${name}`, element, file: parent.file };
}


/*[TPS_ECUC_02111, TPS_ECUC_02112, TPS_ECUC_02114, TPS_ECUC_02115] every mandatory parameter with a defaultValue, sorted by name [TPS_ECUC_06066]*/
function defaultsOf(definition: ModelEntry): { name: string; value: string; spec: ElementSpec }[]
{
	return childrenOf(findChild(definition.element, 'PARAMETERS'))
		.filter((element) => ((parseInteger(childText(element, 'LOWER-MULTIPLICITY')) ?? 0) >= 1) && (childText(element, 'DEFAULT-VALUE') !== undefined))
		.map((element) =>
		{
			const name = shortNameOf(element);
			const value = childText(element, 'DEFAULT-VALUE') ?? '';
			const tag = TEXTUAL_DEFS.has(element.name) ? 'ECUC-TEXTUAL-PARAM-VALUE' : 'ECUC-NUMERICAL-PARAM-VALUE';

			return { name, value, spec: { name: tag, children: [definitionRef({ path: `${definition.path}/${name}`, element, file: definition.file }), { name: 'VALUE', text: value }] } };
		})
		.sort((a, b) => compareText(a.name, b.name));
}


/*DEFINITION-REF with DEST = the definition's own tag [TPS_GST_00173]*/
function definitionRef(definition: ModelEntry): ElementSpec
{
	return { name: 'DEFINITION-REF', attributes: { DEST: definition.element.name }, text: definition.path };
}


/*the values in some wrappers of a holder whose DEFINITION-REF passes the test*/
function valuesOf(holder: XmlElement, wrappers: readonly string[], matches: (definitionPath: string) => boolean): XmlElement[]
{
	return wrappers.flatMap((wrapper) => childrenOf(findChild(holder, wrapper))).filter((element) => matches(childText(element, 'DEFINITION-REF') ?? ''));
}


/**
 * 	Description:                This Function is used to find where a new value goes so its wrapper stays sorted
 * 	Parameters:                 - holder: the module or container value
 * 								- wrapper: CONTAINERS, SUB-CONTAINERS, PARAMETER-VALUES or REFERENCE-VALUES
 * 								- key: the definition's short name, then the short name or value
 * 								- index: the new container's INDEX, undefined when it has none
 * 	Returns:                    - XmlElement: the first value that sorts after key, undefined = goes last
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            [TPS_ECUC_06066] by definition short name, then [TPS_ECUC_06067] containers by short
 * 								name, [TPS_ECUC_06068, TPS_ECUC_06069] references and parameters by value; containers with
 * 								an index by index first [TPS_ECUC_06067]
 * 	Synch/Asynch:               Synch.
 */
function sortedBefore(holder: XmlElement, wrapper: string, key: readonly [string, string], index?: number): XmlElement | undefined
{
	const element = findChild(holder, wrapper);

	return (element === undefined) ? undefined : childElements(element).find((child) =>
	{
		const name = lastName(childText(child, 'DEFINITION-REF') ?? '');
		const second = childText(child, 'SHORT-NAME') ?? childText(child, 'VALUE') ?? childText(child, 'VALUE-REF') ?? '';
		const byName = compareText(name, key[0]);
		const byIndex = compareIndex(parseInteger(childText(child, 'INDEX')), index);

		return (byName > 0) || ((byName === 0) && ((byIndex > 0) || ((byIndex === 0) && (compareValues(second, key[1]) > 0))));
	});
}


/*[TPS_ECUC_06067] by index first, the values without one after those with one*/
function compareIndex(a: number | undefined, b: number | undefined): number
{
	return (a === undefined) ? ((b === undefined) ? 0 : 1) : (b === undefined) ? -1 : (a - b);
}


/*plain code-unit order, the same on every machine (localeCompare isn't)*/
function compareText(a: string, b: string): number
{
	return (a < b) ? -1 : (a > b) ? 1 : 0;
}


/*numbers by size, anything else as text*/
function compareValues(a: string, b: string): number
{
	const [x, y] = [Number(a), Number(b)];

	return ((a !== '') && (b !== '') && Number.isFinite(x) && Number.isFinite(y)) ? (x - y) : compareText(a, b);
}
