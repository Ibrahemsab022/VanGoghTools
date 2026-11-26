/***************************************************************************************************
 * @file:           ecum.ts
 * @brief:          Generates EcuM_Callout_Stubs.c (the driver init callouts and the startup task) and the default application mode of EcuM_Cfg.h
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           25-11-2026
 * Last Update:     05:29 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { STARTUP_TASK } from '../model/derive.js';
import { issueAt } from '../model/load.js';
import { parseInteger } from '../model/system.js';
import type { EcucContainerValue, EcucModuleValues, ModelFile, ModelIssue } from '../model/types.js';
import { childText, lastName } from '../model/views.js';
import { fileHeader } from './templates.js';
import { definitionName, referenceOf, textOf } from './values.js';


/******************* Types *******************/

/*one #define of EcuM_Cfg.h*/
export interface EcuMSymbol
{
	name: string;
	value: string;
	note: string;
}


/*one call of an init list: the module's header and the C statement*/
interface InitCall
{
	header: string;
	call: string;
}


/******************* Defines *******************/

/*[ECUC_EcuM_00124] the service when EcuMModuleService isn't given*/
const DEFAULT_SERVICE = 'Init';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to write EcuM_Callout_Stubs.c [SWS_EcuM_02990]: the default
 * 								EcuM_AL_DriverInitZero and EcuM_AL_DriverInitOne made from the init lists
 * 								[SWS_EcuM_02905, SWS_EcuM_02907], and the body of the startup task [SWS_EcuM_02806]
 * 	Parameters:                 - module: the EcuM module configuration
 * 								- modules: every module configuration of the package (the init items refer to them)
 * 								- file: the file EcuM is in, for the issues
 * 								- version: the tool version, written into the header
 * 	Returns:                    - { text, issues }: the file, or undefined with the reasons it can't be written
 * 	Preconditions:              - checkEcucValues found no errors, so every item has its INDEX [TPS_ECUC_06072]
 * 	Side effects:               No side effects
 * 	Post Conditions:            Calls in INDEX order [SWS_EcuM_02559]; the same configuration gives a byte-identical file (rule 11)
 * 	Synch/Asynch:               Synch.
 */
export function ecumCalloutSource(module: EcucModuleValues, modules: readonly EcucModuleValues[], file: ModelFile, version: string): { text: string | undefined; issues: ModelIssue[] }
{
	const issues: ModelIssue[] = [];
	const error = (element: EcucContainerValue, message: string): void => { issues.push(issueAt(file, element.element, 'error', message)); };
	const common = all(module).find((container) => definitionName(container) === 'EcuMCommonConfiguration');
	const list = (name: string): InitCall[] => initCalls(common?.subContainers.find((container) => definitionName(container) === name), modules, error);
	const zero = list('EcuMDriverInitListZero');
	const one = list('EcuMDriverInitListOne');

	/*the startup task is an OsTask of the same package; without it the integrator writes the task body*/
	const os = modules.find((item) => lastName(item.definitionPath ?? '') === 'Os');
	const startup = os?.containers.some((container) => (definitionName(container) === 'OsTask') && (container.shortName === STARTUP_TASK)) ?? false;

	if (issues.length > 0)
	{
		return { text: undefined, issues };
	}

	return { text: sourceText(module.path, zero, one, startup, version), issues: [] };
}


/**
 * 	Description:                This Function is used to name the application mode StartOS gets, for EcuM_Cfg.h:
 * 								ECUM_DEFAULT_APP_MODE (SWS_EcuM Figure 7.4) is the OsAppMode EcuMDefaultAppMode refers to
 * 	Parameters:                 - module: the EcuM module configuration
 * 	Returns:                    - EcuMSymbol[]: none when the reference is missing (checkEcucValues reports that)
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            The value is the OsAppMode's name, which Os_Cfg.h defines
 * 	Synch/Asynch:               Synch.
 */
export function ecumSymbols(module: EcucModuleValues): EcuMSymbol[]
{
	const common = all(module).find((container) => definitionName(container) === 'EcuMCommonConfiguration');
	const mode = referenceOf(common, 'EcuMDefaultAppMode');

	return (mode === undefined) ? [] : [{ name: 'ECUM_DEFAULT_APP_MODE', value: lastName(mode), note: '[SWS_EcuM_02411, ECUC_EcuM_00104] EcuMDefaultAppMode' }];
}


/******************* Helpers *******************/

/*every container of the module, depth first*/
function all(module: EcucModuleValues): EcucContainerValue[]
{
	const walk = (container: EcucContainerValue): EcucContainerValue[] => [container, ...container.subContainers.flatMap(walk)];

	return module.containers.flatMap(walk);
}


/**
 * 	Description:                This Function is used to turn one init list into its calls, in INDEX order
 * 	Parameters:                 - list: the EcuMDriverInitListZero or EcuMDriverInitListOne container, undefined when not configured
 * 								- modules: the package's module configurations
 * 								- error: reports an item that can't be called
 * 	Returns:                    - InitCall[]: one per item
 * 	Preconditions:              - None
 * 	Side effects:               May report through error
 * 	Post Conditions:            [SWS_EcuM_02730] each call made from the item's EcuMModuleService and EcuMModuleParameter
 * 	Synch/Asynch:               Synch.
 */
function initCalls(list: EcucContainerValue | undefined, modules: readonly EcucModuleValues[], error: (element: EcucContainerValue, message: string) => void): InitCall[]
{
	const items = (list?.subContainers ?? []).filter((item) => definitionName(item) === 'EcuMDriverInitItem');
	const indexOf = (item: EcucContainerValue): number => parseInteger(childText(item.element, 'INDEX')) ?? -1;
	const sorted = [...items].sort((a, b) => indexOf(a) - indexOf(b));
	const calls: InitCall[] = [];

	sorted.forEach((item, position) =>
	{
		const target = modules.find((module) => module.path === referenceOf(item, 'EcuMModuleRef'));
		const service = textOf(item, 'EcuMModuleService') ?? DEFAULT_SERVICE;
		const parameter = textOf(item, 'EcuMModuleParameter');
		const twin = sorted[position + 1];

		/*[TPS_ECUC_06067] two items at one index have no order between them*/
		if ((twin !== undefined) && (indexOf(twin) === indexOf(item)))
		{
			error(twin, `${twin.path} has INDEX ${indexOf(twin)}, the same as ${item.shortName}, so their initialization order is undefined [ECUC_EcuM_00110, TPS_ECUC_06067]. Give every item of ${list?.shortName ?? 'the list'} its own index.`);
		}

		if (target === undefined)
		{
			error(item, `${item.path}: EcuMModuleRef ${referenceOf(item, 'EcuMModuleRef') ?? '(none)'} isn't a module configuration of this package, so there's no module to initialize. Refer to one of: ${modules.map((module) => module.path).join(', ')} [ECUC_EcuM_00223].`);
			return;
		}

		/*the call is <Mip>_<EcuMModuleService>, so the service has to make a C identifier*/
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(service))
		{
			error(item, `${item.path}: EcuMModuleService "${service}" can't be part of a C function name (${lastName(target.definitionPath ?? '')}_${service}); use a service like Init or PreInit [ECUC_EcuM_00124, SWS_EcuM_02730].`);
			return;
		}

		/*[ECUC_EcuM_00224] VanGoghTools writes pre-compile configurations only, so there's no post-build pointer to pass*/
		if (parameter === 'POSTBUILD_PTR')
		{
			error(item, `${item.path}: EcuMModuleParameter = POSTBUILD_PTR passes &<Mip>_Config of a post-build configuration, but VanGoghTools generates pre-compile configurations only [ECUC_EcuM_00224, constr_3590]. Use NULL_PTR.`);
			return;
		}

		const mip = lastName(target.definitionPath ?? '');

		calls.push({ header: `${mip}.h`, call: `${mip}_${service}(${(parameter === 'VOID') ? '' : 'NULL_PTR'});` });
	});

	return calls;
}


/*one callout's body, a comment when its list is empty*/
function callout(name: string, id: string, listId: string, calls: readonly InitCall[]): string
{
	const body = (calls.length === 0) ? '\t/*nothing to initialize in this block*/' : calls.map((item) => `\t${item.call}`).join('\n');

	return `/*[${id}] made from the init list [${listId}], in INDEX order [SWS_EcuM_02559]*/\nvoid ${name}(void)\n{\n${body}\n}`;
}


/*the whole EcuM_Callout_Stubs.c*/
function sourceText(modulePath: string, zero: readonly InitCall[], one: readonly InitCall[], startup: boolean, version: string): string
{
	const headers = [...new Set([...zero, ...one].map((item) => item.header))].sort();
	const includes = headers.map((header) => `#include "${header}"`).join('\n');
	const task = startup
		? `


/******************* Startup task *******************/

/*[SWS_EcuM_02806] the autostart task of the default application mode: STARTUP II, then it ends*/
#define OS_START_SEC_CODE
#include "Os_MemMap.h"
TASK(${STARTUP_TASK})
{
	EcuM_StartupTwo();

	/*a basic task ends itself*/
	(void)TerminateTask();
}
#define OS_STOP_SEC_CODE
#include "Os_MemMap.h"`
		: '';

	return `${fileHeader('EcuM_Callout_Stubs.c', version)}/*[SWS_EcuM_02990] the callouts of ${modulePath}, generated from its init lists*/

/******************* Includes *******************/

/*EcuM_StartupTwo*/
#include "EcuM.h"

/*the callouts' prototypes*/
#include "EcuM_Externals.h"
${startup ? '\n/*TASK() and TerminateTask*/\n#include "Os.h"\n' : ''}
/*the init functions of the modules in the lists*/
${(includes === '') ? '/*none*/' : includes}


/******************* Callouts *******************/

${callout('EcuM_AL_DriverInitZero', 'SWS_EcuM_02905', 'ECUC_EcuM_00114', zero)}


${callout('EcuM_AL_DriverInitOne', 'SWS_EcuM_02907', 'ECUC_EcuM_00111', one)}${task}
`;
}
