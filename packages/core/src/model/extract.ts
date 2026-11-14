/***************************************************************************************************
 * @file:           extract.ts
 * @brief:          Derives the view of one ECU from the system description: its SWCs, local connectors, frames
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           10-11-2026
 * Last Update:     09:20 PM, Saturday, November 14, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readCompositions } from './composition.js';
import { readSystemMappings } from './mapping.js';
import { readCanClusters, readCanFrames, readEcuInstances, readISignalIPdus, readISignals } from './system.js';
import type { ArModel, Composition, DataToSignalMapping, EcuView, EcuViewFrame, EcuViewPdu } from './types.js';
import { lastName, readSwComponentTypes, shortNameOf } from './views.js';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to derive what one ECU runs, connects locally, sends and receives
 * 	Parameters:                 - model: a model from loadModel(), checked without errors
 * 								- ecuPath: the ECU-INSTANCE, e.g. /Ecus/SensorEcu
 * 	Returns:                    - EcuView: everything sorted by path, so the same model gives the same view
 * 	Preconditions:              - The model passed the checks (generateEcuView makes sure of that)
 * 	Side effects:               No side effects
 * 	Post Conditions:            Follows the selection rules of TPS_SystemTemplate chapter 14, nothing is written
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation for an unknown ECU, no SYSTEM, or a mapped composition
 */
export function extractEcu(model: ArModel, ecuPath: string): EcuView
{
	const ecus = readEcuInstances(model);
	const ecu = ecus.find((item) => item.path === ecuPath);

	if (ecu === undefined)
	{
		throw new Error(`"${ecuPath}" isn't an ECU-INSTANCE of this model; its ECUs: ${ecus.map((item) => item.path).sort().join(', ') || 'none, create one with "vgt ecu new"'}.`);
	}

	/*the system that maps something onto this ECU, else the first one*/
	const systems = readSystemMappings(model);
	const system = systems.find((item) => item.swMappings.some((mapping) => mapping.ecuPath === ecuPath)) ?? systems[0];

	if (system === undefined)
	{
		throw new Error(`there's no SYSTEM in this model, so nothing says what runs on "${ecuPath}". Create one with "vgt system new" and map the SWCs with "vgt map swc".`);
	}

	/*[TPS_SYST_01001] component path -> its ECU, the first mapping counts (checkMappings refuses a second one)*/
	const placed = new Map<string, string>();

	for (const mapping of system.swMappings)
	{
		for (const ref of mapping.components)
		{
			if ((ref.targetPath !== undefined) && (mapping.ecuPath !== undefined) && !placed.has(ref.targetPath))
			{
				placed.set(ref.targetPath, mapping.ecuPath);
			}
		}
	}

	const root = readCompositions(model).find((item) => item.path === system.rootCompositionPath);
	const here = (path: string | undefined): boolean => (path !== undefined) && (placed.get(path) === ecuPath);
	const kinds = new Map(readSwComponentTypes(model).map((swc) => [swc.path, swc.kind]));

	/*[TPS_SYST_01140] only atomic SWCs; a mapped composition would need flattening first [TPS_SYST_01021]*/
	const components = (root?.components ?? []).filter((proto) => here(proto.path)).map((proto) =>
	{
		if (kinds.get(proto.typePath ?? '') === 'COMPOSITION-SW-COMPONENT-TYPE')
		{
			throw new Error(`"${proto.path}" is a composition mapped to "${ecuPath}". Flattening nested compositions into an ECU view isn't supported yet; map its atomic components instead [TPS_SYST_01140].`);
		}

		return { path: proto.path, typePath: proto.typePath };
	}).sort((a, b) => ((a.path < b.path) ? -1 : 1));

	/*TPS_SystemTemplate 14.2.2: both ends on this ECU, the RTE connects them without a bus*/
	const internalConnectors = (root?.connectors ?? [])
		.filter((connector) => here(connector.provider?.contextPath) && here(connector.requester?.contextPath))
		.map((connector) => ({
			path: connector.path,
			provider: `${lastName(connector.provider?.contextPath ?? '')}/${lastName(connector.provider?.portPath ?? '')}`,
			requester: `${lastName(connector.requester?.contextPath ?? '')}/${lastName(connector.requester?.portPath ?? '')}`,
		}))
		.sort((a, b) => ((a.path < b.path) ? -1 : 1));

	return { ecuPath, systemPath: system.systemPath, components, internalConnectors, frames: readFrames(model, ecuPath, root, system.dataMappings, placed) };
}


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to collect the frames an ECU sends or receives, down to the SWC data
 * 	Parameters:                 - model: the model, ecuPath: the ECU
 * 								- root: the system's root composition (undefined if it doesn't resolve)
 * 								- dataMappings: the system's data mappings, placed: component path -> ECU path
 * 	Returns:                    - EcuViewFrame[]: sent ones first, each group by triggering path
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            TPS_SystemTemplate 14.1 and 14.4.1-14.4.4: triggerings with a frame port of this ECU,
 * 								the frame's PDUs (PduToFrameMapping), their I-signals and system signals
 * 	Synch/Asynch:               Synch.
 */
function readFrames(model: ArModel, ecuPath: string, root: Composition | undefined, dataMappings: readonly DataToSignalMapping[], placed: ReadonlyMap<string, string>): EcuViewFrame[]
{
	const framePorts = new Map(readEcuInstances(model).flatMap((ecu) => ecu.ports).filter((port) => (port.kind === 'frame') && (port.ecuPath === ecuPath)).map((port) => [port.path, port]));
	const frames = new Map(readCanFrames(model).map((frame) => [frame.path, frame]));
	const pdus = new Map(readISignalIPdus(model).map((pdu) => [pdu.path, pdu]));
	const signals = new Map(readISignals(model).map((signal) => [signal.path, signal]));
	const result: EcuViewFrame[] = [];

	for (const cluster of readCanClusters(model))
	{
		for (const channel of cluster.channels)
		{
			for (const triggering of channel.frameTriggerings)
			{
				const port = triggering.portPaths.map((path) => framePorts.get(path)).find((item) => item?.direction !== undefined);
				const frame = frames.get(triggering.targetPath ?? '');

				if ((port === undefined) || (frame === undefined))
				{
					continue;
				}

				const direction = (port.direction === 'OUT') ? 'sent' : 'received';

				const framePdus = frame.pdus.map((mapping): EcuViewPdu | undefined =>
				{
					const pdu = pdus.get(mapping.pduPath ?? '');

					return (pdu === undefined) ? undefined : {
						pduPath: pdu.path,
						length: pdu.length,
						startPosition: mapping.startPosition,
						signals: pdu.signals.map((item) =>
						{
							const signal = signals.get(item.signalPath ?? '');

							return (signal === undefined) ? undefined : {
								signalPath: signal.path,
								mappingPath: `${pdu.path}/${shortNameOf(item.element)}`,
								systemSignalPath: signal.systemSignalPath,
								startPosition: item.startPosition,
								length: signal.length,
								byteOrder: item.byteOrder,
								data: dataOf(signal.systemSignalPath, direction, root, dataMappings, (path) => (path !== undefined) && (placed.get(path) === ecuPath)),
							};
						}).filter((item) => item !== undefined),
					};
				}).filter((item) => item !== undefined);

				result.push({
					direction,
					triggeringPath: triggering.path,
					framePath: frame.path,
					channelPath: channel.path,
					baudrate: cluster.baudrate,
					identifier: triggering.identifier,
					addressingMode: triggering.addressingMode,
					canFd: triggering.canFd,
					length: frame.length,
					pdus: framePdus,
				});
			}
		}
	}

	return result.sort((a, b) => ((a.direction === b.direction) ? ((a.triggeringPath < b.triggeringPath) ? -1 : 1) : ((a.direction === 'sent') ? -1 : 1)));
}


/*the SWC data on this ECU behind a system signal: its mapped senders, or its readers (mapped, or found through a connector [TPS_SYST_01050])*/
function dataOf(systemSignalPath: string | undefined, direction: 'sent' | 'received', root: Composition | undefined, dataMappings: readonly DataToSignalMapping[], here: (path: string | undefined) => boolean): { name: string; derived: boolean }[]
{
	const found = new Map<string, boolean>();

	for (const mapping of dataMappings.filter((item) => (systemSignalPath !== undefined) && (item.systemSignalPath === systemSignalPath)))
	{
		const ref = mapping.dataElement;
		const component = ref?.contextComponentPaths[0];

		if ((ref === undefined) || (component === undefined))
		{
			continue;
		}

		const data = lastName(ref.dataPath ?? '');

		if (here(component))
		{
			found.set(`${lastName(component)}/${lastName(ref.portPath ?? '')}/${data}`, false);
		}

		/*a sender's mapping reaches the readers it's connected to, the receiver side of the extract*/
		else if (direction === 'received')
		{
			for (const connector of root?.connectors ?? [])
			{
				if ((connector.provider?.contextPath === component) && (connector.provider.portPath === ref.portPath) && here(connector.requester?.contextPath))
				{
					const name = `${lastName(connector.requester?.contextPath ?? '')}/${lastName(connector.requester?.portPath ?? '')}/${data}`;
					found.set(name, found.get(name) ?? true);
				}
			}
		}
	}

	return [...found].map(([name, derived]) => ({ name, derived })).sort((a, b) => ((a.name < b.name) ? -1 : 1));
}
