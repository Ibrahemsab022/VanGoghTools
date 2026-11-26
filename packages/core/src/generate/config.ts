/***************************************************************************************************
 * @file:           config.ts
 * @brief:          BSW configuration generator: one pre-compile <Module>_Cfg.h per module configuration
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           17-11-2026
 * Last Update:     05:29 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { findChild } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import { checkBehaviors } from '../model/behavior.js';
import { checkCompositions } from '../model/composition.js';
import { checkEcucValues, findEcucDefinition, loadBundledDefinitions } from '../model/ecuc.js';
import { issueAt, loadModel } from '../model/load.js';
import { checkMappings } from '../model/mapping.js';
import { checkReferences } from '../model/references.js';
import { checkRteConfig } from '../model/rte.js';
import { checkSystem, parseInteger } from '../model/system.js';
import type { ArModel, EcucContainerValue, EcucModuleValues, ModelFile, ModelIssue } from '../model/types.js';
import { childText, lastName, readEcucModuleValues, shortNameOf } from '../model/views.js';
import { canConfigSource } from './can.js';
import { canIfConfigSource } from './canif.js';
import { comConfigSource } from './com.js';
import { ecumCalloutSource, ecumSymbols } from './ecum.js';
import { osConfigSource, osSymbols } from './os.js';
import { pdurConfigSource } from './pdur.js';
import type { ContractResult } from './contract.js';
import { fileHeader } from './templates.js';


/******************* Types *******************/

/*one #define line before formatting: its name, its C value and what the trailing comment says*/
interface Define
{
	name: string;
	value: string;
	note: string;
}


/*what one module's walk finds*/
interface ModuleDefines
{
	values: Define[];
	symbols: Define[];
	issues: ModelIssue[];
}


/******************* Constants *******************/

/*the only variant VanGoghTools writes [constr_3590], where every value is a pre-compile value*/
const PRE_COMPILE = 'VARIANT-PRE-COMPILE';

/*the parameter kinds that have an obvious C constant; enumerations and strings wait for the BSW runtime (X3)*/
const NUMERIC_DEFS: ReadonlySet<string> = new Set(['ECUC-BOOLEAN-PARAM-DEF', 'ECUC-INTEGER-PARAM-DEF', 'ECUC-FLOAT-PARAM-DEF']);

/*what the symbolic names section says about its names*/
const SYMBOLS_INTRO = '/*[TPS_ECUC_02108, SWS_BSW_00200] <Mip>Conf_<container definition>_<container>, for the modules using these handles*/';
const ECUM_SYMBOLS_INTRO = '/*the application mode EcuM_Init starts the OS in (SWS_EcuM Figure 7.4), a name from Os_Cfg.h*/';
const OS_SYMBOLS_INTRO = '/*[SWS_Os_00001, OSEK OS 2.2.3 13.2.5, 13.6.4, 13.7.3] each task, alarm, counter and application mode by its container\'s name,\n  the index of its row in Os_Cfg.c; and the constants of each counter*/';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to generate <Module>_Cfg.h for every module configuration of one package,
 * 								plus ComStack_Cfg.h from EcuC, Det_Externals.h from Det, and Can_Cfg.c, CanIf_Cfg.c, PduR_Cfg.c,
 * 								Com_Cfg.c with SchM_Com.h, Os_Cfg.c and EcuM_Callout_Stubs.c
 * 	Parameters:                 - inputs: every .arxml of the project
 * 								- packagePath: the package with one ECU's module configurations, e.g. /SensorEcu_Bsw
 * 								- version: the tool version, written into each file's header
 * 	Returns:                    - ContractResult: the files sorted by name, or the issues that prevent them
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, the caller writes the files
 * 	Post Conditions:            The same input gives byte-identical files (rule 11)
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation for an unknown package, or one without module configurations
 */
export function generateConfig(inputs: readonly { name: string; text: string }[], packagePath: string, version: string): ContractResult
{
	const { model, issues: loadIssues } = loadModel(inputs);
	const modules = packageModules(model, packagePath);
	const errors = generationErrors(model, loadIssues, modules);

	if (errors.length > 0)
	{
		return { files: [], issues: errors };
	}

	const issues: ModelIssue[] = [];
	const files = new Map<string, string>();

	for (const module of modules)
	{
		const file = model.byPath.get(module.path)?.[0]?.file;
		const mip = lastName(module.definitionPath ?? '');
		const name = `${mip}_Cfg.h`;

		if (file === undefined)
		{
			continue;
		}

		/*[TPS_ECUC_02108] only values of effective configuration class PreCompile become #defines*/
		if (childText(module.element, 'IMPLEMENTATION-CONFIG-VARIANT') !== PRE_COMPILE)
		{
			issues.push(issueAt(file, module.element, 'error', `"${module.path}" is ${childText(module.element, 'IMPLEMENTATION-CONFIG-VARIANT') ?? 'without an IMPLEMENTATION-CONFIG-VARIANT'}, but VanGoghTools only generates pre-compile configurations: values become #defines in ${name} only when they're PreCompile [TPS_ECUC_02108]. Set it to ${PRE_COMPILE} (what "vgt config add" writes).`));
			continue;
		}

		/*[SWS_BSW_00249] two configurations of one module would both be <Mip>_Cfg.h, with the same include guard*/
		if (files.has(name))
		{
			issues.push(issueAt(file, module.element, 'error', `"${module.path}" is a second configuration of ${mip} in ${packagePath}, and both would be generated as ${name} with the same include guard, which must be unique [SWS_BSW_00249]. Keep one ${mip} configuration per ECU package.`));
			continue;
		}

		const found = moduleDefines(model, module, file);

		/*[OSEK OS 2.2.3 13.2.5] an OS object is named like its container, and that name is its index*/
		if (mip === 'Os')
		{
			found.symbols.push(...osSymbols(module));
			found.symbols.sort((a, b) => ((a.name < b.name) ? -1 : 1));
		}

		/*[SWS_EcuM_02411] StartOS(ECUM_DEFAULT_APP_MODE)*/
		if (mip === 'EcuM')
		{
			found.symbols.push(...ecumSymbols(module));
		}

		issues.push(...found.issues);
		files.set(name, headerText(name, module.path, found, version, (mip === 'Os') ? OS_SYMBOLS_INTRO : (mip === 'EcuM') ? ECUM_SYMBOLS_INTRO : SYMBOLS_INTRO));

		/*[SWS_Comtype_00015, SWS_Comtype_00030] the ECU's PduIdType and PduLengthType come from EcuC's Pdu collection*/
		const idType = valuesOf(module, 'PduIdTypeEnum')[0];
		const lengthType = valuesOf(module, 'PduLengthTypeEnum')[0];

		if ((mip === 'EcuC') && (idType !== undefined) && (lengthType !== undefined))
		{
			files.set('ComStack_Cfg.h', comStackCfgText(idType, lengthType, version));
		}

		/*[SWS_Det_00181, SWS_Det_00184, SWS_Det_00187] the prototypes of the configured hooks, which Det.c includes*/
		if (mip === 'Det')
		{
			files.set('Det_Externals.h', detExternalsText(module, version));
		}

		/*SWS_BSWGeneral Table 5.1: Com's tables go into Com_Cfg.c, its main functions into SchM_Com.h [SWS_Com_00398, 00399]*/
		if (mip === 'Com')
		{
			const com = comConfigSource(module, modules, file, version);

			issues.push(...com.issues);
			com.files.forEach((item) => { files.set(item.name, item.text); });
		}

		/*[SWS_EcuM_02990] the init list callouts and the startup task go into EcuM_Callout_Stubs.c*/
		if (mip === 'EcuM')
		{
			const callouts = ecumCalloutSource(module, modules, file, version);

			issues.push(...callouts.issues);

			if (callouts.text !== undefined)
			{
				files.set('EcuM_Callout_Stubs.c', callouts.text);
			}
		}

		/*SWS_BSWGeneral Table 5.1: the tables of Can, CanIf, PduR and Os go into their pre-compile configuration sources*/
		if ((mip === 'Can') || (mip === 'CanIf') || (mip === 'PduR') || (mip === 'Os'))
		{
			const tables = (mip === 'Can') ? canConfigSource(module, file, version) : (mip === 'CanIf') ? canIfConfigSource(module, modules, file, version) : (mip === 'PduR') ? pdurConfigSource(module, modules, file, version) : osConfigSource(module, file, version);

			issues.push(...tables.issues);

			if (tables.text !== undefined)
			{
				files.set(`${mip}_Cfg.c`, tables.text);
			}
		}
	}

	if (issues.length > 0)
	{
		return { files: [], issues };
	}

	/*sorted by plain code units, so the order never depends on the locale*/
	return { files: [...files].map(([name, text]) => ({ name, text })).sort((a, b) => ((a.name < b.name) ? -1 : 1)), issues: [] };
}


/**
 * 	Description:                This Function is used to find the module configurations of one package, for the generators
 * 	Parameters:                 - model: the loaded model
 * 								- packagePath: the package with one ECU's module configurations, e.g. /SensorEcu_Bsw
 * 	Returns:                    - EcucModuleValues[]: the module configurations directly in that package
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            At least one
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation for an unknown package, or one without module configurations
 */
export function packageModules(model: ArModel, packagePath: string): EcucModuleValues[]
{
	if (model.byPath.get(packagePath)?.[0]?.element.name !== 'AR-PACKAGE')
	{
		throw new Error(`"${packagePath}" isn't a package of this folder. Give the package that holds the ECU's module configurations, e.g. /SensorEcu_Bsw (what "vgt config derive" writes).`);
	}

	const modules = readEcucModuleValues(model).filter((module) => module.path === `${packagePath}/${module.shortName}`);

	if (modules.length === 0)
	{
		throw new Error(`"${packagePath}" has no ECUC-MODULE-CONFIGURATION-VALUES, so there's nothing to generate. Add one with "vgt config add" or "vgt config derive".`);
	}

	return modules;
}


/**
 * 	Description:                This Function is used to collect what stops code generation: every error of the model,
 * 								and in the package's own files also the missing values and mappings
 * 	Parameters:                 - model: the loaded model, loadIssues: what loadModel() reported
 * 								- modules: the package's module configurations (packageModules())
 * 	Returns:                    - ModelIssue[]: errors only
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function generationErrors(model: ArModel, loadIssues: readonly ModelIssue[], modules: readonly EcucModuleValues[]): ModelIssue[]
{
	/*[constr_3594, constr_3595, constr_3599, TPS_ECUC_06010, SWS_Rte_02254, SWS_Rte_01292] a missing value or mapping is
	  fine while editing, not now: in this package's files it's an error*/
	const ourFiles = new Set(modules.map((module) => model.byPath.get(module.path)?.[0]?.file.name));
	const ecucIssues = [...checkEcucValues(model, loadBundledDefinitions()), ...checkRteConfig(model)].map((issue) => (ourFiles.has(issue.file) ? { ...issue, severity: 'error' as const } : issue));

	return [...loadIssues, ...checkReferences(model), ...checkBehaviors(model), ...checkCompositions(model), ...checkSystem(model), ...checkMappings(model), ...ecucIssues].filter((issue) => issue.severity === 'error');
}


/******************* Walk *******************/

/**
 * 	Description:                This Function is used to collect the #defines of one module configuration
 * 	Parameters:                 - model: the loaded model (definitions come from it first, then ours)
 * 								- module: the module configuration
 * 								- file: the file it's in, for the issues
 * 	Returns:                    - ModuleDefines: the module-wide values, the symbolic names, and values C can't express
 * 	Preconditions:              - checkEcucValues found no errors, so every DEFINITION-REF resolves
 * 	Side effects:               No side effects
 * 	Post Conditions:            Both lists sorted by macro name
 * 	Synch/Asynch:               Synch.
 */
function moduleDefines(model: ArModel, module: EcucModuleValues, file: ModelFile): ModuleDefines
{
	const mip = lastName(module.definitionPath ?? '');
	const found: ModuleDefines = { values: [], symbols: [], issues: [] };

	/*module-wide means every container on the way down occurs at most once (upperMultiplicity 1)*/
	const walk = (container: EcucContainerValue, moduleWide: boolean): void =>
	{
		const definition = findEcucDefinition(model, container.definitionPath ?? '');
		const once = moduleWide && (definition !== undefined) && (childText(definition.element, 'UPPER-MULTIPLICITY') === '1') && (childText(definition.element, 'UPPER-MULTIPLICITY-INFINITE') !== 'true');
		const ids = (definition === undefined) ? new Map<string, string>() : idComments(findChild(definition.element, 'PARAMETERS'));

		for (const parameter of container.parameters)
		{
			const parameterDefinition = findEcucDefinition(model, parameter.definitionPath ?? '')?.element;
			const name = lastName(parameter.definitionPath ?? '');
			const id = ids.get(name);
			const symbolic = (parameterDefinition !== undefined) && (childText(parameterDefinition, 'SYMBOLIC-NAME-VALUE') === 'true');

			/*a function list becomes one comma separated macro, in configuration order (Det calls its hooks in that order [SWS_Det_00018])*/
			if ((parameterDefinition?.name === 'ECUC-FUNCTION-NAME-DEF') && once && (parameter.value !== undefined))
			{
				const list = found.values.find((define) => define.name === name);

				if (list === undefined)
				{
					found.values.push({ name, value: parameter.value, note: (id === undefined) ? '' : `[${id}]` });
				}

				else
				{
					list.value = `${list.value}, ${parameter.value}`;
				}

				continue;
			}

			if ((parameterDefinition === undefined) || (parameter.value === undefined) || !NUMERIC_DEFS.has(parameterDefinition.name) || (!symbolic && !once))
			{
				continue;
			}

			const value = cValue(parameterDefinition.name, parameter.value);

			if (value === undefined)
			{
				found.issues.push(issueAt(file, parameter.element, 'error', `${name} = ${parameter.value} can't be written as a C constant in ${mip}_Cfg.h, C has no literal for INF or NaN [TPS_ECUC_06034]. Give it a finite value.`));
				continue;
			}

			/*[TPS_ECUC_02108, SWS_BSW_00200] <Mip>Conf_<container definition>_<container value>*/
			if (symbolic)
			{
				found.symbols.push({ name: `${mip}Conf_${lastName(container.definitionPath ?? '')}_${container.shortName}`, value, note: (id === undefined) ? name : `[${id}] ${name}` });
			}

			/*[SWS_BSW_00126] the camel case name <Ma><Pn> is the parameter's own short name*/
			else
			{
				found.values.push({ name, value, note: (id === undefined) ? '' : `[${id}]` });
			}
		}

		for (const sub of container.subContainers)
		{
			walk(sub, once);
		}
	};

	for (const container of module.containers)
	{
		walk(container, true);
	}

	const byName = (a: Define, b: Define): number => ((a.name < b.name) ? -1 : 1);
	found.values.sort(byName);
	found.symbols.sort(byName);

	return found;
}


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to turn an ECUC value into a C constant
 * 	Parameters:                 - definitionTag: ECUC-BOOLEAN-PARAM-DEF, ECUC-INTEGER-PARAM-DEF or ECUC-FLOAT-PARAM-DEF
 * 								- text: the value as written in the ARXML (already checked by checkEcucValues)
 * 	Returns:                    - string, or undefined for INF and NaN
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Negative numbers in parentheses, so a macro never changes the expression around it
 * 	Synch/Asynch:               Synch.
 */
function cValue(definitionTag: string, text: string): string | undefined
{
	switch (definitionTag)
	{
		case 'ECUC-BOOLEAN-PARAM-DEF':
		{
			/*[TPS_ECUC_02127] 1 and 0 stand for true and false; STD_ON/STD_OFF come from Std_Types.h [SWS_Std_00010]*/
			return ((text === 'true') || (text === '1')) ? 'STD_ON' : 'STD_OFF';
		}

		case 'ECUC-INTEGER-PARAM-DEF':
		{
			/*hex, binary or octal input written in decimal; unsigned ones get the u suffix (MISRA C:2012 rule 7.2)*/
			const value = parseInteger(text.startsWith('+') ? text.slice(1) : text) ?? 0;

			return (value < 0) ? `(${value})` : `${value}u`;
		}

		default:
		{
			const value = Number(text);

			if (!Number.isFinite(value))
			{
				return undefined;
			}

			/*a whole number still has to read as a floating constant in C, 2 becomes 2.0*/
			const written = /^-?[0-9]+$/.test(String(value)) ? `${value}.0` : String(value);

			return (value < 0) ? `(${written})` : written;
		}
	}
}


/*the <!-- [ECUC_X_n] --> comment right before each definition in a wrapper, by short name (how defs/R22-11 cites IDs)*/
function idComments(wrapper: XmlElement | undefined): Map<string, string>
{
	const ids = new Map<string, string>();
	let comment: string | undefined;

	for (const node of wrapper?.children ?? [])
	{
		if (node.kind === 'comment')
		{
			comment = /^<!-- \[(ECUC_[A-Za-z]+_\d+)\] -->$/.exec(node.raw)?.[1];
		}

		else if (node.kind === 'element')
		{
			if (comment !== undefined)
			{
				ids.set(shortNameOf(node), comment);
			}

			comment = undefined;
		}
	}

	return ids;
}


/*the values of one parameter anywhere in a module configuration, in document order*/
function valuesOf(module: EcucModuleValues, parameterName: string): string[]
{
	const walk = (container: EcucContainerValue): string[] => [
		...container.parameters.flatMap((parameter) => (((lastName(parameter.definitionPath ?? '') === parameterName) && (parameter.value !== undefined)) ? [parameter.value] : [])),
		...container.subContainers.flatMap(walk),
	];

	return module.containers.flatMap(walk);
}


/*ComStack_Cfg.h: the two ECU dependent ComStack types, UINT8 becomes uint8 and so on*/
function comStackCfgText(idType: string, lengthType: string, version: string): string
{
	return `${fileHeader('ComStack_Cfg.h', version)}/*[SWS_BSW_00249] protected against multiple inclusion*/
#ifndef COMSTACK_CFG_H
#define COMSTACK_CFG_H


/******************* Includes *******************/

/*uint8, uint16 and uint32*/
#include "Std_Types.h"


/******************* Types *******************/

/*[SWS_COMTYPE_00005, SWS_Comtype_00030] PduIdTypeEnum = ${idType} [ECUC_EcuC_00041]*/
typedef ${idType.toLowerCase()} PduIdType;

/*[SWS_COMTYPE_00008, SWS_Comtype_00030] PduLengthTypeEnum = ${lengthType} [ECUC_EcuC_00042]*/
typedef ${lengthType.toLowerCase()} PduLengthType;


#endif /* COMSTACK_CFG_H */
`;
}


/*Det_Externals.h: one prototype per configured hook, with the signature the SWS gives each list; a function in two lists is declared once*/
function detExternalsText(module: EcucModuleValues, version: string): string
{
	const lists = [
		{ parameter: 'DetErrorHook', ids: 'SWS_Det_00181, ECUC_Det_00005', last: 'ErrorId' },
		{ parameter: 'DetReportRuntimeErrorCallout', ids: 'SWS_Det_00184, ECUC_Det_00010', last: 'ErrorId' },
		{ parameter: 'DetReportTransientFaultCallout', ids: 'SWS_Det_00187, ECUC_Det_00011', last: 'FaultId' },
	];
	const declared = new Set<string>();
	const blocks: string[] = [];

	for (const list of lists)
	{
		const lines: string[] = [];

		for (const name of valuesOf(module, list.parameter))
		{
			if (!declared.has(name))
			{
				declared.add(name);
				lines.push(`Std_ReturnType ${name}(uint16 ModuleId, uint8 InstanceId, uint8 ApiId, uint8 ${list.last});`);
			}
		}

		if (lines.length > 0)
		{
			blocks.push([`/*[${list.ids}] ${list.parameter}*/`, ...lines].join('\n'));
		}
	}

	return `${fileHeader('Det_Externals.h', version)}/*[SWS_BSW_00249] protected against multiple inclusion*/
#ifndef DET_EXTERNALS_H
#define DET_EXTERNALS_H


/******************* Includes *******************/

/*Std_ReturnType, uint8 and uint16*/
#include "Std_Types.h"


/******************* Function Prototypes *******************/

${(blocks.length === 0) ? '/*none, no hook is configured in DetNotification*/' : blocks.join('\n\n')}


#endif /* DET_EXTERNALS_H */
`;
}


/*one section of #define lines, "none" when it's empty*/
function section(title: string, intro: string, defines: readonly Define[]): string
{
	const lines = defines.map((define) => `#define ${define.name} ${define.value}${(define.note === '') ? '' : ` /* ${define.note} */`}`);

	return `/******************* ${title} *******************/\n\n${(lines.length === 0) ? '/*none in this configuration*/' : [intro, ...lines].join('\n')}\n`;
}


/*the whole header: guard, Std_Types.h, the module-wide values, the symbolic names introduced by symbolsIntro*/
function headerText(name: string, modulePath: string, found: ModuleDefines, version: string, symbolsIntro: string): string
{
	const guard = name.replace('.', '_').toUpperCase();

	return `${fileHeader(name, version)}/*[SWS_BSW_00249] protected against multiple inclusion*/
#ifndef ${guard}
#define ${guard}


/******************* Includes *******************/

/*STD_ON and STD_OFF [SWS_Std_00010]*/
#include "Std_Types.h"


${section('Pre-compile values', `/*[SWS_BSW_00183, SWS_BSW_00126] the module-wide values of ${modulePath}, named like their parameter*/`, found.values)}

${section('Symbolic names', symbolsIntro, found.symbols)}

#endif /* ${guard} */
`;
}
