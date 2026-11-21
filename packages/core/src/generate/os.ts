/***************************************************************************************************
 * @file:           os.ts
 * @brief:          Generates Os_Cfg.c (the task, counter and alarm tables of the runtime's Os) and the OS object names of Os_Cfg.h
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     02:37 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { issueAt } from '../model/load.js';
import type { EcucContainerValue, EcucModuleValues, ModelFile, ModelIssue } from '../model/types.js';
import { lastName } from '../model/views.js';
import { fileHeader } from './templates.js';
import { definitionName, numberOf, referenceOf, textOf } from './values.js';


/******************* Types *******************/

/*one #define of Os_Cfg.h: an OS object's name and its index*/
export interface OsSymbol
{
	name: string;
	value: string;
	note: string;
}


/******************* Defines *******************/

/*TaskType, AlarmType and CounterType are uint8 in Os.h, and 0xFF is INVALID_TASK*/
const MAX_OBJECTS = 255;

/*one bit per application mode in a uint32 mask*/
const MAX_APP_MODES = 32;

/*OS settings VanGoghTools' Os doesn't have: the value it must keep, and why*/
const UNSUPPORTED: readonly { name: string; id: string; keep: string; why: string }[] = [
	{ name: 'OsStatus', id: 'ECUC_Os_00046', keep: 'EXTENDED', why: 'VanGoghTools\' Os always checks the arguments of its services, as in EXTENDED status, so mistakes show up while learning' },
	{ name: 'OsStackMonitoring', id: 'ECUC_Os_00307', keep: 'false', why: 'the virtual ECU runs on the host\'s stack, there is no task stack to watch' },
	{ name: 'OsUseArti', id: 'ECUC_Os_00406', keep: 'false', why: 'there are no ARTI hooks yet' },
	{ name: 'OsUseGetServiceId', id: 'ECUC_Os_00047', keep: 'false', why: 'OSErrorGetServiceId isn\'t there yet' },
	{ name: 'OsUseParameterAccess', id: 'ECUC_Os_00048', keep: 'false', why: 'the OSError_<service>_<parameter> macros aren\'t there yet' },
];


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to write Os_Cfg.c, the pre-compile configuration source of Os
 * 								(SWS_BSWGeneral Table 5.1): the task, counter and alarm tables and the config set Os_Config
 * 	Parameters:                 - module: the Os module configuration
 * 								- file: the file Os is in, for the issues
 * 								- version: the tool version, written into the header
 * 	Returns:                    - { text, issues }: the file, or undefined with the reasons it can't be written
 * 	Preconditions:              - checkEcucValues found no errors, so every value is there and of its type
 * 	Side effects:               No side effects
 * 	Post Conditions:            The same configuration gives a byte-identical file (rule 11)
 * 	Synch/Asynch:               Synch.
 */
export function osConfigSource(module: EcucModuleValues, file: ModelFile, version: string): { text: string | undefined; issues: ModelIssue[] }
{
	const issues: ModelIssue[] = [];
	const error = (element: EcucContainerValue, message: string): void => { issues.push(issueAt(file, element.element, 'error', message)); };
	const { tasks, counters, alarms, modes } = objectsOf(module);
	const os = all(module).find((container) => definitionName(container) === 'OsOS');

	/*what our Os leaves out has to keep its "off" value*/
	for (const setting of UNSUPPORTED)
	{
		const container = all(module).find((item) => textOf(item, setting.name) !== undefined) ?? os;
		const value = textOf(container, setting.name);

		if ((container !== undefined) && (value !== undefined) && (value !== setting.keep) && !((setting.keep === 'false') && (value === '0')))
		{
			error(container, `${setting.name} = ${value}, but ${setting.why} [${setting.id}]. Set it to ${setting.keep}.`);
		}
	}

	/*TaskType, AlarmType and CounterType are uint8, the application mode mask a uint32*/
	for (const [kind, list, limit] of [['OsTask', tasks, MAX_OBJECTS], ['OsAlarm', alarms, MAX_OBJECTS], ['OsCounter', counters, MAX_OBJECTS], ['OsAppMode', modes, MAX_APP_MODES]] as const)
	{
		const extra = list[limit];

		if (extra !== undefined)
		{
			error(extra, `${module.path} has ${list.length} ${kind}s, but VanGoghTools' Os has room for ${limit}.`);
		}
	}

	/*[OSEK OS 2.2.3 4.2.2, 13.2.3.1] basic tasks of conformance class BCC1: one activation at a time*/
	for (const task of tasks.filter((item) => (numberOf(item, 'OsTaskActivation') ?? 1) !== 1))
	{
		error(task, `${task.path}: OsTaskActivation = ${numberOf(task, 'OsTaskActivation')}, but VanGoghTools' Os runs basic tasks of conformance class BCC1, which are activated once at a time (a second ActivateTask returns E_OS_LIMIT) [ECUC_Os_00074, OSEK OS 2.2.3 13.2.3.1]. Set it to 1.`);
	}

	/*[ECUC_Os_00255] the host's clock is the timer unit of a HARDWARE counter, so it needs the length of a tick*/
	for (const counter of counters.filter((item) => textOf(item, 'OsCounterType') === 'HARDWARE'))
	{
		const micros = Number(textOf(counter, 'OsSecondsPerTick') ?? 'NaN') * 1e6;

		if (!Number.isFinite(micros) || (micros < 1) || (Math.abs(micros - Math.round(micros)) > 1e-6))
		{
			error(counter, `${counter.path} is a HARDWARE counter, driven by the host's clock on the virtual ECU, so OsSecondsPerTick has to say how long a tick is, in whole microseconds (e.g. 0.001 for 1 ms) [ECUC_Os_00255, ECUC_Os_00030]. It is ${textOf(counter, 'OsSecondsPerTick') ?? 'missing'}.`);
		}
	}

	/*an alarm counts on one counter and activates one task [ECUC_Os_00005, ECUC_Os_00008]*/
	for (const alarm of alarms)
	{
		const counter = counters.find((item) => item.path === referenceOf(alarm, 'OsAlarmCounterRef'));
		const action = alarm.subContainers.find((item) => definitionName(item) === 'OsAlarmAction')?.subContainers[0];
		const autostart = alarm.subContainers.find((item) => definitionName(item) === 'OsAlarmAutostart');

		if (counter === undefined)
		{
			error(alarm, `${alarm.path}: OsAlarmCounterRef ${referenceOf(alarm, 'OsAlarmCounterRef') ?? '(none)'} isn't an OsCounter of ${module.path}, so the alarm has nothing to count on [ECUC_Os_00005].`);
		}

		if (!tasks.some((item) => item.path === referenceOf(action, 'OsAlarmActivateTaskRef')))
		{
			error(alarm, `${alarm.path}: its OsAlarmActivateTask doesn't refer to an OsTask of ${module.path}, so the alarm has no task to activate [ECUC_Os_00008].`);
		}

		if ((counter === undefined) || (autostart === undefined))
		{
			continue;
		}

		const max = numberOf(counter, 'OsCounterMaxAllowedValue') ?? 0;
		const minCycle = numberOf(counter, 'OsCounterMinCycle') ?? 0;
		const time = numberOf(autostart, 'OsAlarmAlarmTime') ?? 0;
		const cycle = numberOf(autostart, 'OsAlarmCycleTime') ?? 0;
		const relative = textOf(autostart, 'OsAlarmAutostartType') === 'RELATIVE';

		/*[SWS_Os_00304] a relative alarm can't expire after zero ticks; [OSEK OS 2.2.3 13.6.3.3, 13.6.3.4] nor after more than the counter holds*/
		if ((relative && (time === 0)) || (time > max))
		{
			error(autostart, `${autostart.path}: OsAlarmAlarmTime = ${time}, but a ${relative ? 'RELATIVE' : 'ABSOLUTE'} alarm on ${counter.shortName} needs ${relative ? '1' : '0'} to ${max} (OsCounterMaxAllowedValue)${relative ? '; SetRelAlarm refuses 0 with E_OS_VALUE [SWS_Os_00304]' : ''} [ECUC_Os_00010, OSEK OS 2.2.3 13.6.3.3].`);
		}

		/*[OSEK OS 2.2.3 13.6.3.3] a cycle is 0 (single alarm) or between OsCounterMinCycle and OsCounterMaxAllowedValue*/
		if ((cycle !== 0) && ((cycle < minCycle) || (cycle > max)))
		{
			error(autostart, `${autostart.path}: OsAlarmCycleTime = ${cycle}, but a cyclic alarm on ${counter.shortName} needs ${minCycle} (OsCounterMinCycle) to ${max} (OsCounterMaxAllowedValue), or 0 for a single alarm; SetRelAlarm refuses it with E_OS_VALUE [ECUC_Os_00012, OSEK OS 2.2.3 13.6.3.3].`);
		}
	}

	if (issues.length > 0)
	{
		return { text: undefined, issues };
	}

	return { text: sourceText(module, tasks, counters, alarms, modes, version), issues: [] };
}


/**
 * 	Description:                This Function is used to name the OS objects for Os_Cfg.h: each task, alarm, counter and
 * 								application mode is a #define of its index, named like its container, so TASK(Task_10ms)
 * 								and ActivateTask(Task_10ms) use one name [OSEK OS 2.2.3 13.2.5]; plus the counter
 * 								constants [OSEK OS 2.2.3 13.6.4] and RES_SCHEDULER when it's used [ECUC_Os_00049]
 * 	Parameters:                 - module: the Os module configuration
 * 	Returns:                    - OsSymbol[]: unsorted, the caller sorts the section
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Indexes in configuration order, the same order as the tables of Os_Cfg.c
 * 	Synch/Asynch:               Synch.
 */
export function osSymbols(module: EcucModuleValues): OsSymbol[]
{
	const { tasks, counters, alarms, modes } = objectsOf(module);
	const index = (list: readonly EcucContainerValue[], note: string): OsSymbol[] => list.map((item, position) => ({ name: item.shortName, value: `${position}u`, note }));
	const constants = counters.flatMap((counter) => [
		{ name: `OSMAXALLOWEDVALUE_${counter.shortName}`, value: `${numberOf(counter, 'OsCounterMaxAllowedValue') ?? 0}u`, note: '[ECUC_Os_00027, OSEK OS 2.2.3 13.6.4]' },
		{ name: `OSMINCYCLE_${counter.shortName}`, value: `${numberOf(counter, 'OsCounterMinCycle') ?? 0}u`, note: '[ECUC_Os_00028, OSEK OS 2.2.3 13.6.4]' },
		{ name: `OSTICKSPERBASE_${counter.shortName}`, value: `${numberOf(counter, 'OsCounterTicksPerBase') ?? 0}u`, note: '[ECUC_Os_00029, OSEK OS 2.2.3 13.6.4]' },
	]);
	const scheduler = all(module).some((item) => ['true', '1'].includes(textOf(item, 'OsUseResScheduler') ?? ''));

	return [
		...index(tasks, '[ECUC_Os_00073] OsTask'),
		...index(alarms, '[ECUC_Os_00003] OsAlarm'),
		...index(counters, '[ECUC_Os_00026] OsCounter'),
		...index(modes, '[ECUC_Os_00022] OsAppMode'),
		...constants,
		...(scheduler ? [{ name: 'RES_SCHEDULER', value: '0u', note: '[ECUC_Os_00049] OsUseResScheduler' }] : []),
	];
}


/******************* Helpers *******************/

/*every container of the module, depth first*/
function all(module: EcucModuleValues): EcucContainerValue[]
{
	const walk = (container: EcucContainerValue): EcucContainerValue[] => [container, ...container.subContainers.flatMap(walk)];

	return module.containers.flatMap(walk);
}


/*the module's tasks, counters, alarms and application modes, in configuration order: their index is their identifier*/
function objectsOf(module: EcucModuleValues): { tasks: EcucContainerValue[]; counters: EcucContainerValue[]; alarms: EcucContainerValue[]; modes: EcucContainerValue[] }
{
	const top = (name: string): EcucContainerValue[] => module.containers.filter((container) => definitionName(container) === name);

	return { tasks: top('OsTask'), counters: top('OsCounter'), alarms: top('OsAlarm'), modes: top('OsAppMode') };
}


/*a uint32 mask with one bit per application mode a container's references name*/
function modeMask(container: EcucContainerValue | undefined, reference: string, modes: readonly EcucContainerValue[]): string
{
	const bits = (container?.references ?? []).filter((item) => lastName(item.definitionPath ?? '') === reference).reduce((mask, item) =>
	{
		const position = modes.findIndex((mode) => mode.path === item.valuePath);

		return (position < 0) ? mask : (mask | (2 ** position));
	}, 0);

	return `0x${(bits >>> 0).toString(16).toUpperCase().padStart(8, '0')}u`;
}


/*the whole Os_Cfg.c*/
function sourceText(module: EcucModuleValues, tasks: readonly EcucContainerValue[], counters: readonly EcucContainerValue[], alarms: readonly EcucContainerValue[], modes: readonly EcucContainerValue[], version: string): string
{
	const taskLines = tasks.map((task, position) =>
	{
		const autostart = task.subContainers.find((item) => definitionName(item) === 'OsTaskAutostart');

		return `\t/*${position}: ${task.shortName}*/\n\t{ Os_Task_${task.shortName}, ${numberOf(task, 'OsTaskPriority') ?? 0}u, OS_SCHEDULE_${textOf(task, 'OsTaskSchedule') ?? 'FULL'}, ${modeMask(autostart, 'OsTaskAppModeRef', modes)} }`;
	});
	const counterLines = counters.map((counter, position) =>
	{
		const hardware = textOf(counter, 'OsCounterType') === 'HARDWARE';
		const micros = hardware ? Math.round(Number(textOf(counter, 'OsSecondsPerTick')) * 1e6) : 0;

		return `\t/*${position}: ${counter.shortName}*/\n\t{ ${numberOf(counter, 'OsCounterMaxAllowedValue') ?? 0}u, ${numberOf(counter, 'OsCounterTicksPerBase') ?? 0}u, ${numberOf(counter, 'OsCounterMinCycle') ?? 0}u, OS_COUNTER_${hardware ? 'HARDWARE' : 'SOFTWARE'}, ${micros}u }`;
	});
	const alarmLines = alarms.map((alarm, position) =>
	{
		const action = alarm.subContainers.find((item) => definitionName(item) === 'OsAlarmAction')?.subContainers[0];
		const autostart = alarm.subContainers.find((item) => definitionName(item) === 'OsAlarmAutostart');
		const counter = counters.findIndex((item) => item.path === referenceOf(alarm, 'OsAlarmCounterRef'));
		const task = tasks.findIndex((item) => item.path === referenceOf(action, 'OsAlarmActivateTaskRef'));
		const type = (autostart === undefined) ? 'NONE' : (textOf(autostart, 'OsAlarmAutostartType') ?? 'RELATIVE');

		return `\t/*${position}: ${alarm.shortName}, activates ${tasks[task]?.shortName ?? '?'}*/\n\t{ ${counter}u, ${task}u, OS_AUTOSTART_${type}, ${numberOf(autostart, 'OsAlarmAlarmTime') ?? 0}u, ${numberOf(autostart, 'OsAlarmCycleTime') ?? 0}u, ${modeMask(autostart, 'OsAlarmAppModeRef', modes)} }`;
	});
	const table = (type: string, name: string, intro: string, lines: readonly string[]): string => ((lines.length === 0) ? '/*none in this configuration*/' : `${intro}\nstatic const ${type} ${name}[${lines.length}] =\n{\n${lines.join(',\n')}\n};`);
	const state = (type: string, name: string, count: number): string => ((count === 0) ? '' : `\nstatic ${type} ${name}[${count}];\n`);
	const pointer = (count: number, name: string): string => ((count === 0) ? 'NULL_PTR' : name);

	return `${fileHeader('Os_Cfg.c', version)}/*the pre-compile configuration source of ${module.path} (SWS_BSWGeneral Table 5.1)*/

/******************* Includes *******************/

/*TASK(), the OS types and the object names of Os_Cfg.h*/
#include "Os.h"

/*Os_Task_t, Os_Counter_t, Os_Alarm_t, Os_ConfigType and the OS_* table values*/
#include "Os_Prv.h"


/******************* Task bodies *******************/

${(tasks.length === 0) ? '/*none in this configuration*/' : `/*[OSEK OS 2.2.3 13.2.5] the RTE or the application defines each body with TASK(<name>)*/\n${tasks.map((task) => `TASK(${task.shortName});`).join('\n')}`}


/******************* Tasks *******************/

${table('Os_Task_t', 'Os_astTasks', '/*[ECUC_Os_00073] index = the task\'s name in Os_Cfg.h: body, OsTaskPriority (0 is the lowest), OsTaskSchedule and the\n  application modes it autostarts in, one bit per OsAppMode [ECUC_Os_00075, 00076, 00080]*/', taskLines)}
${state('Os_TaskState_t', 'Os_astTaskStates', tasks.length)}

/******************* Counters *******************/

${table('Os_Counter_t', 'Os_astCounters', '/*[ECUC_Os_00026] index = the counter\'s name in Os_Cfg.h: OsCounterMaxAllowedValue, OsCounterTicksPerBase, OsCounterMinCycle,\n  OsCounterType and, for a HARDWARE counter, the microseconds of one tick (OsSecondsPerTick) [ECUC_Os_00027 - 00030, 00255]*/', counterLines)}
${state('Os_CounterState_t', 'Os_astCounterStates', counters.length)}

/******************* Alarms *******************/

${table('Os_Alarm_t', 'Os_astAlarms', '/*[ECUC_Os_00003] index = the alarm\'s name in Os_Cfg.h: counter, task it activates, OsAlarmAutostartType, OsAlarmAlarmTime,\n  OsAlarmCycleTime and the application modes it autostarts in [ECUC_Os_00005, 00008 - 00013]*/', alarmLines)}
${state('Os_AlarmState_t', 'Os_astAlarmStates', alarms.length)}

/******************* Config set *******************/

/*what the Os works with; everything here is pre-compile*/
const Os_ConfigType Os_Config =
{
	${tasks.length}u, /* tasks */
	${pointer(tasks.length, 'Os_astTasks')},
	${pointer(tasks.length, 'Os_astTaskStates')},
	${counters.length}u, /* counters */
	${pointer(counters.length, 'Os_astCounters')},
	${pointer(counters.length, 'Os_astCounterStates')},
	${alarms.length}u, /* alarms */
	${pointer(alarms.length, 'Os_astAlarms')},
	${pointer(alarms.length, 'Os_astAlarmStates')},
	${modes.length}u /* application modes [ECUC_Os_00022] */
};
`;
}
