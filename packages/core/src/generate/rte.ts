/***************************************************************************************************
 * @file:           rte.ts
 * @brief:          RTE generator: Rte.c, Rte_Main.h and Rte_Cbk.h of one ECU from its Rte, Os and Com configuration
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           18-11-2026
 * Last Update:     05:56 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readInternalBehaviors } from '../model/behavior.js';
import { BSW_TASK } from '../model/derive.js';
import { extractEcu } from '../model/extract.js';
import { issueAt, loadModel } from '../model/load.js';
import { parseInteger, readEcuInstances } from '../model/system.js';
import type { ArModel, EcucContainerValue, EcucModuleValues, EcuView, EcuViewSignal, ModelFile, ModelIssue, RteEvent } from '../model/types.js';
import { childText, lastName, readSwComponentTypes } from '../model/views.js';
import { generationErrors, packageModules } from './config.js';
import { type Api, componentApis, type ContractResult, DOC_CLOSE, DOC_OPEN, type GeneratedFile, type Report } from './contract.js';
import { fileHeader } from './templates.js';


/******************* Types *******************/

/*one runnable start the RTE does: which event of which instance, in which task, at which position*/
interface Activation
{
	instance: string;
	event: RteEvent;
	symbol: string;
	task: string;
	position: number;
}


/*one API of an instance with the COM handle it goes through*/
interface ComApi
{
	cts: string;
	api: Api;
	handle: string;
}


/*what COM's callback dispatches: the ComUserSignal's handle and the activations it releases*/
interface Callback
{
	handle: string;
	signal: string;
	activations: Activation[];
}


/*everything the files are written from*/
interface RtePlan
{
	ecu: string;
	apis: ComApi[];
	runnables: { cts: string; symbols: string[] }[];
	activations: Activation[];
	tasks: string[];
	callbacks: Callback[];
	bsw: BswTask | undefined;
}


/*the BSW task the RTE writes as its SchM part: the main functions it calls, in order, and the headers declaring them*/
interface BswTask
{
	task: string;
	calls: string[];
	headers: string[];
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to generate the RTE of one ECU: Rte.c, Rte_Main.h, Rte_Cbk.h
 * 	Parameters:                 - inputs: every .arxml of the project
 * 								- packagePath: the package with the ECU's Rte, Os and Com configurations, e.g. /SensorEcu_Bsw
 * 								- version: the tool version, written into each file's header
 * 	Returns:                    - ContractResult: the files sorted by name, or the issues that prevent them
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, the caller writes the files
 * 	Post Conditions:            The same input gives byte-identical files (rule 11); only explicit sender/receiver
 * 								between ECUs, everything else is refused with its reason
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation for an unknown package, or one without Rte, Os or Com
 */
export function generateRte(inputs: readonly { name: string; text: string }[], packagePath: string, version: string): ContractResult
{
	const { model, issues: loadIssues } = loadModel(inputs);
	const modules = packageModules(model, packagePath);
	const moduleOf = (name: string): EcucModuleValues =>
	{
		const found = modules.find((module) => lastName(module.definitionPath ?? '') === name);

		if (found === undefined)
		{
			throw new Error(`"${packagePath}" has no ${name} configuration, and the RTE is generated from Rte (instances and task mapping), Os (tasks) and Com (signal handles). "vgt config derive" writes all three.`);
		}

		return found;
	};
	const rte = moduleOf('Rte');
	const com = moduleOf('Com');
	const os = moduleOf('Os');

	/*generated code of a broken or incomplete configuration would only move the problem into the C compiler*/
	const errors = generationErrors(model, loadIssues, modules);

	if (errors.length > 0)
	{
		return { files: [], issues: errors };
	}

	const issues: ModelIssue[] = [];
	const plan = planRte(model, rte, com, issues);

	if ((plan === undefined) || (issues.length > 0))
	{
		return { files: [], issues };
	}

	plan.bsw = bswTask(os, com, modules.some((module) => lastName(module.definitionPath ?? '') === 'Can'));

	const files: GeneratedFile[] = [
		{ name: 'Rte.c', text: rteSource(plan, version) },
		{ name: 'Rte_Cbk.h', text: callbackHeader(plan, version) },
		{ name: 'Rte_Main.h', text: lifecycleHeader(version) },
	];

	return { files, issues: [] };
}


/******************* Plan *******************/

/**
 * 	Description:                This Function is used to collect what the RTE of the package's ECU has to do
 * 	Parameters:                 - model: the checked model
 * 								- rte, com: the package's Rte and Com module configurations
 * 								- issues: where unsupported constructs go
 * 	Returns:                    - RtePlan, or undefined when there's nothing to generate from
 * 	Preconditions:              - generationErrors() found nothing
 * 	Side effects:               May add to issues
 * 	Post Conditions:            Lists sorted (tasks by name, activations by task and position) so the output is stable
 * 	Synch/Asynch:               Synch.
 */
function planRte(model: ArModel, rte: EcucModuleValues, com: EcucModuleValues, issues: ModelIssue[]): RtePlan | undefined
{
	const file = model.byPath.get(rte.path)?.[0]?.file as ModelFile;
	const instances = rteInstances(rte);
	const prototypes = instances.map((instance) => referenceTo(instance, 'RteSoftwareComponentInstanceRef')?.valuePath ?? '');
	const view = viewOf(model, prototypes);

	if (view === undefined)
	{
		issues.push(issueAt(file, rte.element, 'error', `The RTE instances of "${rte.path}" (${prototypes.join(', ') || 'none'}) aren't mapped onto one ECU, so there's no ECU to generate the RTE for. Map their components with "vgt map swc" [TPS_SYST_01140].`));
		return undefined;
	}

	/*[ECUC_Rte_09005] every component on the ECU needs its instance, or the RTE never runs it*/
	for (const component of view.components.filter((item) => !prototypes.includes(item.path)))
	{
		issues.push(issueAt(file, rte.element, 'error', `${component.path} runs on ${view.ecuPath} but has no RteSwComponentInstance in "${rte.path}", so its runnables would never run. Re-derive the configuration ("vgt config derive"), it writes one per component [ECUC_Rte_09005].`));
	}

	/*a connector between two components of this ECU needs a buffer inside the RTE, which isn't generated yet*/
	for (const connector of view.internalConnectors)
	{
		issues.push(issueAt(file, rte.element, 'error', `${connector.provider} → ${connector.requester} connects ${connector.path} inside ${view.ecuPath}, and VanGoghTools only generates sender/receiver between ECUs (through COM) so far, not the local RTE buffer this needs [TPS_SystemTemplate 14.2.2].`));
	}

	const report: Report = (where, element, message) => { issues.push(issueAt(where ?? file, element, 'error', message)); };
	const behaviors = readInternalBehaviors(model);
	const types = readSwComponentTypes(model);
	const signals = view.frames.flatMap((frame) => frame.pdus.flatMap((pdu) => pdu.signals.map((signal) => ({ signal, sent: frame.direction === 'sent' }))));
	const plan: RtePlan = { ecu: lastName(view.ecuPath), apis: [], runnables: [], activations: [], tasks: [], callbacks: [], bsw: undefined };
	const seenTypes = new Set<string>();

	instances.forEach((instance, index) =>
	{
		const prototype = model.byPath.get(prototypes[index] ?? '')?.[0];
		const swc = types.find((item) => item.path === ((prototype === undefined) ? undefined : childText(prototype.element, 'TYPE-TREF')));

		if (swc === undefined)
		{
			return;
		}

		/*[SWS_Rte_01016] the APIs are named after the component type; two instances would need instance handles*/
		if (seenTypes.has(swc.path))
		{
			issues.push(issueAt(file, instance.element, 'error', `${swc.path} has more than one instance on ${view.ecuPath}, and VanGoghTools only generates single-instance components so far (no instance handles) [SWS_Rte_01016].`));
			return;
		}

		seenTypes.add(swc.path);

		const owner = lastName(prototypes[index] ?? '');
		const { apis, runnables } = componentApis(model, swc, report);

		plan.runnables.push({ cts: swc.shortName, symbols: runnables.map((item) => item.runnable.symbol ?? item.runnable.shortName) });

		for (const api of apis)
		{
			/*[SWS_Rte_06023, SWS_Rte_03007] inter-ECU data goes through the COM signal it's mapped to*/
			const name = `${owner}/${api.port}/${api.data}`;
			const signal = signals.find((item) => (item.sent === (api.kind === 'Write')) && item.signal.data.some((data) => data.name === name))?.signal;
			const handle = (signal === undefined) ? undefined : comHandle(com, signal);

			if (handle === undefined)
			{
				issues.push(issueAt(file, instance.element, 'error', `Rte_${api.kind}_${swc.shortName}_${api.port}_${api.data} has no COM signal with a ComHandleId on ${view.ecuPath}${(signal === undefined) ? ` (${name} isn't mapped to a signal this ECU ${(api.kind === 'Write') ? 'sends' : 'receives'})` : ''}. VanGoghTools generates inter-ECU sender/receiver only so far; map the data with "vgt map data" and re-derive the configuration [SWS_Rte_06023, SWS_Rte_03007].`));
				continue;
			}

			plan.apis.push({ cts: swc.shortName, api, handle });
		}

		/*[SWS_Rte_06200] every mapped event becomes a runnable start in its task*/
		const events = behaviors.filter((behavior) => behavior.swcPath === swc.path).flatMap((behavior) => behavior.events);
		const runnableSymbols = new Map(behaviors.flatMap((behavior) => behavior.runnables).map((runnable) => [runnable.path, runnable.symbol ?? runnable.shortName]));

		for (const mapping of instance.subContainers.filter((item) => lastName(item.definitionPath ?? '') === 'RteEventToTaskMapping'))
		{
			const task = referenceTo(mapping, 'RteMappedToTaskRef')?.valuePath;
			const position = parseInteger(mapping.parameters.find((item) => lastName(item.definitionPath ?? '') === 'RtePositionInTask')?.value) ?? 0;

			for (const ref of mapping.references.filter((item) => lastName(item.definitionPath ?? '') === 'RteEventRef'))
			{
				const event = events.find((item) => item.path === ref.valuePath);

				if ((event === undefined) || (task === undefined))
				{
					continue;
				}

				if (event.kind === 'other')
				{
					issues.push(issueAt(file, ref.element, 'error', `${event.path} is a ${event.tag}; VanGoghTools generates task bodies for init, timing and data-received events so far [SWS_Rte_06200].`));
					continue;
				}

				plan.activations.push({ instance: owner, event, symbol: runnableSymbols.get(event.startOnEventPath ?? '') ?? '', task: lastName(task), position });
			}
		}
	});

	plan.activations.sort((a, b) => ((a.task !== b.task) ? ((a.task < b.task) ? -1 : 1) : (a.position - b.position)));
	plan.tasks = [...new Set(plan.activations.map((item) => item.task))].sort();
	plan.callbacks = callbacksOf(rte, plan.activations, signals.filter((item) => !item.sent).map((item) => item.signal));

	return plan;
}


/**
 * 	Description:                This Function is used to plan the BSW task's body: the main functions of the package's
 * 								Can and Com, receive side first, then send, then the controller modes
 * 	Parameters:                 - os, com: the package's Os and Com module configurations
 * 								- hasCan: whether the package configures Can
 * 	Returns:                    - BswTask, or undefined when Os has no task named Task_Bsw
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            A stand-in for BSW events mapped onto tasks: in AUTOSAR the RTE schedules the BSW main
 * 								functions too (SchM), from the BSW module descriptions VanGoghTools doesn't have yet
 * 	Synch/Asynch:               Synch.
 */
function bswTask(os: EcucModuleValues, com: EcucModuleValues, hasCan: boolean): BswTask | undefined
{
	if (!os.containers.some((item) => (lastName(item.definitionPath ?? '') === 'OsTask') && (item.shortName === BSW_TASK)))
	{
		return undefined;
	}

	const walk = (container: EcucContainerValue): EcucContainerValue[] => [container, ...container.subContainers.flatMap(walk)];
	const mains = (definition: string): string[] => com.containers.flatMap(walk).filter((item) => lastName(item.definitionPath ?? '') === definition).map((item) => item.shortName).sort();

	/*a frame read in this cycle reaches COM, the RTE and the receiving runnable; what COM sends is written out in the same cycle*/
	const calls = [
		...(hasCan ? ['Can_MainFunction_Read'] : []),
		...mains('ComMainFunctionRx').map((name) => `Com_MainFunctionRx_${name}`),
		...mains('ComMainFunctionTx').map((name) => `Com_MainFunctionTx_${name}`),
		...(hasCan ? ['Can_MainFunction_Write', 'Can_MainFunction_Mode'] : []),
	];

	return { task: BSW_TASK, calls, headers: [...(hasCan ? ['Can.h'] : []), 'SchM_Com.h'] };
}


/**
 * 	Description:                This Function is used to find the ECU whose RTE a package configures: the one all its
 * 								RteSwComponentInstances run on [ECUC_Rte_09005, TPS_SYST_01140]
 * 	Parameters:                 - model: the checked model
 * 								- rte: the package's Rte module configuration
 * 	Returns:                    - EcuView of that ECU, or undefined when the instances aren't mapped onto one ECU
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function rteEcuView(model: ArModel, rte: EcucModuleValues): EcuView | undefined
{
	return viewOf(model, rteInstances(rte).map((instance) => referenceTo(instance, 'RteSoftwareComponentInstanceRef')?.valuePath ?? ''));
}


/*the RteSwComponentInstance containers of an Rte configuration*/
function rteInstances(rte: EcucModuleValues): EcucContainerValue[]
{
	return rte.containers.filter((item) => lastName(item.definitionPath ?? '') === 'RteSwComponentInstance');
}


/*the ECU whose extract holds all the given component prototypes*/
function viewOf(model: ArModel, prototypes: readonly string[]): EcuView | undefined
{
	for (const ecu of readEcuInstances(model))
	{
		const view = extractEcu(model, ecu.path);

		if ((prototypes.length > 0) && prototypes.every((path) => view.components.some((component) => component.path === path)))
		{
			return view;
		}
	}

	return undefined;
}


/*[TPS_ECUC_02108] ComConf_ComSignal_<name> of the ComSignal configured for this system signal, when it has a ComHandleId*/
function comHandle(com: EcucModuleValues, signal: EcuViewSignal): string | undefined
{
	const comSignal = com.containers.flatMap((config) => config.subContainers).find((item) => (lastName(item.definitionPath ?? '') === 'ComSignal') && (referenceTo(item, 'ComSystemTemplateSystemSignalRef')?.valuePath === signal.mappingPath));
	const hasHandle = comSignal?.parameters.some((item) => (lastName(item.definitionPath ?? '') === 'ComHandleId') && (item.value !== undefined));

	return ((comSignal === undefined) || (hasHandle !== true)) ? undefined : `ComConf_ComSignal_${comSignal.shortName}`;
}


/*[ECUC_Com_10028, SWS_Rte_01292] per ComUserSignal: its handle and the data-received starts of the data it carries*/
function callbacksOf(rte: EcucModuleValues, activations: readonly Activation[], received: readonly EcuViewSignal[]): Callback[]
{
	const userSignals = rte.containers.filter((item) => lastName(item.definitionPath ?? '') === 'RteComUser')
		.flatMap((user) => user.subContainers).flatMap((cnf) => cnf.subContainers)
		.filter((item) => lastName(item.definitionPath ?? '') === 'ComUserSignal');

	return userSignals.map((userSignal) =>
	{
		const mapping = referenceTo(userSignal, 'ComUserSystemTemplateSystemSignalRef')?.valuePath;
		const names = new Set(received.filter((signal) => signal.mappingPath === mapping).flatMap((signal) => signal.data.map((data) => data.name)));
		const started = activations.filter((item) => (item.event.kind === 'dataReceived') && names.has(`${item.instance}/${lastName(item.event.portPath ?? '')}/${lastName(item.event.dataElementPath ?? '')}`));

		return { handle: `RteConf_ComUserSignal_${userSignal.shortName}`, signal: userSignal.shortName, activations: started };
	}).sort((a, b) => ((a.handle < b.handle) ? -1 : 1));
}


/*the first reference value of a definition (by short name) in a container*/
function referenceTo(container: EcucContainerValue, definition: string): EcucContainerValue['references'][number] | undefined
{
	return container.references.find((item) => lastName(item.definitionPath ?? '') === definition);
}


/******************* Rte_Main.h *******************/

/*[SWS_Rte_01158, SWS_Rte_01159] the lifecycle header file: Rte_Start and Rte_Stop*/
function lifecycleHeader(version: string): string
{
	return fileHeader('Rte_Main.h', version) + [
		'/*[SWS_Rte_01158] the lifecycle header file, what the ECU state manager calls*/',
		'#ifndef RTE_MAIN_H',
		'#define RTE_MAIN_H',
		'',
		'',
		'/******************* Includes *******************/',
		'',
		'/*[SWS_Rte_01159]*/',
		'#include "Rte.h"',
		'',
		'',
		'/******************* Function Prototypes *******************/',
		'',
		...docBlock(['This Function is used to start the RTE: the init runnables run, then the timing and', 'data-received ones'], ['- void'], '- Std_ReturnType: RTE_E_OK', '- The BSW modules the RTE uses are initialized [SWS_Rte_CONSTR_09035]', 'Activates the init task', 'Runnables are started from now on', 'Synch.', 'Non'),
		'/*[SWS_Rte_02569, SWS_Rte_91137]*/',
		'Std_ReturnType Rte_Start(void);',
		'',
		...docBlock(['This Function is used to stop the RTE, no runnable is started after it'], ['- void'], '- Std_ReturnType: RTE_E_OK', '- Rte_Start was called', 'No side effects', 'No runnable is started anymore [SWS_Rte_02538]', 'Synch.', 'Non'),
		'/*[SWS_Rte_02570, SWS_Rte_91138]*/',
		'Std_ReturnType Rte_Stop(void);',
		'',
		'',
		'#endif /* RTE_MAIN_H */',
		'',
	].join('\n');
}


/******************* Rte_Cbk.h *******************/

/*[SWS_Rte_03796, SWS_Rte_08915] the COM callback header, Rte_COMCbk only when COM reports signals to this RTE*/
function callbackHeader(plan: RtePlan, version: string): string
{
	const hasCallback = plan.callbacks.length > 0;

	return fileHeader('Rte_Cbk.h', version) + [
		'/*[SWS_Rte_03796] the callbacks COM calls in the RTE*/',
		'#ifndef RTE_CBK_H',
		'#define RTE_CBK_H',
		'',
		'',
		'/******************* Includes *******************/',
		'',
		'/*[SWS_Rte_08915]*/',
		'#include "Rte_Type.h"',
		...(hasCallback ? ['', '/*CbkHandleIdType [SWS_COMTYPE_91001]*/', '#include "ComStack_Types.h"'] : []),
		'',
		'',
		'/******************* Function Prototypes *******************/',
		'',
		...(hasCallback
			? [
				...docBlock([`This Function is used by COM to tell the RTE that a signal arrived: ${plan.callbacks.map((item) => item.signal).join(', ')}`], ['- CbkHandleIdType Copy_ComUserCbkHandleId: the ComUserCbkHandleId of the signal (RteConf_ComUserSignal_<name>)'], '- void', '- None', 'Starts the data-received runnables of that signal', 'None', 'Synch.', 'Non'),
				'/*[SWS_Rte_91123, SWS_Rte_04616] (draft) configured as COM_RX_ACK callback of the RTE\'s ComUserModuleCnf*/',
				'void Rte_COMCbk(CbkHandleIdType Copy_ComUserCbkHandleId);',
			]
			: ['/*none, COM reports no received signal to this RTE*/']),
		'',
		'',
		'#endif /* RTE_CBK_H */',
		'',
	].join('\n');
}


/******************* Rte.c *******************/

/**
 * 	Description:                This Function is used to build Rte.c: the API implementations, the lifecycle, the COM
 * 								callback and the task bodies
 * 	Parameters:                 - plan: what the RTE does (planRte())
 * 								- version: the tool version
 * 	Returns:                    - string: the file
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            No dynamic memory, one exit per function (MISRA C:2012 rule 15.5)
 * 	Synch/Asynch:               Synch.
 */
function rteSource(plan: RtePlan, version: string): string
{
	const flag = (item: Activation): string => `Rte_b${item.instance}_${item.event.shortName}_Pending`;
	const flagged = plan.activations.filter((item) => item.event.kind !== 'timing');
	const initTasks = [...new Set(plan.activations.filter((item) => item.event.kind === 'init').map((item) => item.task))];
	const lines: string[] = [
		`/*[SWS_Rte_07139] the generated RTE module of ${plan.ecu}*/`,
		'',
		'/******************* Includes *******************/',
		'',
		'/*Rte_Start, Rte_Stop and with them Rte.h [SWS_Rte_01159]*/',
		'#include "Rte_Main.h"',
		'',
		'/*[SWS_Rte_08914] the COM callbacks, and with them Rte_Type.h*/',
		'#include "Rte_Cbk.h"',
		'',
		'/*the RTE\'s own configuration: the ComUser handles [TPS_ECUC_02108]*/',
		'#include "Rte_Cfg.h"',
		'',
		'/*Com_SendSignal, Com_ReceiveSignal and the ComConf_ComSignal_<name> handles [SWS_Rte_03007]*/',
		'#include "Com.h"',
		'',
		'/*the OS services the task bodies use*/',
		'#include "Os.h"',
		...((plan.bsw === undefined) ? [] : ['', '/*the BSW main functions the BSW task calls*/', ...plan.bsw.headers.map((header) => `#include "${header}"`)]),
		'',
		'',
		'/******************* Tasks *******************/',
		'',
		'/*the tasks this RTE activates or runs*/',
		...[...plan.tasks, ...((plan.bsw === undefined) ? [] : [plan.bsw.task])].sort().map((task) => `DeclareTask(${task});`),
		'',
		'',
		'/******************* Function Prototypes *******************/',
		'',
		'/*[SWS_Rte_01132] the runnables, the same prototypes as in the application headers, in their code sections [SWS_Rte_07194]*/',
	];

	for (const item of plan.runnables.filter((runnable) => runnable.symbols.length > 0))
	{
		lines.push(`#define ${item.cts}_START_SEC_CODE`, `#include "${item.cts}_MemMap.h"`, ...item.symbols.map((symbol) => `void ${symbol}(void);`), `#define ${item.cts}_STOP_SEC_CODE`, `#include "${item.cts}_MemMap.h"`, '');
	}

	lines.push('/*[SWS_Rte_03837] the APIs this file implements, declared like in the application headers*/');

	for (const item of plan.apis)
	{
		lines.push(`${apiSignature(item)};`);
	}

	lines.push(
		'',
		'',
		'/******************* Globals *******************/',
		'',
		'/*[SWS_Rte_07575, SWS_Rte_02538] TRUE between Rte_Start and Rte_Stop: only then the RTE starts runnables*/',
		'static volatile boolean Rte_bStarted = FALSE;',
		'',
	);

	if (flagged.length > 0)
	{
		lines.push('/*one per init or data-received event: set when the event occurs, cleared when its runnable is started*/');
		lines.push(...flagged.map((item) => `static volatile boolean ${flag(item)} = FALSE;`), '');
	}

	lines.push('', '/******************* Implementations *******************/', '');

	for (const item of plan.apis)
	{
		lines.push(...apiBody(item), '', '');
	}

	lines.push(...startBody(flagged.filter((item) => item.event.kind === 'init').map(flag), initTasks), '', '');
	lines.push(...stopBody(), '', '');

	if (plan.callbacks.length > 0)
	{
		lines.push(...callbackBody(plan.callbacks, flag), '', '');
	}

	for (const task of plan.tasks)
	{
		lines.push(...taskBody(task, plan.activations.filter((item) => item.task === task), flag), '', '');
	}

	if (plan.bsw !== undefined)
	{
		lines.push(...bswBody(plan.bsw), '', '');
	}

	return fileHeader('Rte.c', version) + `${lines.join('\n').trimEnd()}\n`;
}


/*the generated function's name and parameters, the same as the contract header declares*/
function apiSignature(item: ComApi): string
{
	const name = `Rte_${item.api.kind}_${item.cts}_${item.api.port}_${item.api.data}`;

	return (item.api.kind === 'Write') ? `Std_ReturnType ${name}(${item.api.type} Copy_Data)` : `Std_ReturnType ${name}(${item.api.type} *Copy_pData)`;
}


/*one explicit API on top of COM, with Com's codes turned into RTE errors*/
function apiBody(item: ComApi): string[]
{
	const write = item.api.kind === 'Write';
	const doc = write
		? docBlock([`This Function is used to send ${item.api.data} of port ${item.api.port} to COM`], [`- ${item.api.type} Copy_Data: the value to send`], '- Std_ReturnType: RTE_E_OK, RTE_E_COM_BUSY, RTE_E_COM_STOPPED', '- Rte_Start was called', `Updates the COM signal (${item.handle})`, 'COM sends the I-PDU as configured', 'Synch.', 'Not specified by SWS_Rte for this API')
		: docBlock([`This Function is used to read the last ${item.api.data} of port ${item.api.port} COM received`], [`- ${item.api.type} *Copy_pData: where the value is written`], '- Std_ReturnType: RTE_E_OK, RTE_E_COM_BUSY, RTE_E_COM_STOPPED', '- Rte_Start was called', 'Writes *Copy_pData', 'None', 'Synch.', 'Not specified by SWS_Rte for this API');
	const call = write ? `Com_SendSignal(${item.handle}, &Copy_Data)` : `Com_ReceiveSignal(${item.handle}, Copy_pData)`;

	return [
		...doc,
		apiSignature(item),
		'{',
		'\tStd_ReturnType Local_u8ErrorState = RTE_E_OK;',
		`\tuint8 Local_u8ComState = ${call};`,
		'',
		/*[SWS_Rte_01390, SWS_Rte_01391] COM is busy with a large I-PDU, the same answer for both directions*/
		'\t/*COM is busy with a large I-PDU right now*/',
		'\tif (Local_u8ComState == COM_BUSY)',
		'\t{',
		`\t\t/*[${write ? 'SWS_Rte_01390' : 'SWS_Rte_01391'}]*/`,
		'\t\tLocal_u8ErrorState = RTE_E_COM_BUSY;',
		'\t}',
		'',
		'\t/*COM_SERVICE_NOT_AVAILABLE: the I-PDU group is stopped*/',
		'\telse if (Local_u8ComState != E_OK)',
		'\t{',
		`\t\t/*[${write ? 'SWS_Rte_07822' : 'SWS_Rte_06830'}]*/`,
		'\t\tLocal_u8ErrorState = RTE_E_COM_STOPPED;',
		'\t}',
		'',
		'\telse',
		'\t{',
		`\t\t/*[${write ? 'SWS_Rte_07820' : 'SWS_Rte_01093'}] RTE_E_OK, ${write ? 'the value is in COM' : 'the value is in *Copy_pData'}*/`,
		'\t}',
		'',
		'\treturn Local_u8ErrorState;',
		'}',
	];
}


/*[SWS_Rte_02569] Rte_Start: init events pending, timing released, init tasks activated*/
function startBody(initFlags: readonly string[], initTasks: readonly string[]): string[]
{
	return [
		...docBlock(['This Function is used to start the RTE: the init runnables run, then the timing and', 'data-received ones'], ['- void'], '- Std_ReturnType: RTE_E_OK', '- The BSW modules the RTE uses are initialized [SWS_Rte_CONSTR_09035]', 'Activates the init task', 'Runnables are started from now on', 'Synch.', 'Non'),
		'Std_ReturnType Rte_Start(void)',
		'{',
		'\tStd_ReturnType Local_u8ErrorState = RTE_E_OK;',
		'',
		...((initFlags.length === 0) ? [] : ['\t/*[SWS_Rte_06761] every init runnable runs once, in its task*/', ...initFlags.map((name) => `\t${name} = TRUE;`), '']),
		'\t/*[SWS_Rte_07575] the timing events run from now on, and the COM callbacks are taken*/',
		'\tRte_bStarted = TRUE;',
		...((initTasks.length === 0) ? [] : ['', ...initTasks.map((task) => `\t(void)ActivateTask(${task});`)]),
		'',
		'\treturn Local_u8ErrorState;',
		'}',
	];
}


/*[SWS_Rte_02570] Rte_Stop: nothing is started anymore*/
function stopBody(): string[]
{
	return [
		...docBlock(['This Function is used to stop the RTE, no runnable is started after it'], ['- void'], '- Std_ReturnType: RTE_E_OK', '- Rte_Start was called', 'No side effects', 'No runnable is started anymore [SWS_Rte_02538]', 'Synch.', 'Non'),
		'Std_ReturnType Rte_Stop(void)',
		'{',
		'\tStd_ReturnType Local_u8ErrorState = RTE_E_OK;',
		'',
		'\t/*[SWS_Rte_02538] the task bodies and the COM callbacks check this*/',
		'\tRte_bStarted = FALSE;',
		'',
		'\treturn Local_u8ErrorState;',
		'}',
	];
}


/*[SWS_Rte_04616, SWS_Rte_01292] Rte_COMCbk: the signal's data-received events become pending, their tasks are activated*/
function callbackBody(callbacks: readonly Callback[], flag: (item: Activation) => string): string[]
{
	const cases = callbacks.flatMap((callback) => [
		`\t\t\tcase ${callback.handle}:`,
		'\t\t\t{',
		`\t\t\t\t/*${callback.signal} arrived [SWS_Rte_01292]*/`,
		...callback.activations.map((item) => `\t\t\t\t${flag(item)} = TRUE;`),
		...[...new Set(callback.activations.map((item) => item.task))].map((task) => `\t\t\t\t(void)ActivateTask(${task});`),
		'\t\t\t\tbreak;',
		'\t\t\t}',
		'',
	]);

	return [
		...docBlock([`This Function is used by COM to tell the RTE that a signal arrived: ${callbacks.map((item) => item.signal).join(', ')}`], ['- CbkHandleIdType Copy_ComUserCbkHandleId: the ComUserCbkHandleId of the signal (RteConf_ComUserSignal_<name>)'], '- void', '- None', 'Starts the data-received runnables of that signal', 'None', 'Synch.', 'Non'),
		'void Rte_COMCbk(CbkHandleIdType Copy_ComUserCbkHandleId)',
		'{',
		'\t/*[SWS_Rte_02538] before Rte_Start and after Rte_Stop no runnable is started*/',
		'\tif (Rte_bStarted == TRUE)',
		'\t{',
		'\t\tswitch (Copy_ComUserCbkHandleId)',
		'\t\t{',
		...cases,
		'\t\t\tdefault:',
		'\t\t\t{',
		'\t\t\t\t/*not a handle of this RTE: ignored, reporting it [SWS_Rte_06633] comes with Det (X1)*/',
		'\t\t\t\tbreak;',
		'\t\t\t}',
		'\t\t}',
		'\t}',
		'}',
	];
}


/*[SWS_Rte_06200, SWS_Rte_04557] one task body: its runnables in RtePositionInTask order, each behind its event's condition*/
function taskBody(task: string, activations: readonly Activation[], flag: (item: Activation) => string): string[]
{
	const steps = activations.flatMap((item) =>
	{
		const what = `${item.event.shortName} of ${item.instance}, position ${item.position}`;

		/*[SWS_Rte_07575] timing events run once Rte_Start released them; init and data-received ones when pending*/
		return (item.event.kind === 'timing')
			? [`\t/*${what}: every ${item.event.periodSeconds ?? '?'} s, once the RTE is started [SWS_Rte_07575]*/`, '\tif (Rte_bStarted == TRUE)', '\t{', `\t\t${item.symbol}();`, '\t}', '']
			: [`\t/*${what}: ${(item.event.kind === 'init') ? 'once after Rte_Start [SWS_Rte_06761]' : 'when its data arrived [SWS_Rte_01292]'}*/`, `\tif (${flag(item)} == TRUE)`, '\t{', `\t\t${flag(item)} = FALSE;`, `\t\t${item.symbol}();`, '\t}', ''];
	});

	return [
		'/*[SWS_Rte_04557] the task body in the OS code section, CODE since the tasks name no SwAddrMethod yet*/',
		'#define OS_START_SEC_CODE',
		'#include "Os_MemMap.h"',
		...docBlock([`This Function is the body of ${task}, the OS runs it when the task is activated`], ['- void'], '- void', '- The OS activated the task', `Runs ${[...new Set(activations.map((item) => item.symbol))].join(', ')}`, 'The task terminates', 'Synch.', 'Non'),
		`TASK(${task})`,
		'{',
		...steps,
		'\t/*a basic task ends itself*/',
		'\t(void)TerminateTask();',
		'}',
		'#define OS_STOP_SEC_CODE',
		'#include "Os_MemMap.h"',
	];
}


/*the BSW task's body: every main function once per activation, in the planned order*/
function bswBody(bsw: BswTask): string[]
{
	return [
		'/*[SWS_Rte_04557] the task body in the OS code section, CODE since the tasks name no SwAddrMethod yet*/',
		'#define OS_START_SEC_CODE',
		'#include "Os_MemMap.h"',
		...docBlock([`This Function is the body of ${bsw.task}, the OS runs it every period: the BSW main functions, a stand-in`, 'until BSW events are mapped onto tasks (SchM)'], ['- void'], '- void', '- The OS activated the task', `Runs ${bsw.calls.join(', ')}`, 'The task terminates', 'Synch.', 'Non'),
		`TASK(${bsw.task})`,
		'{',
		'	/*receive first, so a frame reaches COM in this cycle, then send, then the controller modes*/',
		...bsw.calls.map((call) => `	${call}();`),
		'',
		'	/*a basic task ends itself*/',
		'	(void)TerminateTask();',
		'}',
		'#define OS_STOP_SEC_CODE',
		'#include "Os_MemMap.h"',
	];
}


/*a doc block in Ibrahim's layout*/
function docBlock(description: readonly string[], parameters: readonly string[], returns: string, preconditions: string, sideEffects: string, postConditions: string, synch: string, reentrant: string): string[]
{
	return [
		DOC_OPEN,
		` * \tDescription:                ${description[0] ?? ''}`,
		...description.slice(1).map((line) => ` * \t                            ${line}`),
		` * \tParameters:                 ${parameters[0] ?? ''}`,
		...parameters.slice(1).map((line) => ` * \t                            ${line}`),
		` * \tReturns:                    ${returns}`,
		` * \tPreconditions:              ${preconditions}`,
		` * \tSide effects:               ${sideEffects}`,
		` * \tPost Conditions:            ${postConditions}`,
		` * \tSynch/Asynch:               ${synch}`,
		` * \tReentrant/NonReentrant:     ${reentrant}`,
		DOC_CLOSE,
	];
}
