/***************************************************************************************************
 * @file:           contract.ts
 * @brief:          RTE contract-phase generator: the headers a SWC's C code compiles against
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     12:52 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import type { XmlElement } from '../xml/types.js';
import { checkBehaviors, readInternalBehaviors } from '../model/behavior.js';
import { checkCompositions } from '../model/composition.js';
import { issueAt, loadModel } from '../model/load.js';
import { checkMappings } from '../model/mapping.js';
import { checkReferences } from '../model/references.js';
import { checkSystem } from '../model/system.js';
import type { ArModel, ImplementationDataType, ModelFile, ModelIssue, RteEvent, RunnableEntity, SwComponentType, VariableAccess } from '../model/types.js';
import { readImplementationDataTypes, readSenderReceiverInterfaces, readSwComponentTypes } from '../model/views.js';
import { dataHandleTypeHeader, fileHeader, platformTypesHeader, rteHeader, stdTypesHeader } from './templates.js';


/******************* Types *******************/

/** One generated file, name relative to the output folder */
export interface GeneratedFile
{
	name: string;
	text: string;
}


/** The files, or why there are none: the model has errors, or uses something we can't generate yet */
export interface ContractResult
{
	files: GeneratedFile[];
	issues: ModelIssue[];
}


/** One RTE API of a component: which call, on which port data, with which C type */
export interface Api
{
	kind: 'Write' | 'Read';
	port: string;
	data: string;
	type: string;
}


/** One RTE API a component's C code may call, for an editor: the name, the prototype and the doc block fields */
export interface RteApiInfo
{
	name: string;
	prototype: string;
	doc: string[];
}


/** A component's RTE APIs sorted by name, or the issues that prevent them */
export interface RteApisResult
{
	apis: RteApiInfo[];
	issues: ModelIssue[];
}


/** Where a generator reports what it can't generate */
export type Report = (file: ModelFile | undefined, element: XmlElement, message: string) => void;


/** A component's explicit RTE APIs (sorted by name) and the runnables an RTE event starts */
export interface ComponentApis
{
	apis: Api[];
	runnables: { runnable: RunnableEntity; events: RteEvent[]; calls: string[] }[];
}


/******************* Constants *******************/

/*these names already come from Platform_Types.h, a VALUE data type named like one needs no typedef*/
const PLATFORM_TYPE_NAMES: ReadonlySet<string> = new Set([
	'boolean', 'uint8', 'uint16', 'uint32', 'uint64', 'sint8', 'sint16', 'sint32', 'sint64', 'float32', 'float64',
]);

/*[SWS_Rte_01000] no application header for these; compositions have no code at all [TPS_SWCT_01097]*/
const NO_HEADER_KINDS: ReadonlySet<string> = new Set(['COMPOSITION-SW-COMPONENT-TYPE', 'PARAMETER-SW-COMPONENT-TYPE', 'NV-BLOCK-SW-COMPONENT-TYPE']);

/*the swAddrMethod name of runnable code [SWS_Rte_07194]; we don't model SwAddrMethods, so every runnable is CODE*/
const CODE_SECTION = 'CODE';

/*the doc block lines, aligned like in every hand-written file*/
export const DOC_OPEN = '/**************************************************************************************************************';
export const DOC_CLOSE = ' *************************************************************************************************************/';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to generate the RTE contract-phase headers of a model
 * 	Parameters:                 - inputs: every .arxml of the project
 * 								- version: the tool version, written into each file's header
 * 	Returns:                    - ContractResult: the files sorted by name, or the issues that prevent them
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, the caller writes the files
 * 	Post Conditions:            The same input gives byte-identical files (rule 11)
 * 	Synch/Asynch:               Synch.
 */
export function generateContract(inputs: readonly { name: string; text: string }[], version: string): ContractResult
{
	const { model, issues: loadIssues } = loadModel(inputs);

	/*headers of a broken model would only move the problem into the C compiler*/
	const errors = [...loadIssues, ...checkReferences(model), ...checkBehaviors(model), ...checkCompositions(model), ...checkSystem(model), ...checkMappings(model)].filter((issue) => issue.severity === 'error');

	if (errors.length > 0)
	{
		return { files: [], issues: errors };
	}

	const issues: ModelIssue[] = [];
	const report: Report = (file, element, message) =>
	{
		if (file !== undefined)
		{
			issues.push(issueAt(file, element, 'error', message));
		}
	};

	const files: GeneratedFile[] = [
		{ name: 'Std_Types.h', text: stdTypesHeader(version) },
		{ name: 'Platform_Types.h', text: platformTypesHeader(version) },
		{ name: 'Rte.h', text: rteHeader(version) },
		{ name: 'Rte_Type.h', text: rteTypeHeader(typeDefinitions(model, report), version) },
		{ name: 'Rte_DataHandleType.h', text: dataHandleTypeHeader(version) },
	];

	for (const swc of readSwComponentTypes(model).filter((item) => !NO_HEADER_KINDS.has(item.kind)))
	{
		files.push(...componentFiles(model, swc, report, version));
	}

	if (issues.length > 0)
	{
		return { files: [], issues };
	}

	/*sorted by plain code units, so the order never depends on the locale*/
	return { files: files.sort((a, b) => ((a.name < b.name) ? -1 : 1)), issues: [] };
}


/**
 * 	Description:                This Function is used to list the RTE APIs one component may call, the same ones its
 * 								contract header Rte_<Swc>.h defines, for editor completion and "vgt rte apis"
 * 	Parameters:                 - inputs: every .arxml of the project
 * 								- swcName: the short name of an atomic SWC type, e.g. InteriorLight
 * 	Returns:                    - RteApisResult: the APIs sorted by name, or the issues generateContract would stop on
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     When there's no such SWC type, or it's one without code (a composition)
 */
export function readRteApis(inputs: readonly { name: string; text: string }[], swcName: string): RteApisResult
{
	const { model, issues: loadIssues } = loadModel(inputs);

	/*the same checks as generateContract, a broken model has no reliable APIs*/
	const errors = [...loadIssues, ...checkReferences(model), ...checkBehaviors(model), ...checkCompositions(model), ...checkSystem(model), ...checkMappings(model)].filter((issue) => issue.severity === 'error');

	if (errors.length > 0)
	{
		return { apis: [], issues: errors };
	}

	const swcs = readSwComponentTypes(model);
	const named = swcs.filter((item) => item.shortName === swcName);

	/*a composition may share its name with the SWC it holds (interior-light does), the one with code wins*/
	const swc = named.find((item) => !NO_HEADER_KINDS.has(item.kind));

	if (named.length === 0)
	{
		throw new Error(`There's no SWC type called "${swcName}" in this model, the component types are: ${[...new Set(swcs.map((item) => item.shortName))].join(', ') || '(none)'}. The file name of a SWC's code is <Swc>.c, with the SWC type's short name [SWS_Rte_01003].`);
	}

	if (swc === undefined)
	{
		throw new Error(`"${swcName}" is a ${named[0]?.kind ?? ''}, which has no code of its own and so no RTE API [TPS_SWCT_01097, SWS_Rte_01000]. Only the atomic SWCs inside it call the RTE.`);
	}

	const issues: ModelIssue[] = [];
	const report: Report = (file, element, message) =>
	{
		if (file !== undefined)
		{
			issues.push(issueAt(file, element, 'error', message));
		}
	};

	const { apis } = componentApis(model, swc, report);

	return {
		apis: apis.map((api) => ({ name: apiName(api), prototype: `Std_ReturnType ${apiName(api)}(${apiParameter(api)})`, doc: apiDoc(api) })),
		issues,
	};
}


/******************* Data types *******************/

/**
 * 	Description:                This Function is used to turn the model's implementation data types into typedefs
 * 	Parameters:                 - model: the loaded model
 * 								- report: where unsupported data types go
 * 	Returns:                    - string[]: one typedef per TYPE_REFERENCE type, each after the type it redefines
 * 	Preconditions:              - None
 * 	Side effects:               May report issues
 * 	Post Conditions:            Platform-named VALUE types give no typedef, Platform_Types.h has them
 * 	Synch/Asynch:               Synch.
 */
function typeDefinitions(model: ArModel, report: Report): string[]
{
	const types = readImplementationDataTypes(model).sort((a, b) => ((a.path < b.path) ? -1 : 1));
	const byPath = new Map(types.map((type) => [type.path, type]));
	const emitted = new Map<string, string>();
	const done = new Map<string, boolean>();
	const lines: string[] = [];

	/*depth-first so a redefined type always comes before the one redefining it; false = unsupported*/
	const visit = (type: ImplementationDataType, stack: readonly string[]): boolean =>
	{
		/*a type is reached as a root and again through the ones redefining it, decide (and report) once*/
		const known = done.get(type.path);

		if (known !== undefined)
		{
			return known;
		}

		const ok = decide(type, stack);
		done.set(type.path, ok);

		return ok;
	};

	const decide = (type: ImplementationDataType, stack: readonly string[]): boolean =>
	{
		const file = model.byPath.get(type.path)?.[0]?.file;

		if ((type.category === 'VALUE') && PLATFORM_TYPE_NAMES.has(type.shortName))
		{
			return true;
		}

		if (type.category !== 'TYPE_REFERENCE')
		{
			report(file, type.element, `"${type.path}" has CATEGORY ${type.category ?? '(none)'}, and VanGoghTools can only generate C types for data types named like a platform type (${[...PLATFORM_TYPE_NAMES].join(', ')}) or for TYPE_REFERENCE types ("vgt datatype new ... --type-of"). Base types, arrays and structures come later [SWS_Rte_07104, SWS_Rte_07109].`);
			return false;
		}

		const target = (type.typeReferencePath === undefined) ? undefined : byPath.get(type.typeReferencePath);

		if (target === undefined)
		{
			report(file, type.element, `"${type.path}" is a TYPE_REFERENCE but doesn't say which data type it redefines: it needs SW-DATA-DEF-PROPS with an IMPLEMENTATION-DATA-TYPE-REF [TPS_SWCT_01442].`);
			return false;
		}

		if (stack.includes(target.path))
		{
			report(file, type.element, `"${type.path}" ends up redefining itself (${[...stack, type.path].join(' → ')}), C can't express that typedef [SWS_Rte_07109].`);
			return false;
		}

		if (!visit(target, [...stack, type.path]))
		{
			return false;
		}

		const before = emitted.get(type.shortName);

		/*[SWS_Rte_07167] the same typedef only once, [SWS_Rte_06719] the same name for two different types is rejected*/
		if ((before !== undefined) && (before !== target.shortName))
		{
			report(file, type.element, `"${type.shortName}" is defined twice as different C types (typedef of ${before} and of ${target.shortName}). Data types with the same short name must mean the same type in C [SWS_Rte_06719].`);
			return false;
		}

		if (before === undefined)
		{
			emitted.set(type.shortName, target.shortName);
			lines.push(`typedef ${target.shortName} ${type.shortName};`);
		}

		return true;
	};

	for (const type of types)
	{
		visit(type, []);
	}

	return lines;
}


/*Rte_Type.h: Rte.h plus the typedefs*/
function rteTypeHeader(typedefs: readonly string[], version: string): string
{
	const body = (typedefs.length === 0) ? ['/*none, every data type of this model is a platform type*/'] : typedefs;

	return fileHeader('Rte_Type.h', version) + [
		'/*[SWS_Rte_01161] the RTE types header file*/',
		'#ifndef RTE_TYPE_H',
		'#define RTE_TYPE_H',
		'',
		'',
		'/******************* Includes *******************/',
		'',
		'/*[SWS_Rte_01163]*/',
		'#include "Rte.h"',
		'',
		'',
		'/******************* Implementation data types *******************/',
		'',
		'/*[SWS_Rte_02648, SWS_Rte_07109] one typedef per TYPE_REFERENCE data type, after the type it redefines.',
		'  Data types named like a platform type (uint8, uint16, ...) already come from Platform_Types.h*/',
		...body,
		'',
		'',
		'#endif /* RTE_TYPE_H */',
		'',
	].join('\n');
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to generate one atomic SWC's three headers
 * 	Parameters:                 - model: the loaded model, swc: the component
 * 								- report: where unsupported accesses go, version: the tool version
 * 	Returns:                    - GeneratedFile[]: Rte_<cts>_Type.h, Rte_<cts>.h, <cts>_MemMap.h
 * 	Preconditions:              - The model passed the checks
 * 	Side effects:               May report issues
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function componentFiles(model: ArModel, swc: SwComponentType, report: Report, version: string): GeneratedFile[]
{
	/*[SWS_Rte_06715] the component type symbol: the short name, we don't model SymbolProps*/
	const cts = swc.shortName;
	const { apis, runnables } = componentApis(model, swc, report);

	return [
		{ name: `Rte_${cts}_Type.h`, text: applicationTypesHeader(cts, version) },
		{ name: `Rte_${cts}.h`, text: applicationHeader(swc, apis, runnables, version) },
		{ name: `${swc.shortName}_MemMap.h`, text: memMapHeader(swc.shortName, version) },
	];
}


/**
 * 	Description:                This Function is used to collect a component's explicit RTE APIs and its event-started runnables,
 * 								the same list the contract headers declare and Rte.c implements
 * 	Parameters:                 - model: the loaded model, swc: the component
 * 								- report: where unsupported accesses go
 * 	Returns:                    - ComponentApis: the APIs sorted by name, the runnables in model order
 * 	Preconditions:              - The model passed the checks
 * 	Side effects:               May report issues
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function componentApis(model: ArModel, swc: SwComponentType, report: Report): ComponentApis
{
	const file = model.byPath.get(swc.path)?.[0]?.file;
	const behaviors = readInternalBehaviors(model).filter((behavior) => behavior.swcPath === swc.path);
	const apis = new Map<string, Api>();
	const runnables: { runnable: RunnableEntity; events: RteEvent[]; calls: string[] }[] = [];

	for (const behavior of behaviors)
	{
		for (const runnable of behavior.runnables)
		{
			const calls: string[] = [];

			for (const access of runnable.dataSendPoints)
			{
				calls.push(addApi(apis, 'Write', access, swc, model, file, report));
			}

			for (const access of runnable.dataReceivePointsByArgument)
			{
				calls.push(addApi(apis, 'Read', access, swc, model, file, report));
			}

			for (const access of [...runnable.dataReadAccesses, ...runnable.dataWriteAccesses, ...runnable.dataReceivePointsByValue])
			{
				report(file, access.element, `"${access.shortName}" of "${runnable.shortName}" is an implicit or by-value access, and VanGoghTools only generates the explicit Rte_Write (--sends) and Rte_Read (--receives) APIs so far.`);
			}

			/*[SWS_Rte_01132] a prototype only for runnables an RTE event starts*/
			const events = behavior.events.filter((event) => event.startOnEventPath === runnable.path);

			if (events.length > 0)
			{
				runnables.push({ runnable, events, calls: calls.filter((call) => call !== '') });
			}
		}
	}

	return { apis: [...apis.values()].sort((a, b) => ((apiName(a) < apiName(b)) ? -1 : 1)), runnables };
}


/*resolves one explicit access to port, data element and C type; returns the API name the runnable calls ('' if it can't)*/
function addApi(apis: Map<string, Api>, kind: Api['kind'], access: VariableAccess, swc: SwComponentType, model: ArModel, file: ModelFile | undefined, report: Report): string
{
	const port = swc.ports.find((candidate) => candidate.path === access.portPath);
	const data = readSenderReceiverInterfaces(model).find((candidate) => candidate.path === port?.interfacePath)?.dataElements.find((candidate) => candidate.path === access.dataElementPath);
	const type = (data?.typePath === undefined) ? undefined : readImplementationDataTypes(model).find((candidate) => candidate.path === data.typePath);

	/*the checks already explain a wrong port or data element, a missing TYPE-TREF is the only new case here*/
	if ((port === undefined) || (data === undefined))
	{
		return '';
	}

	if (type === undefined)
	{
		report(file, access.element, `data element "${data.path}" has no data type (TYPE-TREF), so the RTE API for "${access.shortName}" has no C type to pass [SWS_Rte_07069].`);
		return '';
	}

	/*[SWS_Rte_06716] the C name of a data type is its short name*/
	const api: Api = { kind, port: port.shortName, data: data.shortName, type: type.shortName };
	apis.set(apiName(api), api);

	return apiName(api);
}


/** The name the component calls, e.g. Rte_Write_SpeedOut_Speed */
export function apiName(api: Api): string
{
	return `Rte_${api.kind}_${api.port}_${api.data}`;
}


/******************* Headers *******************/

/*Rte_<cts>_Type.h: the application types header file*/
function applicationTypesHeader(cts: string, version: string): string
{
	return fileHeader(`Rte_${cts}_Type.h`, version) + [
		'/*[SWS_Rte_07122, SWS_Rte_07678] the application types header file of this component*/',
		`#ifndef RTE_${cts}_TYPE_H`,
		`#define RTE_${cts}_TYPE_H`,
		'',
		'',
		'/******************* Includes *******************/',
		'',
		'/*[SWS_Rte_07127]*/',
		'#include "Rte_Type.h"',
		'',
		'/*[SWS_Rte_07125]*/',
		'#ifdef __cplusplus',
		'extern "C" {',
		'#endif /* __cplusplus */',
		'',
		'',
		'/******************* Constants *******************/',
		'',
		'/*the constants and limits of the data types this component uses go here [SWS_Rte_03809], none are modeled yet*/',
		'',
		'',
		'/*[SWS_Rte_07126]*/',
		'#ifdef __cplusplus',
		'} /* extern "C" */',
		'#endif /* __cplusplus */',
		'',
		`#endif /* !RTE_${cts}_TYPE_H */`,
		'',
	].join('\n');
}


/**
 * 	Description:                This Function is used to build the application header file Rte_<cts>.h
 * 	Parameters:                 - swc: the component, apis: its RTE APIs sorted by name
 * 								- runnables: the event-started runnables with their events and calls
 * 								- version: the tool version
 * 	Returns:                    - string: the file
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Only declarations and macros, nothing that creates objects [SWS_Rte_03786]
 * 	Synch/Asynch:               Synch.
 */
function applicationHeader(swc: SwComponentType, apis: readonly Api[], runnables: readonly { runnable: RunnableEntity; events: RteEvent[]; calls: string[] }[], version: string): string
{
	const cts = swc.shortName;
	const lines = [
		`/*[SWS_Rte_01003, SWS_Rte_01004] the application header file of ${cts}, only what this component uses.`,
		'  [SWS_Rte_01006] a C file may include one application header only*/',
		'#ifdef RTE_APPLICATION_HEADER_FILE',
		'#error Multiple application header files included.',
		'#endif /* RTE_APPLICATION_HEADER_FILE */',
		'#define RTE_APPLICATION_HEADER_FILE',
		'',
		'',
		'/******************* Includes *******************/',
		'',
		'/*[SWS_Rte_07131] this component\'s types*/',
		`#include "Rte_${cts}_Type.h"`,
		'',
		'/*[SWS_Rte_07924]*/',
		'#include "Rte_DataHandleType.h"',
		'',
		'/*[SWS_Rte_03709]*/',
		'#ifdef __cplusplus',
		'extern "C" {',
		'#endif /* __cplusplus */',
		'',
		'',
		'/******************* RTE APIs *******************/',
		'',
	];

	if (apis.length === 0)
	{
		lines.push('/*none, no runnable of this component sends or receives data*/', '');
	}

	for (const api of apis)
	{
		lines.push(...apiDeclaration(cts, api), '');
	}

	lines.push('', '/******************* Runnables *******************/', '');

	for (const { runnable, events, calls } of runnables)
	{
		lines.push(...runnableDeclaration(cts, runnable, events, calls), '');
	}

	lines.push(
		'',
		'/*[SWS_Rte_03710]*/',
		'#ifdef __cplusplus',
		'} /* extern "C" */',
		'#endif /* __cplusplus */',
		'',
	);

	return fileHeader(`Rte_${cts}.h`, version) + lines.join('\n');
}


/*doc block, prototype of the generated function and the mapping macro of one API*/
function apiDeclaration(cts: string, api: Api): string[]
{
	const name = apiName(api);
	const generated = `Rte_${api.kind}_${cts}_${api.port}_${api.data}`;

	return [
		DOC_OPEN,
		...apiDoc(api).map((line) => ` * \t${line}`),
		DOC_CLOSE,
		(api.kind === 'Write')
			? '/*[SWS_Rte_01071, SWS_Rte_03837] the function the RTE generation phase provides*/'
			: '/*[SWS_Rte_01091, SWS_Rte_03837] the function the RTE generation phase provides*/',
		`extern Std_ReturnType ${generated}(${apiParameter(api)});`,
		'',
		'/*[SWS_Rte_01274, SWS_Rte_03707] the name your code calls, mapped straight to it (single instance)*/',
		`#define ${name} ${generated}`,
	];
}


/*the one parameter of an API: by value for Rte_Write [SWS_Rte_01017], by reference for Rte_Read [SWS_Rte_01019]*/
function apiParameter(api: Api): string
{
	return (api.kind === 'Write') ? `${api.type} Copy_Data` : `${api.type} *Copy_pData`;
}


/*the doc block fields of one API, shared by the header and the editor hover so they never drift apart*/
function apiDoc(api: Api): string[]
{
	const write = api.kind === 'Write';

	return [
		write
			? `Description:                This Function is used to send ${api.data} through port ${api.port} (explicit sender/receiver)`
			: `Description:                This Function is used to read the last received ${api.data} from port ${api.port} (explicit)`,
		write
			? `Parameters:                 - ${api.type} Copy_Data: the value to send, passed by value [SWS_Rte_01017]`
			: `Parameters:                 - ${api.type} *Copy_pData: where the value is written, passed by reference [SWS_Rte_01019]`,
		'Returns:                    - Std_ReturnType: RTE_E_OK, or one of the RTE errors in Rte.h',
		'Preconditions:              - None',
		write
			? 'Side effects:               The receivers get the new value'
			: 'Side effects:               Writes *Copy_pData',
		'Post Conditions:            None',
		write
			? 'Synch/Asynch:               Synch., non-blocking [SWS_Rte_06016]'
			: 'Synch/Asynch:               Synch.',
		'Reentrant/NonReentrant:     Not specified by SWS_Rte for this API',
	];
}


/*doc block and the MemMap-wrapped prototype of one runnable*/
function runnableDeclaration(cts: string, runnable: RunnableEntity, events: readonly RteEvent[], calls: readonly string[]): string[]
{
	/*constr_1936 is checked before generating, so the symbol exists*/
	const symbol = runnable.symbol ?? runnable.shortName;
	const triggers = events.map((event) => `${event.shortName} (${triggerText(event)})`).join(', ');
	const concurrent = (runnable.canBeInvokedConcurrently === true)
		? 'Reentrant (CAN-BE-INVOKED-CONCURRENTLY is true)'
		: 'Non (CAN-BE-INVOKED-CONCURRENTLY is false, the RTE never runs it twice at once [TPS_SWCT_01305])';

	return [
		DOC_OPEN,
		` * \tDescription:                This Function is the runnable ${runnable.shortName}, you write its body. The RTE calls it on`,
		` * \t                            ${triggers}`,
		' * \tParameters:                 - void',
		' * \tReturns:                    - void',
		' * \tPreconditions:              - None',
		` * \tSide effects:               ${(calls.length === 0) ? 'No RTE APIs' : `Through ${calls.join(', ')}`}`,
		' * \tPost Conditions:            None',
		' * \tSynch/Asynch:               Synch.',
		` * \tReentrant/NonReentrant:     ${concurrent}`,
		DOC_CLOSE,
		'/*[SWS_Rte_01132, SWS_Rte_01126] the entry point, [SWS_Rte_07194] wrapped in its memory section*/',
		`#define ${cts}_START_SEC_${CODE_SECTION}`,
		`#include "${cts}_MemMap.h"`,
		`void ${symbol}(void);`,
		`#define ${cts}_STOP_SEC_${CODE_SECTION}`,
		`#include "${cts}_MemMap.h"`,
	];
}


/*"timing event, every 0.01 s" and so on, for the doc block*/
function triggerText(event: RteEvent): string
{
	switch (event.kind)
	{
		case 'init':
		{
			return 'init event, once at startup';
		}

		case 'timing':
		{
			return `timing event, every ${event.periodSeconds ?? '?'} s`;
		}

		case 'dataReceived':
		{
			/*the last segments are the port and the data element, as the student wrote them*/
			const last = (path: string | undefined): string => path?.split('/').pop() ?? '?';
			return `data-received event, whenever ${last(event.portPath)}/${last(event.dataElementPath)} gets new data`;
		}

		default:
		{
			return event.tag;
		}
	}
}


/**
 * 	Description:                This Function is used to build <Swc>_MemMap.h, the component's memory mapping header
 * 	Parameters:                 - swcName: the component type's short name [SWS_MemMap_00022]
 * 								- version: the tool version
 * 	Returns:                    - string: the file
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Knows only the CODE section the runnable prototypes use
 * 	Synch/Asynch:               Synch.
 */
function memMapHeader(swcName: string, version: string): string
{
	const start = `${swcName}_START_SEC_${CODE_SECTION}`;
	const stop = `${swcName}_STOP_SEC_${CODE_SECTION}`;
	const open = `${swcName}_MEMMAP_SECTION_OPEN`;

	return fileHeader(`${swcName}_MemMap.h`, version) + [
		`/*[SWS_MemMap_00002, SWS_MemMap_00029] the memory mapping header of ${swcName}. It's included before and after`,
		'  every mapped block [SWS_MemMap_00003], so on purpose it has no include guard.',
		`  ${open} is our own marker for "a section is open", it catches a START without a STOP and the other way round*/`,
		'',
		`#if defined(${start})`,
		`#ifdef ${open}`,
		`#error "${swcName}_MemMap.h: ${start} while a section is still open, a STOP is missing [SWS_MemMap_00007]"`,
		'#endif',
		`#define ${open}`,
		'',
		'/*[SWS_MemMap_00005, SWS_MemMap_00010] the host linker needs no section command, selecting is all there is.',
		'  [SWS_MemMap_00011] the keyword is undefined again so the next block can define it*/',
		`#undef ${start}`,
		'',
		`#elif defined(${stop})`,
		`#ifndef ${open}`,
		`#error "${swcName}_MemMap.h: ${stop} without a ${start} before it [SWS_MemMap_00007]"`,
		'#endif',
		'',
		'/*[SWS_MemMap_00006, SWS_MemMap_00011] back to the default section*/',
		`#undef ${open}`,
		`#undef ${stop}`,
		'',
		'#else',
		`#error "${swcName}_MemMap.h included without ${start} or ${stop} defined [SWS_MemMap_00007]"`,
		'#endif',
		'',
	].join('\n');
}
