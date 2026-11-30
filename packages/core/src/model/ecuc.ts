/***************************************************************************************************
 * @file:           ecuc.ts
 * @brief:          Checks ECUC configuration values against their definitions (ours or the user's)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           14-11-2026
 * Last Update:     08:03 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';

import { findChild, textOf } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import { issueAt, loadModel } from './load.js';
import { parseInteger } from './system.js';
import type { ArModel, EcucContainerValue, EcucParameterValue, EcucReferenceValue, ModelEntry, ModelFile, ModelIssue } from './types.js';
import { childrenOf, childText, lastName, readEcucModuleValues, shortNameOf } from './views.js';


/******************* Constants *******************/

/*where the shipped definitions sit, the same depth from src/model and dist/model*/
const DEFS_FOLDER = new URL('../../defs/R22-11/', import.meta.url);

/*AUTOSAR's standardized definitions, reached through refinedModuleDef which comes with C2 [TPS_ECUC_02130]*/
const STANDARD_PREFIX = '/AUTOSAR/EcucDefs/';

/*[TPS_ECUC_02126] enumerations and strings are textual values, the rest numerical*/
export const TEXTUAL_DEFS: ReadonlySet<string> = new Set(['ECUC-ENUMERATION-PARAM-DEF', 'ECUC-STRING-PARAM-DEF', 'ECUC-MULTILINE-STRING-PARAM-DEF', 'ECUC-FUNCTION-NAME-DEF', 'ECUC-LINKER-SYMBOL-DEF']);

/*[TPS_ECUC_02042] abstract destination types and the concrete elements that are one (RTE-EVENT--SUBTYPES-ENUM of the R22-11 schema)*/
export const SUBTYPES: Readonly<Record<string, readonly string[]>> = {
	'RTE-EVENT': [
		'ASYNCHRONOUS-SERVER-CALL-RETURNS-EVENT', 'BACKGROUND-EVENT', 'DATA-RECEIVE-ERROR-EVENT', 'DATA-RECEIVED-EVENT', 'DATA-SEND-COMPLETED-EVENT',
		'DATA-WRITE-COMPLETED-EVENT', 'EXTERNAL-TRIGGER-OCCURRED-EVENT', 'INIT-EVENT', 'INTERNAL-TRIGGER-OCCURRED-EVENT', 'MODE-SWITCHED-ACK-EVENT',
		'OPERATION-INVOKED-EVENT', 'OS-TASK-EXECUTION-EVENT', 'SWC-MODE-MANAGER-ERROR-EVENT', 'SWC-MODE-SWITCH-EVENT', 'TIMING-EVENT', 'TRANSFORMER-HARD-ERROR-EVENT',
	],
};

/*[TPS_ECUC_06034] notation of the special float values*/
const FLOAT_TEXT = /^([+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?|NaN|INF|-INF)$/;


/******************* Types *******************/

/*one kind of child a value can hold, with what the spec says about it*/
interface ChildKind
{
	what: string;
	wrapper: string;
	noDefinitionId: string;
	unknownId: string;
	tooManyId: string;
	missingId: string;
}

/*what every check needs: where definitions come from and where problems go*/
interface Context
{
	model: ArModel;
	definitions: ArModel;
	issues: ModelIssue[];
}


/******************* Constants (child kinds) *******************/

const CONTAINERS: ChildKind = { what: 'container', wrapper: 'CONTAINERS', noDefinitionId: 'constr_3592', unknownId: 'TPS_ECUC_03019', tooManyId: 'TPS_ECUC Table 2.9 upperMultiplicity', missingId: 'TPS_ECUC_03011' };
const SUB_CONTAINERS: ChildKind = { ...CONTAINERS, wrapper: 'SUB-CONTAINERS' };

/*[TPS_ECUC_03020] inside a choice value, the sub-container's DEFINITION-REF says which choice was taken*/
const CHOICES: ChildKind = { ...CONTAINERS, wrapper: 'CHOICES', unknownId: 'TPS_ECUC_03019, TPS_ECUC_03020' };
const PARAMETERS: ChildKind = { what: 'parameter', wrapper: 'PARAMETERS', noDefinitionId: 'constr_3593', unknownId: 'TPS_ECUC_03038', tooManyId: 'TPS_ECUC_06013', missingId: 'TPS_ECUC_06010, TPS_ECUC_06011' };
const REFERENCES: ChildKind = { what: 'reference', wrapper: 'REFERENCES', noDefinitionId: 'constr_3597', unknownId: 'TPS_ECUC_03039', tooManyId: 'TPS_ECUC Table 2.9 upperMultiplicity', missingId: 'TPS_ECUC_03030' };


/******************* Module state *******************/

let bundled: ArModel | undefined;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to load VanGoghTools' own ECUC definitions shipped with the core
 * 	Parameters:                 - None
 * 	Returns:                    - ArModel: the definitions, kept apart from the user's files
 * 	Preconditions:              - The package's defs/R22-11 folder is present (it ships with the core)
 * 	Side effects:               Reads the files once, later calls return the same model
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function loadBundledDefinitions(): ArModel
{
	if (bundled === undefined)
	{
		const names = readdirSync(DEFS_FOLDER).filter((name) => name.endsWith('.arxml')).sort();

		/*our definitions are tested on their own (defs.test.ts), so their load issues aren't repeated here*/
		bundled = loadModel(names.map((name) => ({ name, text: readFileSync(new URL(name, DEFS_FOLDER), 'utf8') }))).model;
	}

	return bundled;
}


/**
 * 	Description:                This Function is used to check every ECUC value against its definition
 * 	Parameters:                 - model: a model from loadModel()
 * 								- definitions: usually loadBundledDefinitions(); definitions in model win over these
 * 	Returns:                    - ModelIssue[]: missing values are warnings (a config is built step by step),
 * 								  everything else is an error
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            VALUE-REFs that don't resolve are skipped, checkReferences() reports them
 * 	Synch/Asynch:               Synch.
 */
export function checkEcucValues(model: ArModel, definitions: ArModel): ModelIssue[]
{
	const context: Context = { model, definitions, issues: [] };

	for (const module of readEcucModuleValues(model))
	{
		const file = model.byPath.get(module.path)?.[0]?.file;
		const definitionRef = findChild(module.element, 'DEFINITION-REF');

		if (file === undefined)
		{
			continue;
		}

		/*[constr_3591] the module's definition says what may go inside*/
		if ((definitionRef === undefined) || (module.definitionPath === undefined))
		{
			context.issues.push(issueAt(file, module.element, 'error', `Module configuration "${module.path}" has no DEFINITION-REF, so nothing in it can be checked. Point it at its module definition, e.g. /VanGoghTools/EcucDefs/${module.shortName} [constr_3591].`));
			continue;
		}

		if (module.definitionPath.startsWith(STANDARD_PREFIX))
		{
			const ours = `/VanGoghTools/EcucDefs/${module.definitionPath.slice(STANDARD_PREFIX.length)}`;

			context.issues.push(issueAt(file, definitionRef, 'warning', `"${module.path}" uses AUTOSAR's standardized definition "${module.definitionPath}", which isn't loaded, so its values aren't checked. Use VanGoghTools' own definitions (${ours}), or import the official file once that's supported; our definitions get linked to the standardized ones through refinedModuleDef [TPS_ECUC_06076].`));
			continue;
		}

		const definition = lookup(context, module.definitionPath);

		if ((definition === undefined) || (definition.element.name !== 'ECUC-MODULE-DEF'))
		{
			const known = [...modulePaths(context)].sort().join(', ');

			context.issues.push(issueAt(file, definitionRef, 'error', `"${module.definitionPath}" isn't a module definition. A module configuration points at an ECUC-MODULE-DEF; the ones loaded are: ${known} [constr_3591].`));
			continue;
		}

		checkChildren(context, file, module.element, definition, CONTAINERS, module.containers, (container) => checkContainer(context, file, container));
	}

	return context.issues;
}


/**
 * 	Description:                This Function is used to find an ECUC definition, the user's files first, then ours
 * 	Parameters:                 - model: a model from loadModel()
 * 								- path: the definition's absolute path
 * 	Returns:                    - ModelEntry, or undefined when neither has it
 * 	Preconditions:              - None
 * 	Side effects:               Loads the bundled definitions on first use
 * 	Post Conditions:            Same precedence as checkEcucValues()
 * 	Synch/Asynch:               Synch.
 */
export function findEcucDefinition(model: ArModel, path: string): ModelEntry | undefined
{
	return lookup({ model, definitions: loadBundledDefinitions(), issues: [] }, path);
}


/******************* Containers *******************/

/*a container value: its sub-containers, parameters and references against its definition*/
function checkContainer(context: Context, file: ModelFile, container: EcucContainerValue): (definition: ModelEntry) => void
{
	return (definition) =>
	{
		checkChildren(context, file, container.element, definition, PARAMETERS, container.parameters, (value) => (parameterDefinition) => checkParameter(context, file, value, parameterDefinition.element));
		checkChildren(context, file, container.element, definition, REFERENCES, container.references, (value) => (referenceDefinition) => checkReference(context, file, value, referenceDefinition.element));
		const choice = definition.element.name === 'ECUC-CHOICE-CONTAINER-DEF';

		checkChildren(context, file, container.element, definition, choice ? CHOICES : SUB_CONTAINERS, container.subContainers, (sub) => checkContainer(context, file, sub));

		if (choice)
		{
			checkChoice(context, file, container, definition);
		}
	};
}


/*[TPS_ECUC_02067, TPS_ECUC_03020] a choice value holds exactly one of its choices*/
function checkChoice(context: Context, file: ModelFile, container: EcucContainerValue, definition: ModelEntry): void
{
	const names = childrenOf(findChild(definition.element, 'CHOICES')).map(shortNameOf).join(', ');
	const second = container.subContainers[1];

	if (container.subContainers.length === 0)
	{
		context.issues.push(issueAt(file, container.element, 'warning', `Choice ${container.shortName} has nothing chosen yet: add one of ${names} inside it, code can't be generated without it [TPS_ECUC_03020].`));
	}

	if (second !== undefined)
	{
		context.issues.push(issueAt(file, second.element, 'error', `Choice ${container.shortName} already holds ${container.subContainers[0]?.shortName ?? ''}; one choice value takes exactly one of ${names}. Remove one, or add another ${container.shortName} if its definition allows more [TPS_ECUC_02067, TPS_ECUC_03020].`));
	}
}


/**
 * 	Description:                This Function is used to check one kind of child (containers, parameters or references)
 * 								of a value against the definitions its own definition allows there
 * 	Parameters:                 - context: definitions and the issue list
 * 								- file: the file the holder is in
 * 								- holder: the module or container value element (missing values are reported here)
 * 								- holderDefinition: its definition
 * 								- kind: which children, with their spec IDs
 * 								- values: the child values read by the views
 * 								- next: what to check inside a child once its definition is known
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               May add to context.issues
 * 	Post Conditions:            Value problems come first, then too many, then missing
 * 	Synch/Asynch:               Synch.
 */
function checkChildren<T extends { definitionPath: string | undefined; element: XmlElement }>(context: Context, file: ModelFile, holder: XmlElement, holderDefinition: ModelEntry, kind: ChildKind, values: readonly T[], next: (value: T) => (definition: ModelEntry) => void): void
{
	/*the definitions allowed here are the children of the holder's definition, by their full path*/
	const allowed = new Map<string, ModelEntry>();

	for (const element of childrenOf(findChild(holderDefinition.element, kind.wrapper)))
	{
		const path = `${holderDefinition.path}/${shortNameOf(element)}`;
		allowed.set(path, { path, element, file: holderDefinition.file });
	}

	const found = new Map<string, XmlElement[]>();

	for (const value of values)
	{
		const definitionRef = findChild(value.element, 'DEFINITION-REF');

		if ((definitionRef === undefined) || (value.definitionPath === undefined))
		{
			context.issues.push(issueAt(file, value.element, 'error', `This ${kind.what} value has no DEFINITION-REF, so VanGoghTools can't tell which ${kind.what} it is. Every value names its definition [${kind.noDefinitionId}].`));
			continue;
		}

		const definition = allowed.get(value.definitionPath);

		if (definition === undefined)
		{
			const names = [...allowed.values()].map((entry) => shortNameOf(entry.element)).join(', ') || 'none';
			const where = (lookup(context, value.definitionPath) === undefined) ? 'doesn\'t exist' : `exists, but belongs somewhere else, not inside ${holderDefinition.path}`;

			context.issues.push(issueAt(file, definitionRef, 'error', `"${value.definitionPath}" ${where}. A ${kind.what} value must use one of the ${kind.what} definitions of its parent's definition (${holderDefinition.path}); allowed here: ${names} [${kind.unknownId}].`));
			continue;
		}

		/*[TPS_ECUC_06072] a definition with requiresIndex wants each of its values numbered, the order the code uses*/
		if ((childText(definition.element, 'REQUIRES-INDEX') === 'true') && (childText(value.element, 'INDEX') === undefined))
		{
			context.issues.push(issueAt(file, value.element, 'error', `This ${kind.what} value of ${shortNameOf(definition.element)} has no INDEX, but its definition requires one (requiresIndex): the index says where it goes in an ordered list, e.g. which module is initialized first. Add it with "vgt config add ... --index <n>" [TPS_ECUC_06072].`));
		}

		found.set(definition.path, [...(found.get(definition.path) ?? []), value.element]);
		next(value)(definition);
	}

	/*multiplicity per definition, lowerMultiplicity/upperMultiplicity of EcucDefinitionElement*/
	for (const definition of allowed.values())
	{
		const elements = found.get(definition.path) ?? [];
		const lower = parseInteger(childText(definition.element, 'LOWER-MULTIPLICITY')) ?? 0;
		const upperText = childText(definition.element, 'UPPER-MULTIPLICITY');
		const upper = (childText(definition.element, 'UPPER-MULTIPLICITY-INFINITE') === 'true') ? Infinity : (parseInteger(upperText) ?? Infinity);
		const name = shortNameOf(definition.element);
		const surplus = elements[upper];

		if ((surplus !== undefined) && (upper > 0))
		{
			context.issues.push(issueAt(file, surplus, 'error', `${kind.what[0]?.toUpperCase()}${kind.what.slice(1)} ${name} is given ${elements.length} times here, but its definition allows at most ${upper} [${kind.tooManyId}].`));
		}

		if (elements.length < lower)
		{
			context.issues.push(issueAt(file, holder, 'warning', `${kind.what[0]?.toUpperCase()}${kind.what.slice(1)} ${name} is missing: its definition needs at least ${lower} (lowerMultiplicity), and code can't be generated without it [${kind.missingId}].`));
		}
	}
}


/******************* Parameters *******************/

/*one parameter value against its definition: value element kind, then the value itself*/
function checkParameter(context: Context, file: ModelFile, value: EcucParameterValue, definition: XmlElement): void
{
	const textual = TEXTUAL_DEFS.has(definition.name);
	const name = shortNameOf(definition);

	/*[TPS_ECUC_02126] where the value is stored follows the definition's type*/
	if (textual !== (value.kind === 'textual'))
	{
		const wanted = textual ? 'ECUC-TEXTUAL-PARAM-VALUE' : 'ECUC-NUMERICAL-PARAM-VALUE';

		context.issues.push(issueAt(file, value.element, 'error', `${name} is an ${definition.name}, so its value goes in <${wanted}>, not <${value.element.name}> [TPS_ECUC_02126].`));
		return;
	}

	const valueElement = findChild(value.element, 'VALUE');

	/*[constr_3594, constr_3595] a value is required at code generation time, while editing it may still be open*/
	if ((valueElement === undefined) || (value.value === undefined))
	{
		context.issues.push(issueAt(file, value.element, 'warning', `${name} has no VALUE yet; it needs one before code is generated [${textual ? 'constr_3595' : 'constr_3594'}].`));
		return;
	}

	const problem = valueProblem(definition, value.value);

	if (problem !== undefined)
	{
		context.issues.push(issueAt(file, valueElement, 'error', `${name} = "${value.value}": ${problem}`));
	}
}


/*what's wrong with a value for its definition, undefined when it's fine*/
function valueProblem(definition: XmlElement, text: string): string | undefined
{
	switch (definition.name)
	{
		case 'ECUC-BOOLEAN-PARAM-DEF':
		{
			/*[TPS_ECUC_02127] 1 and 0 stand for true and false*/
			return /^(true|false|1|0)$/.test(text) ? undefined : 'a boolean is true, false, 1 or 0 [TPS_ECUC_02026, TPS_ECUC_02127].';
		}

		case 'ECUC-INTEGER-PARAM-DEF':
		{
			/*[TPS_ECUC_02074] the + sign is optional; numbers beyond 2^53 aren't exact here, our definitions don't need them*/
			const value = parseInteger(text.startsWith('+') ? text.slice(1) : text);

			if (value === undefined)
			{
				return 'an integer parameter needs a whole number (decimal, 0x hex, 0b binary or 0 octal) [TPS_ECUC_03040].';
			}

			const min = parseInteger(childText(definition, 'MIN')) ?? -Infinity;
			const max = parseInteger(childText(definition, 'MAX')) ?? Infinity;

			return ((value < min) || (value > max)) ? `outside the allowed range ${rangeOf(definition)} [TPS_ECUC_02027].` : undefined;
		}

		case 'ECUC-FLOAT-PARAM-DEF':
		{
			if (!FLOAT_TEXT.test(text))
			{
				return 'a float parameter needs a number like 0.01 or 1e-3 (or NaN, INF, -INF) [TPS_ECUC_02028, TPS_ECUC_06034].';
			}

			const value = floatOf(text);
			const min = floatOf(childText(definition, 'MIN') ?? '-INF');
			const max = floatOf(childText(definition, 'MAX') ?? 'INF');

			return ((value < min) || (value > max)) ? `outside the allowed range ${rangeOf(definition)} [TPS_ECUC_02028].` : undefined;
		}

		case 'ECUC-ENUMERATION-PARAM-DEF':
		{
			/*[TPS_ECUC_02036] the literals are the short names of the literal definitions*/
			const literals = childrenOf(findChild(definition, 'LITERALS')).map(shortNameOf);

			return literals.includes(text) ? undefined : `not one of the literals of this enumeration: ${literals.join(', ')} [TPS_ECUC_02035, TPS_ECUC_02036].`;
		}

		case 'ECUC-FUNCTION-NAME-DEF':
		{
			/*[TPS_ECUC_06075] the generated code calls it, so it has to be a C identifier*/
			return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(text) ? undefined : 'a function name has to be a C identifier: a letter or "_" first, then letters, digits or "_" [TPS_ECUC_06075].';
		}

		default:
		{
			/*strings: only the lengths, regular expressions aren't used by our definitions yet*/
			const min = parseInteger(childText(definition, 'MIN-LENGTH')) ?? 0;
			const max = parseInteger(childText(definition, 'MAX-LENGTH')) ?? Infinity;

			return ((text.length < min) || (text.length > max)) ? `${text.length} characters, but the definition allows ${min}..${max === Infinity ? '' : max} (minLength/maxLength) [TPS_ECUC Table 2.21].` : undefined;
		}
	}
}


/******************* References *******************/

/*one reference value: its target must be what the definition points at*/
function checkReference(context: Context, file: ModelFile, value: EcucReferenceValue, definition: XmlElement): void
{
	const name = shortNameOf(definition);
	const valueRef = findChild(value.element, 'VALUE-REF');

	/*[constr_3599] like parameter values, the target is needed at code generation time*/
	if ((valueRef === undefined) || (value.valuePath === undefined))
	{
		context.issues.push(issueAt(file, value.element, 'warning', `${name} has no VALUE-REF yet; it needs a target before code is generated [constr_3599].`));
		return;
	}

	const target = context.model.byPath.get(value.valuePath)?.[0];

	if (target === undefined)
	{
		return;
	}

	const targetDefinition = (target.element.name === 'ECUC-CONTAINER-VALUE') ? childText(target.element, 'DEFINITION-REF') : undefined;

	switch (definition.name)
	{
		case 'ECUC-FOREIGN-REFERENCE-DEF':
		{
			/*[TPS_ECUC_02042] the destination type names the target's element*/
			const type = childText(definition, 'DESTINATION-TYPE');

			const allowed = (type === undefined) ? undefined : (SUBTYPES[type] ?? [type]);

			if ((type !== undefined) && (allowed !== undefined) && !allowed.includes(target.element.name))
			{
				const kinds = (SUBTYPES[type] === undefined) ? '' : `, one of ${allowed.join(', ')}`;

				context.issues.push(issueAt(file, valueRef, 'error', `${name} points at "${value.valuePath}", a <${target.element.name}>, but this foreign reference has to point at a <${type}> (its DESTINATION-TYPE${kinds}) [TPS_ECUC_02042].`));
			}

			break;
		}

		case 'ECUC-CHOICE-REFERENCE-DEF':
		{
			/*[TPS_ECUC_03029] the value picks one of the destinations*/
			const choices = childrenOf(findChild(definition, 'DESTINATION-REFS')).map((element) => textOf(element).trim());

			if ((targetDefinition === undefined) || !choices.includes(targetDefinition))
			{
				context.issues.push(issueAt(file, valueRef, 'error', `${name} points at "${value.valuePath}"${describe(target, targetDefinition)}, but this choice reference has to point at a container of one of: ${choices.map(lastName).join(', ')} [TPS_ECUC_03029, TPS_ECUC_02038].`));
			}

			break;
		}

		default:
		{
			/*[TPS_ECUC_02038] reference and symbolic name reference definitions point at one container definition*/
			const destination = childText(definition, 'DESTINATION-REF');

			if ((destination !== undefined) && (targetDefinition !== destination))
			{
				context.issues.push(issueAt(file, valueRef, 'error', `${name} points at "${value.valuePath}"${describe(target, targetDefinition)}, but it has to point at a ${lastName(destination)} container (its destination ${destination}) [TPS_ECUC_02038, TPS_ECUC_03027].`));
			}

			break;
		}
	}
}


/******************* Helpers *******************/

/*a definition from the user's files first, then from the bundled ones*/
function lookup(context: Context, path: string): ModelEntry | undefined
{
	return context.model.byPath.get(path)?.[0] ?? context.definitions.byPath.get(path)?.[0];
}


/*every module definition we can see, for the "which ones exist" hint*/
function modulePaths(context: Context): Set<string>
{
	const paths = new Set<string>();

	for (const source of [context.model, context.definitions])
	{
		for (const [path, entries] of source.byPath)
		{
			if (entries[0]?.element.name === 'ECUC-MODULE-DEF')
			{
				paths.add(path);
			}
		}
	}

	return paths;
}


/*AUTOSAR float text to a number, INF/-INF/NaN included [TPS_ECUC_06034]*/
function floatOf(text: string): number
{
	return (text === 'INF') ? Infinity : (text === '-INF') ? -Infinity : Number(text);
}


/*"min..max" as written in the definition, for messages*/
function rangeOf(definition: XmlElement): string
{
	return `${childText(definition, 'MIN') ?? '-INF'}..${childText(definition, 'MAX') ?? 'INF'}`;
}


/*", a <X>" or ", a container of Y" so the message says what the target really is*/
function describe(target: ModelEntry, targetDefinition: string | undefined): string
{
	return (targetDefinition !== undefined) ? `, a ${lastName(targetDefinition)} container` : `, a <${target.element.name}>`;
}

