/***************************************************************************************************
 * @file:           behavior.ts
 * @brief:          SWC internal behavior: reads runnables, RTE events and data access, and checks them
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     08:09 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { findChild } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import { issueAt } from './load.js';
import type { ArModel, ModelIssue, PortPrototype, RteEvent, RunnableEntity, SwcInternalBehavior, VariableAccess } from './types.js';
import { childrenOf, childText, readSwComponentTypes, shortNameOf } from './views.js';


/******************* Constants *******************/

/*the access roles of a runnable: which list it lands in, which ports it needs and which rule says so*/
const ACCESS_ROLES = {
	'DATA-READ-ACCESSS': { field: 'dataReadAccesses', label: 'read access', needs: 'required', rule: 'constr_2002' },
	'DATA-WRITE-ACCESSS': { field: 'dataWriteAccesses', label: 'write access', needs: 'provided', rule: 'constr_2003' },
	'DATA-SEND-POINTS': { field: 'dataSendPoints', label: 'send point', needs: 'provided', rule: 'constr_2004' },
	'DATA-RECEIVE-POINT-BY-ARGUMENTS': { field: 'dataReceivePointsByArgument', label: 'receive point', needs: 'required', rule: 'constr_2005' },
	'DATA-RECEIVE-POINT-BY-VALUES': { field: 'dataReceivePointsByValue', label: 'receive point', needs: 'required', rule: 'constr_2005' },
} as const;

type AccessRole = keyof typeof ACCESS_ROLES;

/*the event kinds we model so far, anything else is listed as 'other'*/
const EVENT_KINDS: Readonly<Record<string, RteEvent['kind']>> = {
	'INIT-EVENT': 'init',
	'TIMING-EVENT': 'timing',
	'DATA-RECEIVED-EVENT': 'dataReceived',
};

/*interfaces that carry data elements a runnable can read, write, send or receive*/
const DATA_INTERFACE_TAGS: ReadonlySet<string> = new Set(['SENDER-RECEIVER-INTERFACE', 'NV-DATA-INTERFACE']);


/******************* Reading *******************/

/**
 * 	Description:                This Function is used to read every SWC's internal behavior
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - SwcInternalBehavior[]: in SWC order, then document order
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Paths are taken as written, checkReferences() reports the ones that don't resolve
 * 	Synch/Asynch:               Synch.
 */
export function readInternalBehaviors(model: ArModel): SwcInternalBehavior[]
{
	const behaviors: SwcInternalBehavior[] = [];

	for (const swc of readSwComponentTypes(model))
	{
		for (const element of childrenOf(findChild(swc.element, 'INTERNAL-BEHAVIORS')))
		{
			if (element.name !== 'SWC-INTERNAL-BEHAVIOR')
			{
				continue;
			}

			const shortName = shortNameOf(element);
			const path = `${swc.path}/${shortName}`;

			behaviors.push({
				shortName,
				path,
				swcPath: swc.path,
				runnables: childrenOf(findChild(element, 'RUNNABLES')).filter((child) => child.name === 'RUNNABLE-ENTITY').map((child) => readRunnable(child, path)),
				events: childrenOf(findChild(element, 'EVENTS')).map((child) => readEvent(child, path)),
				element,
			});
		}
	}

	return behaviors;
}


/*one RUNNABLE-ENTITY with all its variable accesses sorted into their roles*/
function readRunnable(element: XmlElement, behaviorPath: string): RunnableEntity
{
	const shortName = shortNameOf(element);
	const interval = Number(childText(element, 'MINIMUM-START-INTERVAL') ?? Number.NaN);
	const concurrent = childText(element, 'CAN-BE-INVOKED-CONCURRENTLY');

	const runnable: RunnableEntity = {
		shortName,
		path: `${behaviorPath}/${shortName}`,
		symbol: childText(element, 'SYMBOL') || undefined,
		minimumStartInterval: Number.isFinite(interval) ? interval : undefined,

		/*xsd:boolean allows true/false and 1/0*/
		canBeInvokedConcurrently: (concurrent === undefined) ? undefined : ((concurrent === 'true') || (concurrent === '1')),
		dataReadAccesses: [],
		dataWriteAccesses: [],
		dataSendPoints: [],
		dataReceivePointsByArgument: [],
		dataReceivePointsByValue: [],
		element,
	};

	for (const role of Object.keys(ACCESS_ROLES) as AccessRole[])
	{
		runnable[ACCESS_ROLES[role].field] = childrenOf(findChild(element, role)).filter((child) => child.name === 'VARIABLE-ACCESS').map(readAccess);
	}

	return runnable;
}


/*a VARIABLE-ACCESS, the port and data element come from ACCESSED-VARIABLE/AUTOSAR-VARIABLE-IREF*/
function readAccess(element: XmlElement): VariableAccess
{
	const iref = findChild(findChild(element, 'ACCESSED-VARIABLE') ?? element, 'AUTOSAR-VARIABLE-IREF');

	return {
		shortName: shortNameOf(element),
		portPath: (iref === undefined) ? undefined : childText(iref, 'PORT-PROTOTYPE-REF'),
		dataElementPath: (iref === undefined) ? undefined : childText(iref, 'TARGET-DATA-PROTOTYPE-REF'),
		element,
	};
}


/*any child of EVENTS, the kinds we know get their details read*/
function readEvent(element: XmlElement, behaviorPath: string): RteEvent
{
	const shortName = shortNameOf(element);
	const period = Number(childText(element, 'PERIOD') ?? Number.NaN);
	const iref = findChild(element, 'DATA-IREF');

	return {
		shortName,
		path: `${behaviorPath}/${shortName}`,
		kind: EVENT_KINDS[element.name] ?? 'other',
		tag: element.name,
		startOnEventPath: childText(element, 'START-ON-EVENT-REF'),
		periodSeconds: Number.isFinite(period) ? period : undefined,
		portPath: (iref === undefined) ? undefined : childText(iref, 'CONTEXT-R-PORT-REF'),
		dataElementPath: (iref === undefined) ? undefined : childText(iref, 'TARGET-DATA-ELEMENT-REF'),
		element,
	};
}


/******************* Checking *******************/

/**
 * 	Description:                This Function is used to check every internal behavior against the SWC template rules
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - ModelIssue[]: one per broken rule, each citing its spec ID
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Paths that don't resolve are skipped, checkReferences() already reports them
 * 	Synch/Asynch:               Synch.
 */
export function checkBehaviors(model: ArModel): ModelIssue[]
{
	const issues: ModelIssue[] = [];
	const swcs = readSwComponentTypes(model);

	/*every port by path, with the SWC it belongs to*/
	const ports = new Map<string, { port: PortPrototype; swcPath: string }>();

	for (const swc of swcs)
	{
		for (const port of swc.ports)
		{
			ports.set(port.path, { port, swcPath: swc.path });
		}
	}

	for (const behavior of readInternalBehaviors(model))
	{
		const file = model.byPath.get(behavior.swcPath)?.[0]?.file;
		const swc = swcs.find((candidate) => candidate.path === behavior.swcPath);

		if ((file === undefined) || (swc === undefined))
		{
			continue;
		}

		const report = (element: XmlElement, message: string): void => { issues.push(issueAt(file, element, 'error', message)); };

		/*[TPS_SWCT_01098] compositions only wire other SWCs together, they have no code of their own*/
		if (swc.kind === 'COMPOSITION-SW-COMPONENT-TYPE')
		{
			report(behavior.element, `"${behavior.shortName}" belongs to the composition "${swc.shortName}", but only atomic SWC types can have runnables. A composition just connects other SWCs [TPS_SWCT_01098].`);
		}

		for (const runnable of behavior.runnables)
		{
			/*[constr_1936] the symbol is the C function the RTE calls*/
			if (runnable.symbol === undefined)
			{
				report(runnable.element, `runnable "${runnable.shortName}" has no <SYMBOL>. The symbol is the C function name the RTE calls, so it must exist before the RTE contract headers are generated [constr_1936].`);
			}

			for (const role of Object.keys(ACCESS_ROLES) as AccessRole[])
			{
				for (const access of runnable[ACCESS_ROLES[role].field])
				{
					checkAccess(access, role, behavior, model, ports, report);
				}
			}
		}

		const runnablePaths = new Set(behavior.runnables.map((runnable) => runnable.path));

		for (const event of behavior.events)
		{
			checkEvent(event, behavior, runnablePaths, model, ports, report);
		}
	}

	return issues;
}


/******************* Helpers *******************/

type Report = (element: XmlElement, message: string) => void;


/**
 * 	Description:                This Function is used to check one variable access: presence, port owner, direction,
 * 								interface kind and data element, stopping at the first problem
 * 	Parameters:                 - access: the access, role: which list it's in, behavior: its owner
 * 								- model: to resolve paths, ports: every port with its SWC, report: where problems go
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               May report one issue
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkAccess(access: VariableAccess, role: AccessRole, behavior: SwcInternalBehavior, model: ArModel, ports: ReadonlyMap<string, { port: PortPrototype; swcPath: string }>, report: Report): void
{
	const { label, needs, rule } = ACCESS_ROLES[role];
	const accessed = findChild(access.element, 'ACCESSED-VARIABLE');

	/*[constr_1954] without ACCESSED-VARIABLE the access doesn't say what it touches*/
	if (accessed === undefined)
	{
		report(access.element, `variable access "${access.shortName}" has no <ACCESSED-VARIABLE>, so it doesn't say which port data it uses [constr_1954].`);
		return;
	}

	const iref = findChild(accessed, 'AUTOSAR-VARIABLE-IREF');
	const portRef = (iref === undefined) ? undefined : findChild(iref, 'PORT-PROTOTYPE-REF');
	const dataRef = (iref === undefined) ? undefined : findChild(iref, 'TARGET-DATA-PROTOTYPE-REF');
	const found = (access.portPath === undefined) ? undefined : ports.get(access.portPath);

	/*a path that doesn't resolve was already reported by checkReferences*/
	if ((portRef === undefined) || (found === undefined))
	{
		return;
	}

	/*[TPS_GST_00162] the instance reference starts at this SWC, so the port has to be one of its own*/
	if (found.swcPath !== behavior.swcPath)
	{
		report(portRef, `"${access.shortName}" uses port "${found.port.path}", which belongs to another SWC. A runnable can only use the ports of its own SWC, the instance reference starts there [TPS_GST_00162].`);
		return;
	}

	const { port } = found;
	const directionOk = (port.direction === 'providedRequired') || ((needs === 'required') ? (port.direction === 'required') : (port.direction === 'provided'));

	/*[constr_2002/2003/2004/2005] reading needs an R/PR port, writing and sending a P/PR port*/
	if (!directionOk)
	{
		const portKind = (port.direction === 'provided') ? 'P' : 'R';
		const wanted = (needs === 'required') ? 'an R or PR port' : 'a P or PR port';
		report(portRef, `"${access.shortName}" is a ${label} but "${port.shortName}" is a ${portKind} port. A ${label} needs ${wanted} [${rule}].`);
		return;
	}

	const interfaceTag = (port.interfacePath === undefined) ? undefined : model.byPath.get(port.interfacePath)?.[0]?.element.name;

	if ((interfaceTag !== undefined) && !DATA_INTERFACE_TAGS.has(interfaceTag))
	{
		report(portRef, `"${access.shortName}" is a ${label} on port "${port.shortName}", which is typed by a <${interfaceTag}>. A ${label} needs a port typed by a sender/receiver or NV data interface [${rule}].`);
		return;
	}

	if (dataRef !== undefined)
	{
		checkDataInInterface(access.dataElementPath, port, dataRef, model, report);
	}
}


/*[TPS_GST_00162] the target of an instance ref must be reachable through its context, here: be a data element of the port's interface*/
function checkDataInInterface(dataPath: string | undefined, port: PortPrototype, dataRef: XmlElement, model: ArModel, report: Report): void
{
	if ((dataPath === undefined) || (port.interfacePath === undefined) || !model.byPath.has(dataPath) || !model.byPath.has(port.interfacePath))
	{
		return;
	}

	if (dataPath.slice(0, dataPath.lastIndexOf('/')) !== port.interfacePath)
	{
		report(dataRef, `"${dataPath}" isn't a data element of "${port.interfacePath}", the interface of port "${port.shortName}". The target of an instance reference must be reachable through the port it's referenced with [TPS_GST_00162].`);
	}
}


/**
 * 	Description:                This Function is used to check one RTE event: what it needs for its kind, and what it starts
 * 	Parameters:                 - event: the event, behavior: its owner, runnablePaths: that behavior's runnables
 * 								- model: to resolve paths, ports: every port with its SWC, report: where problems go
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               May report issues
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkEvent(event: RteEvent, behavior: SwcInternalBehavior, runnablePaths: ReadonlySet<string>, model: ArModel, ports: ReadonlyMap<string, { port: PortPrototype; swcPath: string }>, report: Report): void
{
	if (event.kind === 'timing')
	{
		const period = findChild(event.element, 'PERIOD');

		/*[constr_2031] a timer needs a real period*/
		if (period === undefined)
		{
			report(event.element, `timing event "${event.shortName}" has no <PERIOD>. A timing event needs a period in seconds greater than 0, e.g. <PERIOD>0.01</PERIOD> for 10 ms [constr_2031].`);
		}

		else if ((event.periodSeconds === undefined) || (event.periodSeconds <= 0))
		{
			report(period, `timing event "${event.shortName}" has period "${childText(event.element, 'PERIOD') ?? ''}", but it must be a number of seconds greater than 0, e.g. 0.01 for 10 ms [constr_2031].`);
		}
	}

	if (event.kind === 'dataReceived')
	{
		const iref = findChild(event.element, 'DATA-IREF');

		/*[constr_1943] the event must say which data it waits for*/
		if (iref === undefined)
		{
			report(event.element, `data-received event "${event.shortName}" has no <DATA-IREF>, so it doesn't say which port and data element it waits for [constr_1943].`);
		}

		else
		{
			const found = (event.portPath === undefined) ? undefined : ports.get(event.portPath);
			const portRef = findChild(iref, 'CONTEXT-R-PORT-REF');
			const dataRef = findChild(iref, 'TARGET-DATA-ELEMENT-REF');

			if ((found !== undefined) && (portRef !== undefined) && (found.swcPath !== behavior.swcPath))
			{
				report(portRef, `event "${event.shortName}" waits on port "${found.port.path}", which belongs to another SWC. An event can only use the ports of its own SWC, the instance reference starts there [TPS_GST_00162].`);
			}

			else if ((found !== undefined) && (dataRef !== undefined))
			{
				checkDataInInterface(event.dataElementPath, found.port, dataRef, model, report);
			}
		}
	}

	/*[TPS_SWCT_01314, TPS_SWCT_01317] the RTE starts the runnable the event names, it has to be one of this behavior's*/
	const start = findChild(event.element, 'START-ON-EVENT-REF');

	if ((start !== undefined) && (event.startOnEventPath !== undefined) && model.byPath.has(event.startOnEventPath) && !runnablePaths.has(event.startOnEventPath))
	{
		report(start, `event "${event.shortName}" starts "${event.startOnEventPath}", which isn't a runnable of "${behavior.path}". An event can only start runnables of its own SWC's behavior [TPS_SWCT_01314, TPS_SWCT_01317].`);
	}
}

