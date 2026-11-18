/***************************************************************************************************
 * @file:           rte.ts
 * @brief:          Checks the RTE configuration: every RTE event of an instance mapped onto a task that fits it
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           17-11-2026
 * Last Update:     10:14 PM, Wednesday, November 18, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readInternalBehaviors } from './behavior.js';
import { extractEcu } from './extract.js';
import { readSystemMappings } from './mapping.js';
import { issueAt } from './load.js';
import { parseInteger, readEcuInstances } from './system.js';
import type { ArModel, EcucContainerValue, ModelFile, ModelIssue, RteEvent } from './types.js';
import { childText, lastName, readEcucModuleValues } from './views.js';


/******************* Types *******************/

/*one RteEventToTaskMapping, read once: which events, which task, which position, which alarm*/
interface Mapping
{
	container: EcucContainerValue;
	eventRefs: { path: string; element: EcucContainerValue['references'][number]['element'] }[];
	taskPath: string | undefined;
	alarm: EcucContainerValue['references'][number] | undefined;
	position: { value: number; element: EcucContainerValue['parameters'][number]['element'] } | undefined;
}


/******************* Constants *******************/

/*how close a quotient has to be to a whole number, periods are written in seconds (0.01) and floats aren't exact*/
const EPSILON = 1e-9;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to check every Rte module configuration against its Os configuration
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - ModelIssue[]: an unmapped event is a warning (a config is built step by step),
 * 								  everything else is an error
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            References that don't resolve are skipped, checkReferences() reports them
 * 	Synch/Asynch:               Synch.
 */
export function checkRteConfig(model: ArModel): ModelIssue[]
{
	const issues: ModelIssue[] = [];
	const eventsOfType = new Map<string, RteEvent[]>();

	for (const behavior of readInternalBehaviors(model))
	{
		eventsOfType.set(behavior.swcPath, [...(eventsOfType.get(behavior.swcPath) ?? []), ...behavior.events]);
	}

	const received = receivedData(model);

	for (const module of readEcucModuleValues(model).filter((item) => lastName(item.definitionPath ?? '') === 'Rte'))
	{
		/*the signal mappings this Rte's COM callbacks are configured for [ECUC_Com_10025]*/
		const reported = new Set(module.containers.filter((item) => lastName(item.definitionPath ?? '') === 'RteComUser')
			.flatMap((user) => user.subContainers).flatMap((cnf) => cnf.subContainers)
			.filter((item) => lastName(item.definitionPath ?? '') === 'ComUserSignal')
			.map((item) => referenceTo(item, 'ComUserSystemTemplateSystemSignalRef')?.valuePath));

		const file = model.byPath.get(module.path)?.[0]?.file;

		if (file === undefined)
		{
			continue;
		}

		/*task path → the mapping that took each position, across every instance of this module*/
		const positions = new Map<string, Map<number, string>>();

		for (const instance of module.containers.filter((item) => lastName(item.definitionPath ?? '') === 'RteSwComponentInstance'))
		{
			const prototypePath = referenceTo(instance, 'RteSoftwareComponentInstanceRef')?.valuePath;
			const prototype = (prototypePath === undefined) ? undefined : model.byPath.get(prototypePath)?.[0];
			const typePath = (prototype === undefined) ? undefined : childText(prototype.element, 'TYPE-TREF');

			if (typePath === undefined)
			{
				continue;
			}

			const events = eventsOfType.get(typePath) ?? [];
			const mappings = instance.subContainers.filter((item) => lastName(item.definitionPath ?? '') === 'RteEventToTaskMapping').map(readMapping);

			for (const mapping of mappings)
			{
				checkMapping(model, file, { instance: instance.shortName, typePath, events }, mapping, positions, issues);
			}

			/*[SWS_Rte_02254] every event that starts a runnable needs a mapping, the RTE can't run it otherwise*/
			const mapped = new Set(mappings.flatMap((mapping) => mapping.eventRefs.map((item) => item.path)));
			const missing = events.filter((event) => (event.startOnEventPath !== undefined) && !mapped.has(event.path));

			/*[SWS_Rte_01292] data from another ECU arrives through COM, which only tells the RTE about signals with a ComUserSignal*/
			for (const event of events.filter((item) => (item.kind === 'dataReceived') && mapped.has(item.path)))
			{
				const name = `${instance.shortName}/${lastName(event.portPath ?? '')}/${lastName(event.dataElementPath ?? '')}`;
				const signals = received.get(name) ?? [];

				if ((signals.length > 0) && !signals.some((mappingPath) => reported.has(mappingPath)))
				{
					issues.push(issueAt(file, instance.element, 'warning', `${event.path} waits for ${name}, which comes from another ECU (${signals.join(', ')}), but no ComUserSignal of RteComUser reports that signal, so COM never calls Rte_COMCbk for it and the runnable never starts. Add a ComUserSignal with ComUserSystemTemplateSystemSignalRef to it ("vgt config derive" writes it) [SWS_Rte_01292, SWS_Rte_04616].`));
				}
			}

			if (missing.length > 0)
			{
				issues.push(issueAt(file, instance.element, 'warning', `RTE instance ${instance.shortName} (${prototypePath ?? ''}) doesn't map ${missing.map((event) => event.path).join(', ')} onto a task, so the RTE can't run ${(missing.length === 1) ? 'its runnable' : 'their runnables'}. Add an RteEventToTaskMapping for each ("vgt config derive" writes them) [SWS_Rte_02254].`));
			}
		}
	}

	return issues;
}


/******************* Mappings *******************/

/**
 * 	Description:                This Function is used to check one RteEventToTaskMapping
 * 	Parameters:                 - model: the loaded model
 * 								- file: the file the Rte configuration is in
 * 								- owner: the instance's name, its component type and that type's events
 * 								- mapping: the mapping, read by readMapping()
 * 								- positions: positions taken so far per task (updated here)
 * 								- issues: where problems go
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Adds to positions and issues
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkMapping(model: ArModel, file: ModelFile, owner: { instance: string; typePath: string; events: readonly RteEvent[] }, mapping: Mapping, positions: Map<string, Map<number, string>>, issues: ModelIssue[]): void
{
	const task = (mapping.taskPath === undefined) ? undefined : model.byPath.get(mapping.taskPath)?.[0];
	const taskContainer = (task === undefined) ? undefined : findContainer(model, mapping.taskPath ?? '');
	const taskPeriod = (taskContainer === undefined) ? undefined : Number(parameterOf(taskContainer, 'OsTaskPeriod') ?? NaN);

	for (const eventRef of mapping.eventRefs)
	{
		const event = owner.events.find((item) => item.path === eventRef.path);

		/*[ECUC_Rte_09005, ECUC_Rte_09019] an instance maps the events of its own component type*/
		if (event === undefined)
		{
			const own = owner.events.map((item) => lastName(item.path)).join(', ') || 'none';

			issues.push(issueAt(file, eventRef.element, 'error', `Mapping ${mapping.container.shortName} of instance ${owner.instance} refers to "${eventRef.path}", which isn't an event of ${owner.typePath}. An RteSwComponentInstance only maps the events of its own component type; ${lastName(owner.typePath)} has: ${own} [ECUC_Rte_09005, ECUC_Rte_09019].`));
			continue;
		}

		/*[SWS_Rte_CONSTR_09123] a periodic task can only run a timing event every n-th time it runs*/
		if ((event.periodSeconds !== undefined) && (taskPeriod !== undefined) && Number.isFinite(taskPeriod) && (taskPeriod > 0))
		{
			const ratio = event.periodSeconds / taskPeriod;

			if ((ratio < 1 - EPSILON) || (Math.abs(ratio - Math.round(ratio)) > EPSILON))
			{
				issues.push(issueAt(file, eventRef.element, 'error', `${lastName(event.path)} runs every ${event.periodSeconds} s, but task ${lastName(mapping.taskPath ?? '')} runs every ${taskPeriod} s (OsTaskPeriod), and ${event.periodSeconds} isn't a whole multiple of ${taskPeriod}. Map it to a task whose period divides it [SWS_Rte_CONSTR_09123].`));
			}
		}
	}

	/*[SWS_Rte_07517, ECUC_Rte_09023] the position is the order inside the task, two at the same one leave it open*/
	if ((mapping.taskPath !== undefined) && (mapping.position !== undefined))
	{
		const taken = positions.get(mapping.taskPath) ?? new Map<number, string>();
		const other = taken.get(mapping.position.value);

		if (other !== undefined)
		{
			issues.push(issueAt(file, mapping.container.element, 'error', `Mapping ${mapping.container.shortName} has RtePositionInTask ${mapping.position.value} in task ${lastName(mapping.taskPath)}, but ${other} already has that position, so their order is undefined. Give each runnable of a task its own position [SWS_Rte_07517, ECUC_Rte_09023].`));
		}

		else
		{
			taken.set(mapping.position.value, mapping.container.shortName);
			positions.set(mapping.taskPath, taken);
		}
	}

	/*[ECUC_Rte_09024] the alarm named here is the one activating the task the event runs in*/
	const alarm = (mapping.alarm?.valuePath === undefined) ? undefined : findContainer(model, mapping.alarm.valuePath);
	const activates = alarm?.subContainers.flatMap((action) => action.subContainers).map((choice) => referenceTo(choice, 'OsAlarmActivateTaskRef')?.valuePath).find((path) => path !== undefined);

	if ((mapping.alarm !== undefined) && (activates !== undefined) && (mapping.taskPath !== undefined) && (activates !== mapping.taskPath))
	{
		issues.push(issueAt(file, mapping.alarm.element, 'error', `Mapping ${mapping.container.shortName} says alarm ${lastName(mapping.alarm.valuePath ?? '')} activates its task ${lastName(mapping.taskPath)}, but that alarm activates ${activates}. Reference the alarm whose OsAlarmActivateTaskRef is ${mapping.taskPath} [ECUC_Rte_09024].`));
	}
}


/*the events, task, alarm and position of one RteEventToTaskMapping container*/
function readMapping(container: EcucContainerValue): Mapping
{
	const position = container.parameters.find((item) => lastName(item.definitionPath ?? '') === 'RtePositionInTask');
	const value = parseInteger(position?.value);

	return {
		container,
		eventRefs: container.references.filter((item) => (lastName(item.definitionPath ?? '') === 'RteEventRef') && (item.valuePath !== undefined)).map((item) => ({ path: item.valuePath ?? '', element: item.element })),
		taskPath: referenceTo(container, 'RteMappedToTaskRef')?.valuePath,
		alarm: referenceTo(container, 'RteUsedOsAlarmRef'),
		position: ((position === undefined) || (value === undefined)) ? undefined : { value, element: position.element },
	};
}


/******************* Helpers *******************/

/*"Component/Port/Data" → the I-SIGNAL-TO-I-PDU-MAPPINGs that bring it from another ECU, over every ECU of the model*/
function receivedData(model: ArModel): Map<string, string[]>
{
	const found = new Map<string, string[]>();

	/*without a SYSTEM no data crosses ECUs, and extractEcu() would refuse*/
	if (readSystemMappings(model).length === 0)
	{
		return found;
	}

	for (const ecu of readEcuInstances(model))
	{
		for (const signal of extractEcu(model, ecu.path).frames.filter((frame) => frame.direction === 'received').flatMap((frame) => frame.pdus).flatMap((pdu) => pdu.signals))
		{
			for (const data of signal.data)
			{
				found.set(data.name, [...(found.get(data.name) ?? []), signal.mappingPath]);
			}
		}
	}

	return found;
}

/*the first reference value of a definition (by short name) in a container*/
function referenceTo(container: EcucContainerValue, definition: string): EcucContainerValue['references'][number] | undefined
{
	return container.references.find((item) => lastName(item.definitionPath ?? '') === definition);
}


/*the value of a parameter (by definition short name) in a container*/
function parameterOf(container: EcucContainerValue, definition: string): string | undefined
{
	return container.parameters.find((item) => lastName(item.definitionPath ?? '') === definition)?.value;
}


/*the container value at a path, searched through every module configuration*/
function findContainer(model: ArModel, path: string): EcucContainerValue | undefined
{
	const search = (containers: readonly EcucContainerValue[]): EcucContainerValue | undefined =>
	{
		for (const container of containers)
		{
			if (container.path === path)
			{
				return container;
			}

			const inner = path.startsWith(`${container.path}/`) ? search(container.subContainers) : undefined;

			if (inner !== undefined)
			{
				return inner;
			}
		}

		return undefined;
	};

	return search(readEcucModuleValues(model).filter((module) => path.startsWith(`${module.path}/`)).flatMap((module) => module.containers));
}
