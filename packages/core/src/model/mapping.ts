/***************************************************************************************************
 * @file:           mapping.ts
 * @brief:          Reads the SYSTEM-MAPPING (SWC to ECU, data element to system signal) and checks it
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           10-11-2026
 * Last Update:     09:03 PM, Tuesday, November 10, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { childElements, findChild, textOf } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import { readCompositions } from './composition.js';
import { issueAt } from './load.js';
import { readSystems } from './system.js';
import type {
	ArModel, ComponentInSystemRef, ComponentPrototype, Composition, DataToSignalMapping, ModelIssue, SwcToEcuMapping, SystemMappings,
} from './types.js';
import { childrenOf, childText, lastName, readSenderReceiverInterfaces, readSwComponentTypes, shortNameOf } from './views.js';


/******************* Constants *******************/

/*[TPS_SYST_01022, TPS_SYST_01023] prototypes of these types may be mapped to more than one ECU*/
const MULTI_ECU_TYPES: ReadonlySet<string> = new Set(['PARAMETER-SW-COMPONENT-TYPE', 'SERVICE-PROXY-SW-COMPONENT-TYPE']);


/******************* Types *******************/

type Report = (path: string, element: XmlElement, message: string) => void;

/*one system's root, resolved: what every instance ref inside a mapping is checked against*/
interface Root
{
	systemPath: string;
	prototypePath: string;
	composition: Composition;
}


/******************* Reading *******************/

/**
 * 	Description:                This Function is used to read every SYSTEM's mappings: SWC to ECU and data element to system signal
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - SystemMappings[]: one per SYSTEM, its SYSTEM-MAPPINGs put together
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Paths are taken as written, checkReferences() reports the ones that don't resolve
 * 	Synch/Asynch:               Synch.
 */
export function readSystemMappings(model: ArModel): SystemMappings[]
{
	return readSystems(model).map((system) =>
	{
		const root = childrenOf(findChild(system.element, 'ROOT-SOFTWARE-COMPOSITIONS'))[0];
		const mappings = childrenOf(findChild(system.element, 'MAPPINGS')).filter((element) => element.name === 'SYSTEM-MAPPING');

		const swMappings = mappings.flatMap((mapping) => childrenOf(findChild(mapping, 'SW-MAPPINGS'))
			.filter((element) => element.name === 'SWC-TO-ECU-MAPPING')
			.map((element): SwcToEcuMapping =>
			{
				const shortName = shortNameOf(element);

				return {
					shortName,
					path: `${system.path}/${shortNameOf(mapping)}/${shortName}`,
					components: childrenOf(findChild(element, 'COMPONENT-IREFS')).map((iref) => ({ ...componentRef(iref), targetPath: childText(iref, 'TARGET-COMPONENT-REF') })),
					ecuPath: childText(element, 'ECU-INSTANCE-REF'),
					element,
				};
			}));

		/*only the S/R to signal mapping for now, the other DataMapping kinds are skipped*/
		const dataMappings = mappings.flatMap((mapping) => childrenOf(findChild(mapping, 'DATA-MAPPINGS'))
			.filter((element) => element.name === 'SENDER-RECEIVER-TO-SIGNAL-MAPPING')
			.map((element): DataToSignalMapping =>
			{
				const iref = findChild(element, 'DATA-ELEMENT-IREF');

				return {
					dataElement: (iref === undefined) ? undefined : { ...componentRef(iref), portPath: childText(iref, 'CONTEXT-PORT-REF'), dataPath: childText(iref, 'TARGET-DATA-PROTOTYPE-REF') },
					systemSignalPath: childText(element, 'SYSTEM-SIGNAL-REF'),
					element,
				};
			}));

		return {
			systemPath: system.path,
			rootPrototypePath: (root === undefined) ? undefined : `${system.path}/${shortNameOf(root)}`,
			rootCompositionPath: system.rootCompositionPaths[0],
			swMappings,
			dataMappings,
		};
	});
}


/*the context part shared by COMPONENT-IREF and DATA-ELEMENT-IREF*/
function componentRef(iref: XmlElement): ComponentInSystemRef
{
	return {
		contextCompositionPath: childText(iref, 'CONTEXT-COMPOSITION-REF'),
		contextComponentPaths: childElements(iref).filter((child) => child.name === 'CONTEXT-COMPONENT-REF').map((child) => textOf(child).trim()),
		element: iref,
	};
}


/******************* Checking *******************/

/**
 * 	Description:                This Function is used to check every SYSTEM's mappings against the System Template rules
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - ModelIssue[]: one per broken rule, each citing its spec ID
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Paths that don't resolve are skipped, checkReferences() already reports them
 * 	Synch/Asynch:               Synch.
 */
export function checkMappings(model: ArModel): ModelIssue[]
{
	const issues: ModelIssue[] = [];

	/*issues point into the file that holds the element the path belongs to*/
	const report: Report = (path, element, message) =>
	{
		const file = model.byPath.get(path)?.[0]?.file;

		if (file !== undefined)
		{
			issues.push(issueAt(file, element, 'error', message));
		}
	};

	const compositions = readCompositions(model);

	for (const mappings of readSystemMappings(model))
	{
		const composition = compositions.find((item) => item.path === mappings.rootCompositionPath);

		/*no root yet, or one that doesn't resolve: nothing to check the instance refs against*/
		if ((mappings.rootPrototypePath === undefined) || (composition === undefined))
		{
			continue;
		}

		const root: Root = { systemPath: mappings.systemPath, prototypePath: mappings.rootPrototypePath, composition };
		const ecus = checkSwMappings(model, root, mappings.swMappings, report);

		checkDataMappings(model, root, mappings.dataMappings, report);

		/*[TPS_SYST_05000] a system with no SWC mapped at all may still be a partial one, nothing to say yet*/
		if (ecus.size > 0)
		{
			checkCrossEcuData(model, root, ecus, mappings.dataMappings, report);
		}
	}

	return issues;
}


/*[constr_3263, TPS_SYST_01001] each component once per ECU, and on one ECU; returns component path -> ECU path*/
function checkSwMappings(model: ArModel, root: Root, swMappings: readonly SwcToEcuMapping[], report: Report): Map<string, string>
{
	const ecus = new Map<string, { ecuPath: string; mappingPath: string }>();
	const kinds = new Map(readSwComponentTypes(model).map((swc) => [swc.path, swc.kind]));

	for (const mapping of swMappings)
	{
		for (const ref of mapping.components)
		{
			if (ref.contextComponentPaths.length > 0)
			{
				report(root.systemPath, ref.element, `Mapping a component inside a nested composition isn't supported yet. Map the components of the root composition "${root.composition.path}" directly [TPS_SystemTemplate Table B.1].`);
				continue;
			}

			const proto = resolveComponent(model, root, ref, ref.targetPath, 'Table B.1', report);

			if ((proto === undefined) || (mapping.ecuPath === undefined))
			{
				continue;
			}

			const before = ecus.get(proto.path);

			if (before === undefined)
			{
				ecus.set(proto.path, { ecuPath: mapping.ecuPath, mappingPath: mapping.path });
			}

			else if (before.ecuPath === mapping.ecuPath)
			{
				report(root.systemPath, ref.element, `"${mapping.path}" maps "${proto.path}" to "${mapping.ecuPath}" again, "${before.mappingPath}" already does. No two SwcToEcuMappings may have the same component and ECU [constr_3263].`);
			}

			else if (!MULTI_ECU_TYPES.has(kinds.get(proto.typePath ?? '') ?? ''))
			{
				report(root.systemPath, ref.element, `"${proto.path}" is mapped to "${mapping.ecuPath}" by "${mapping.path}", but "${before.mappingPath}" maps it to "${before.ecuPath}" already. A component runs on one ECU [TPS_SYST_01001].`);
			}
		}
	}

	return new Map([...ecus].map(([path, item]) => [path, item.ecuPath]));
}


/*[Table B.3, constr_5055, constr_3501] port of the component's type, data of the port's interface, no PR-port, one signal per provided data*/
function checkDataMappings(model: ArModel, root: Root, dataMappings: readonly DataToSignalMapping[], report: Report): void
{
	const ports = new Map(readSwComponentTypes(model).flatMap((swc) => swc.ports.map((port) => [port.path, { port, swcPath: swc.path }] as const)));
	const interfaces = new Map(readSenderReceiverInterfaces(model).map((item) => [item.path, item]));
	const signals = new Map<string, string>();

	for (const mapping of dataMappings)
	{
		const ref = mapping.dataElement;

		if (ref === undefined)
		{
			continue;
		}

		if (ref.contextComponentPaths.length > 1)
		{
			report(root.systemPath, ref.element, `Mapping data of a component inside a nested composition isn't supported yet. Map the data of a component of "${root.composition.path}", with one CONTEXT-COMPONENT-REF [TPS_SystemTemplate Table B.3].`);
			continue;
		}

		/*one context component = a component of the root; none = a port of the root itself, the outer ports of an ECU
		  extract [constr_5328]. Tables B.2-B.4 want the root as CONTEXT-COMPONENT-REF then, but the R22-11 schema only
		  allows a SW-COMPONENT-PROTOTYPE as its DEST, so vgt writes the root as CONTEXT-COMPOSITION-REF instead*/
		const proto = (ref.contextComponentPaths.length === 1)
			? resolveComponent(model, root, ref, ref.contextComponentPaths[0], 'Table B.3', report)
			: (contextIsRoot(model, root, ref, 'Table B.3', report) ? { path: root.prototypePath, typePath: root.composition.path } : undefined);
		const port = (ref.portPath === undefined) ? undefined : ports.get(ref.portPath);

		if ((proto === undefined) || (port === undefined) || (ref.dataPath === undefined) || (model.byPath.get(ref.dataPath) === undefined))
		{
			continue;
		}

		if (port.swcPath !== proto.typePath)
		{
			report(root.systemPath, ref.element, `"${port.port.path}" isn't a port of "${proto.typePath ?? '?'}", the type of component "${proto.path}" [TPS_SystemTemplate Table B.3].`);
			continue;
		}

		const portInterface = interfaces.get(port.port.interfacePath ?? '');

		if ((portInterface !== undefined) && !portInterface.dataElements.some((data) => data.path === ref.dataPath))
		{
			report(root.systemPath, ref.element, `"${ref.dataPath}" isn't a data element of "${portInterface.path}", the interface of port "${port.port.path}" [TPS_SystemTemplate Table B.3].`);
			continue;
		}

		if (port.port.direction === 'providedRequired')
		{
			report(root.systemPath, ref.element, `"${port.port.path}" is a PR-port. Data of a PR-port can't be mapped to a system signal, AUTOSAR doesn't support PR-ports between ECUs [constr_5055].`);
			continue;
		}

		/*[constr_3501] the sender's data has one signal, the same mapping written twice isn't a second one*/
		const key = `${proto.path}|${port.port.path}|${ref.dataPath}`;
		const before = signals.get(key);

		if ((port.port.direction === 'provided') && (mapping.systemSignalPath !== undefined) && (before !== undefined) && (before !== mapping.systemSignalPath))
		{
			report(root.systemPath, ref.element, `"${lastName(ref.dataPath)}" of port "${port.port.path}" on component "${proto.path}" is mapped to "${before}" and to "${mapping.systemSignalPath}". Provided data goes to one system signal only [constr_3501].`);
		}

		else if ((before === undefined) && (mapping.systemSignalPath !== undefined))
		{
			signals.set(key, mapping.systemSignalPath);
		}
	}
}


/**
 * 	Description:                This Function is used to flag data that travels between two ECUs without a system signal
 * 	Parameters:                 - model: the model, root: the system's root
 * 								- ecus: component path -> ECU path, from the SWC to ECU mappings
 * 								- dataMappings: the system's data mappings, report: where problems go
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               May report issues
 * 	Post Conditions:            A connector with an unmapped end is skipped, we can't tell where that end runs
 * 	Synch/Asynch:               Synch.
 */
function checkCrossEcuData(model: ArModel, root: Root, ecus: ReadonlyMap<string, string>, dataMappings: readonly DataToSignalMapping[], report: Report): void
{
	const ports = new Map(readSwComponentTypes(model).flatMap((swc) => swc.ports.map((port) => [port.path, port] as const)));
	const interfaces = new Map(readSenderReceiverInterfaces(model).map((item) => [item.path, item]));

	/*[TPS_SystemTemplate §5.2.1] in a system description a mapping on the P- or on the R-port is enough, by data element name
	  since look-alike interfaces may differ in path; counted as written, a broken mapping is reported on its own*/
	const mapped = new Set(dataMappings.map((mapping) => mapping.dataElement)
		.filter((ref) => ref !== undefined)
		.map((ref) => `${ref.contextComponentPaths[0] ?? ''}|${ref.portPath ?? ''}|${lastName(ref.dataPath ?? '')}`));

	for (const connector of root.composition.connectors)
	{
		const providerPath = connector.provider?.contextPath ?? '';
		const requesterPath = connector.requester?.contextPath ?? '';
		const providerEcu = ecus.get(providerPath);
		const requesterEcu = ecus.get(requesterPath);
		const port = ports.get(connector.provider?.portPath ?? '');
		const portInterface = interfaces.get(port?.interfacePath ?? '');

		if ((providerEcu === undefined) || (requesterEcu === undefined) || (providerEcu === requesterEcu) || (port === undefined) || (portInterface === undefined))
		{
			continue;
		}

		/*[TPS_SYST_01030] between ECUs each data element needs its system signal. TPS_SystemTemplate §14.2.3 says it
		  "shall be mapped exactly once onto its individual SystemSignal"; that sentence has no requirement ID of its own*/
		for (const data of portInterface.dataElements)
		{
			const onProvider = mapped.has(`${providerPath}|${port.path}|${data.shortName}`);
			const onRequester = mapped.has(`${requesterPath}|${connector.requester?.portPath ?? ''}|${data.shortName}`);

			if (!onProvider && !onRequester)
			{
				report(connector.path, connector.element, `Connector "${connector.path}" links "${providerPath}" (on "${providerEcu}") to "${requesterPath}" (on "${requesterEcu}"), so its data element "${data.shortName}" travels over the network, but no SENDER-RECEIVER-TO-SIGNAL-MAPPING says which system signal carries it. Map it, e.g. "vgt map data <file.arxml> ${root.systemPath} ${lastName(providerPath)}/${port.shortName}/${data.shortName} --signal </Path/To/SystemSignal>" [TPS_SYST_01030, TPS_SystemTemplate §14.2.3].`);
			}
		}
	}
}


/*[Table B.1, Table B.3] the CONTEXT-COMPOSITION-REF is this system's root prototype; false (reported) when it isn't*/
function contextIsRoot(model: ArModel, root: Root, ref: ComponentInSystemRef, table: string, report: Report): boolean
{
	const context = ref.contextCompositionPath;

	/*a context that doesn't resolve is checkReferences' to report*/
	if ((context !== root.prototypePath) && ((context === undefined) || (model.byPath.get(context) !== undefined)))
	{
		const written = (context === undefined) ? 'has no CONTEXT-COMPOSITION-REF' : `has "${context}" as CONTEXT-COMPOSITION-REF`;

		report(root.systemPath, ref.element, `This instance reference ${written}. Inside a system, a component is found through the system's root, so it has to reference "${root.prototypePath}" [TPS_SystemTemplate ${table}].`);
		return false;
	}

	return context === root.prototypePath;
}


/*[Table B.1, Table B.3] the context composition is this system's root, and the component one of the root composition's*/
function resolveComponent(model: ArModel, root: Root, ref: ComponentInSystemRef, targetPath: string | undefined, table: string, report: Report): ComponentPrototype | undefined
{
	if (!contextIsRoot(model, root, ref, table, report))
	{
		return undefined;
	}

	if ((targetPath === undefined) || (model.byPath.get(targetPath) === undefined))
	{
		return undefined;
	}

	const proto = root.composition.components.find((item) => item.path === targetPath);

	if (proto === undefined)
	{
		report(root.systemPath, ref.element, `"${targetPath}" isn't a component of "${root.composition.path}", the root composition of system "${root.systemPath}". Only components inside the root can be mapped [TPS_SystemTemplate ${table}].`);
	}

	return proto;
}
