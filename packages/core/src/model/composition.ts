/***************************************************************************************************
 * @file:           composition.ts
 * @brief:          Reads compositions (component prototypes, assembly connectors) and checks them against TPS_SWCT
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     01:48 PM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { findChild } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import { issueAt } from './load.js';
import type { ArModel, AssemblyConnector, ComponentPrototype, Composition, ModelIssue, PortInstanceRef, PortPrototype } from './types.js';
import { childrenOf, childText, readSenderReceiverInterfaces, readSwComponentTypes, shortNameOf } from './views.js';


/******************* Constants *******************/

/*interfaces that carry data, they count as one kind when connecting [constr_1036]*/
const DATA_INTERFACE_TAGS: ReadonlySet<string> = new Set(['SENDER-RECEIVER-INTERFACE', 'NV-DATA-INTERFACE']);


/******************* Types *******************/

/*one connector side after resolving: the prototype, its composition, the port and its SWC*/
interface Side
{
	proto: ComponentPrototype;
	compositionPath: string;
	port: PortPrototype;
	swcPath: string;
	contextRef: XmlElement;
	portRef: XmlElement;
}

type Report = (element: XmlElement, severity: ModelIssue['severity'], message: string) => void;


/******************* Reading *******************/

/**
 * 	Description:                This Function is used to read every composition with its components and assembly connectors
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - Composition[]: in the order they appear
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Paths are taken as written, checkReferences() reports the ones that don't resolve
 * 	Synch/Asynch:               Synch.
 */
export function readCompositions(model: ArModel): Composition[]
{
	return readSwComponentTypes(model).filter((swc) => swc.kind === 'COMPOSITION-SW-COMPONENT-TYPE').map((swc) =>
	{
		const components = childrenOf(findChild(swc.element, 'COMPONENTS'))
			.filter((element) => element.name === 'SW-COMPONENT-PROTOTYPE')
			.map((element) =>
			{
				const shortName = shortNameOf(element);
				return { shortName, path: `${swc.path}/${shortName}`, typePath: childText(element, 'TYPE-TREF'), element };
			});

		/*delegation and pass-through connectors aren't modeled yet, only assembly ones*/
		const connectors = childrenOf(findChild(swc.element, 'CONNECTORS'))
			.filter((element) => element.name === 'ASSEMBLY-SW-CONNECTOR')
			.map((element): AssemblyConnector =>
			{
				const shortName = shortNameOf(element);

				return {
					shortName,
					path: `${swc.path}/${shortName}`,
					provider: readSide(findChild(element, 'PROVIDER-IREF'), 'TARGET-P-PORT-REF'),
					requester: readSide(findChild(element, 'REQUESTER-IREF'), 'TARGET-R-PORT-REF'),
					element,
				};
			});

		return { shortName: swc.shortName, path: swc.path, components, connectors, element: swc.element };
	});
}


/*a PROVIDER-IREF / REQUESTER-IREF as written*/
function readSide(iref: XmlElement | undefined, targetTag: string): PortInstanceRef | undefined
{
	return (iref === undefined) ? undefined : { contextPath: childText(iref, 'CONTEXT-COMPONENT-REF'), portPath: childText(iref, targetTag), element: iref };
}


/******************* Checking *******************/

/**
 * 	Description:                This Function is used to check every composition's components and assembly connectors
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - ModelIssue[]: one per broken rule, each citing its spec ID
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Paths that don't resolve are skipped, checkReferences() already reports them
 * 	Synch/Asynch:               Synch.
 */
export function checkCompositions(model: ArModel): ModelIssue[]
{
	const issues: ModelIssue[] = [];
	const compositions = readCompositions(model);
	const byPath = new Map(compositions.map((composition) => [composition.path, composition]));

	/*every prototype and every port by path, with their owner*/
	const prototypes = new Map(compositions.flatMap((composition) => composition.components.map((proto) => [proto.path, { proto, compositionPath: composition.path }] as const)));
	const ports = new Map(readSwComponentTypes(model).flatMap((swc) => swc.ports.map((port) => [port.path, { port, swcPath: swc.path }] as const)));

	for (const composition of compositions)
	{
		const file = model.byPath.get(composition.path)?.[0]?.file;

		if (file === undefined)
		{
			continue;
		}

		const report: Report = (element, severity, message) => { issues.push(issueAt(file, element, severity, message)); };

		checkRecursion(composition, byPath, report);

		/*port pairs already connected in this composition [constr_1086]*/
		const pairs = new Map<string, string>();

		for (const connector of composition.connectors)
		{
			const provider = resolveSide(connector.provider, 'TARGET-P-PORT-REF', prototypes, ports);
			const requester = resolveSide(connector.requester, 'TARGET-R-PORT-REF', prototypes, ports);

			/*something didn't resolve, checkReferences already said so*/
			if ((provider === undefined) || (requester === undefined))
			{
				continue;
			}

			if (!checkSide(connector, composition, provider, 'provider', model, report) || !checkSide(connector, composition, requester, 'requester', model, report))
			{
				continue;
			}

			if (!checkInterfaces(connector, provider.port, requester.port, model, report))
			{
				continue;
			}

			const pair = `${provider.proto.shortName}.${provider.port.shortName} → ${requester.proto.shortName}.${requester.port.shortName}`;
			const first = pairs.get(pair);

			/*[constr_1086] one connector per pair of ports*/
			if (first !== undefined)
			{
				report(connector.element, 'error', `"${connector.shortName}" connects the same two ports as "${first}" (${pair}). Each pair of ports can only be connected once [constr_1086].`);
			}

			else
			{
				pairs.set(pair, connector.shortName);
			}
		}
	}

	return issues;
}


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to find a composition that (through nested ones) contains itself
 * 	Parameters:                 - composition: the composition to check
 * 								- byPath: every composition by path
 * 								- report: where the problem goes
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Reports at most one issue, at the first prototype of the loop
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkRecursion(composition: Composition, byPath: ReadonlyMap<string, Composition>, report: Report): void
{
	const visited = new Set<string>();

	/*depth-first over the prototypes, chain = the prototypes walked through so far*/
	const search = (current: Composition, chain: readonly ComponentPrototype[]): ComponentPrototype[] | undefined =>
	{
		for (const proto of current.components)
		{
			if (proto.typePath === composition.path)
			{
				return [...chain, proto];
			}

			const nested = (proto.typePath === undefined) ? undefined : byPath.get(proto.typePath);

			if ((nested !== undefined) && !visited.has(nested.path))
			{
				visited.add(nested.path);
				const found = search(nested, [...chain, proto]);

				if (found !== undefined)
				{
					return found;
				}
			}
		}

		return undefined;
	};

	const loop = search(composition, []);
	const first = loop?.[0];

	/*[constr_1035] an M0 instance of it would never end*/
	if ((loop !== undefined) && (first !== undefined))
	{
		const path = [...loop.map((proto) => proto.path), composition.path].join(' → ');

		report(findChild(first.element, 'TYPE-TREF') ?? first.element, 'error', `"${composition.path}" ends up inside itself: ${path}. A composition can't contain a component of its own type, not even through nested compositions [constr_1035].`);
	}
}


/*prototype + port of one side, undefined when anything doesn't resolve*/
function resolveSide(
	side: PortInstanceRef | undefined,
	targetTag: string,
	prototypes: ReadonlyMap<string, { proto: ComponentPrototype; compositionPath: string }>,
	ports: ReadonlyMap<string, { port: PortPrototype; swcPath: string }>,
): Side | undefined
{
	const proto = (side?.contextPath === undefined) ? undefined : prototypes.get(side.contextPath);
	const port = (side?.portPath === undefined) ? undefined : ports.get(side.portPath);
	const contextRef = (side === undefined) ? undefined : findChild(side.element, 'CONTEXT-COMPONENT-REF');
	const portRef = (side === undefined) ? undefined : findChild(side.element, targetTag);

	if ((proto === undefined) || (port === undefined) || (contextRef === undefined) || (portRef === undefined))
	{
		return undefined;
	}

	return { ...proto, ...port, contextRef, portRef };
}


/**
 * 	Description:                This Function is used to check one side of a connector: owner, instance ref and direction
 * 	Parameters:                 - connector, composition: what's being checked
 * 								- side: the resolved side, role: 'provider' or 'requester'
 * 								- model: to look up the port's interface, report: where problems go
 * 	Returns:                    - boolean: false if a problem was reported (the rest of the connector is skipped)
 * 	Preconditions:              - None
 * 	Side effects:               May report one issue
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkSide(connector: AssemblyConnector, composition: Composition, side: Side, role: 'provider' | 'requester', model: ArModel, report: Report): boolean
{
	/*[constr_1087, TPS_GST_00386] the context has to be a component of this composition (the instance ref's base)*/
	if (side.compositionPath !== composition.path)
	{
		report(side.contextRef, 'error', `component "${side.proto.path}" belongs to "${side.compositionPath}", not to "${composition.path}". An assembly connector can only connect components of the composition that owns it [constr_1087, TPS_GST_00386].`);
		return false;
	}

	/*[constr_2626] the target port must be one of the context component type's ports*/
	if (side.swcPath !== side.proto.typePath)
	{
		report(side.portRef, 'error', `"${side.port.path}" isn't a port of "${side.proto.typePath ?? '?'}", the type of component "${side.proto.shortName}". An instance reference's target must belong to the type of its context [constr_2626].`);
		return false;
	}

	const interfaceTag = (side.port.interfacePath === undefined) ? undefined : model.byPath.get(side.port.interfacePath)?.[0]?.element.name;
	const wanted = (role === 'provider') ? 'provided' : 'required';

	/*[constr_1202] for data interfaces: P (or PR) on the provider side, R (or PR) on the requester side*/
	if ((interfaceTag !== undefined) && DATA_INTERFACE_TAGS.has(interfaceTag) && (side.port.direction !== wanted) && (side.port.direction !== 'providedRequired'))
	{
		const kind = (side.port.direction === 'provided') ? 'a P' : 'an R';

		report(side.portRef, 'error', `"${connector.shortName}" has "${side.port.path}" on its ${role} side, but that's ${kind} port. An assembly connector goes from a P (or PR) port to an R (or PR) port [constr_1202].`);
		return false;
	}

	return true;
}


/**
 * 	Description:                This Function is used to check that the two ports' interfaces fit together
 * 	Parameters:                 - connector: the connector, provided/required: its two ports
 * 								- model: to look up the interfaces, report: where problems go
 * 	Returns:                    - boolean: false if an error was reported
 * 	Preconditions:              - None
 * 	Side effects:               May report issues
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkInterfaces(connector: AssemblyConnector, provided: PortPrototype, required: PortPrototype, model: ArModel, report: Report): boolean
{
	const providedTag = (provided.interfacePath === undefined) ? undefined : model.byPath.get(provided.interfacePath)?.[0]?.element.name;
	const requiredTag = (required.interfacePath === undefined) ? undefined : model.byPath.get(required.interfacePath)?.[0]?.element.name;

	/*the same interface always fits, a missing one was reported by checkReferences*/
	if ((providedTag === undefined) || (requiredTag === undefined) || (provided.interfacePath === required.interfacePath))
	{
		return true;
	}

	const kindOf = (tag: string): string => (DATA_INTERFACE_TAGS.has(tag) ? 'data' : tag);

	/*[constr_1036] only interfaces of the same kind connect, sender/receiver and NV data count as one*/
	if (kindOf(providedTag) !== kindOf(requiredTag))
	{
		report(connector.element, 'error', `"${connector.shortName}" connects "${provided.interfacePath ?? '?'}" to "${required.interfacePath ?? '?'}", but ${article(providedTag)} ${providedTag} and ${article(requiredTag)} ${requiredTag} can't be connected [constr_1036]. Only interfaces of the same kind fit together (sender/receiver and NV data count as one).`);
		return false;
	}

	const interfaces = readSenderReceiverInterfaces(model);
	const providedIf = interfaces.find((item) => item.path === provided.interfacePath);
	const requiredIf = interfaces.find((item) => item.path === required.interfacePath);

	/*look-alike S/R interfaces: data elements are paired by short name (NV data isn't read yet, so it's skipped)*/
	if ((providedIf === undefined) || (requiredIf === undefined))
	{
		return true;
	}

	let ok = true;

	for (const data of requiredIf.dataElements)
	{
		const match = providedIf.dataElements.find((candidate) => candidate.shortName === data.shortName);

		/*[constr_1069] everything the receiver needs must exist on the sender's side*/
		if (match === undefined)
		{
			report(connector.element, 'error', `"${connector.shortName}" connects "${providedIf.path}" to "${requiredIf.path}", but "${providedIf.path}" has no data element "${data.shortName}". Different interfaces only fit when every data element the receiver needs exists with the same short name on the sender's side [constr_1069].`);
			ok = false;
		}

		/*[constr_1068] full type compatibility needs data type rules we don't model yet, so only a warning*/
		else if (match.typePath !== data.typePath)
		{
			report(connector.element, 'warning', `"${connector.shortName}": data element "${data.shortName}" is typed "${data.typePath ?? '?'}" on the receiver's side but "${match.typePath ?? '?'}" on the sender's. VanGoghTools can't check data type compatibility yet, make sure the two match [constr_1068, constr_1069].`);
		}
	}

	return ok;
}


/*'an' before a vowel, so messages read like English*/
function article(word: string): string
{
	return /^[AEIOU]/.test(word) ? 'an' : 'a';
}
