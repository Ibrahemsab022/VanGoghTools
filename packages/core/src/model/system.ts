/***************************************************************************************************
 * @file:           system.ts
 * @brief:          Reads the system description (SYSTEM, ECUs, CAN cluster, frames, PDUs, signals) and checks it
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     07:29 PM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { findChild, textOf } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import { issueAt } from './load.js';
import type {
	ArModel, CanChannel, CanCluster, CanFrame, CommPort, EcuInstance, ISignal, ISignalIPdu, ModelFile, ModelIssue, SystemDescription, Triggering,
} from './types.js';
import { childrenOf, childText, entriesOf, shortNameOf } from './views.js';


/******************* Constants *******************/

/*our communication elements that are FibexElements (checked against the schema's subtype list) [constr_3028]*/
const FIBEX_TAGS: ReadonlySet<string> = new Set(['ECU-INSTANCE', 'CAN-CLUSTER', 'CAN-FRAME', 'I-SIGNAL-I-PDU', 'I-SIGNAL']);

/*[constr_3516] frame lengths in bytes*/
const CLASSIC_CAN_MAX = 8;
const CAN_FD_LENGTHS: ReadonlySet<number> = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 20, 24, 32, 48, 64]);
const CAN_FD_MAX = 64;

/*[ECUC_CanIf_00592] 11 bit standard, 29 bit extended identifiers*/
const STANDARD_ID_MAX = 0x7FF;
const EXTENDED_ID_MAX = 0x1FFFFFFF;

const PORT_KINDS: Readonly<Record<string, CommPort['kind']>> = { 'FRAME-PORT': 'frame', 'I-PDU-PORT': 'pdu', 'I-SIGNAL-PORT': 'signal' };


/******************* Reading *******************/

/** Every SYSTEM with its root compositions and FIBEX element refs */
export function readSystems(model: ArModel): SystemDescription[]
{
	return entriesOf(model, (tag) => tag === 'SYSTEM').map((entry) => ({
		shortName: shortNameOf(entry.element),
		path: entry.path,
		category: childText(entry.element, 'CATEGORY'),
		rootCompositionPaths: childrenOf(findChild(entry.element, 'ROOT-SOFTWARE-COMPOSITIONS')).map((root) => childText(root, 'SOFTWARE-COMPOSITION-TREF') ?? ''),
		fibexElementPaths: childrenOf(findChild(entry.element, 'FIBEX-ELEMENTS')).map((conditional) => childText(conditional, 'FIBEX-ELEMENT-REF') ?? ''),
		element: entry.element,
	}));
}


/** Every ECU instance with its connectors and their ports */
export function readEcuInstances(model: ArModel): EcuInstance[]
{
	return entriesOf(model, (tag) => tag === 'ECU-INSTANCE').map((entry) =>
	{
		const connectors = childrenOf(findChild(entry.element, 'CONNECTORS')).map((connector) =>
		{
			const shortName = shortNameOf(connector);
			return { shortName, path: `${entry.path}/${shortName}`, controllerPath: childText(connector, 'COMM-CONTROLLER-REF'), element: connector };
		});

		const ports: CommPort[] = connectors.flatMap((connector) => childrenOf(findChild(connector.element, 'ECU-COMM-PORT-INSTANCES'))
			.filter((port) => PORT_KINDS[port.name] !== undefined)
			.map((port) =>
			{
				const shortName = shortNameOf(port);
				const direction = childText(port, 'COMMUNICATION-DIRECTION');

				return {
					shortName,
					path: `${connector.path}/${shortName}`,
					kind: PORT_KINDS[port.name] as CommPort['kind'],
					direction: ((direction === 'IN') || (direction === 'OUT')) ? direction : undefined,
					connectorPath: connector.path,
					ecuPath: entry.path,
					element: port,
				};
			}));

		return { shortName: shortNameOf(entry.element), path: entry.path, connectors, ports, element: entry.element };
	});
}


/** Every CAN cluster with its physical channels and their triggerings (no variants: the first conditional counts) */
export function readCanClusters(model: ArModel): CanCluster[]
{
	return entriesOf(model, (tag) => tag === 'CAN-CLUSTER').map((entry) =>
	{
		const conditional = childrenOf(findChild(entry.element, 'CAN-CLUSTER-VARIANTS'))[0];
		const channels = (conditional === undefined) ? [] : childrenOf(findChild(conditional, 'PHYSICAL-CHANNELS'))
			.filter((channel) => channel.name === 'CAN-PHYSICAL-CHANNEL')
			.map((channel): CanChannel =>
			{
				const path = `${entry.path}/${shortNameOf(channel)}`;

				return {
					shortName: shortNameOf(channel),
					path,
					connectorPaths: childrenOf(findChild(channel, 'COMM-CONNECTORS')).map((ref) => childText(ref, 'COMMUNICATION-CONNECTOR-REF') ?? ''),
					frameTriggerings: readTriggerings(channel, path, 'FRAME-TRIGGERINGS', 'FRAME-REF', 'PDU-TRIGGERINGS', 'PDU-TRIGGERING-REF', 'FRAME-PORT-REFS'),
					pduTriggerings: readTriggerings(channel, path, 'PDU-TRIGGERINGS', 'I-PDU-REF', 'I-SIGNAL-TRIGGERINGS', 'I-SIGNAL-TRIGGERING-REF', 'I-PDU-PORT-REFS'),
					signalTriggerings: readTriggerings(channel, path, 'I-SIGNAL-TRIGGERINGS', 'I-SIGNAL-REF', undefined, undefined, 'I-SIGNAL-PORT-REFS'),
					element: channel,
				};
			});

		const baudrate = (conditional === undefined) ? undefined : parseInteger(childText(conditional, 'BAUDRATE'));

		return { shortName: shortNameOf(entry.element), path: entry.path, baudrate, channels, element: entry.element };
	});
}


/** Every CAN frame with its PDU mappings */
export function readCanFrames(model: ArModel): CanFrame[]
{
	return entriesOf(model, (tag) => tag === 'CAN-FRAME').map((entry) => ({
		shortName: shortNameOf(entry.element),
		path: entry.path,
		length: parseInteger(childText(entry.element, 'FRAME-LENGTH')),
		pdus: childrenOf(findChild(entry.element, 'PDU-TO-FRAME-MAPPINGS')).map((mapping) =>
			({ pduPath: childText(mapping, 'PDU-REF'), startPosition: parseInteger(childText(mapping, 'START-POSITION')), element: mapping })),
		element: entry.element,
	}));
}


/** Every I-SIGNAL-I-PDU with its signal mappings */
export function readISignalIPdus(model: ArModel): ISignalIPdu[]
{
	return entriesOf(model, (tag) => tag === 'I-SIGNAL-I-PDU').map((entry) => ({
		shortName: shortNameOf(entry.element),
		path: entry.path,
		length: parseInteger(childText(entry.element, 'LENGTH')),
		signals: childrenOf(findChild(entry.element, 'I-SIGNAL-TO-PDU-MAPPINGS')).map((mapping) => ({
			signalPath: childText(mapping, 'I-SIGNAL-REF'),
			startPosition: parseInteger(childText(mapping, 'START-POSITION')),
			byteOrder: childText(mapping, 'PACKING-BYTE-ORDER'),
			element: mapping,
		})),
		element: entry.element,
	}));
}


/** Every I-SIGNAL */
export function readISignals(model: ArModel): ISignal[]
{
	return entriesOf(model, (tag) => tag === 'I-SIGNAL').map((entry) => ({
		shortName: shortNameOf(entry.element),
		path: entry.path,
		length: parseInteger(childText(entry.element, 'LENGTH')),
		systemSignalPath: childText(entry.element, 'SYSTEM-SIGNAL-REF'),
		element: entry.element,
	}));
}


/*one kind of triggering of a channel: target ref, the refs one level down (wrapper > conditional > ref) and port refs*/
function readTriggerings(channel: XmlElement, channelPath: string, wrapper: string, targetTag: string, refWrapper: string | undefined, refTag: string | undefined, portWrapper: string): Triggering[]
{
	return childrenOf(findChild(channel, wrapper)).map((triggering) =>
	{
		const shortName = shortNameOf(triggering);
		const refs = ((refWrapper === undefined) || (refTag === undefined)) ? [] : childrenOf(findChild(triggering, refWrapper)).map((conditional) => childText(conditional, refTag) ?? '');

		return {
			shortName,
			path: `${channelPath}/${shortName}`,
			targetPath: childText(triggering, targetTag),
			refs,
			portPaths: childrenOf(findChild(triggering, portWrapper)).map((ref) => textOf(ref).trim()),
			identifier: parseInteger(childText(triggering, 'IDENTIFIER')),
			addressingMode: childText(triggering, 'CAN-ADDRESSING-MODE'),
			canFd: childText(triggering, 'CAN-FD-FRAME-SUPPORT') === 'true',
			element: triggering,
		};
	});
}


/**
 * 	Description:                This Function is used to read an AUTOSAR integer: decimal, 0x hex, 0b binary or 0 octal
 * 	Parameters:                 - text: the element text, or undefined
 * 	Returns:                    - number, or undefined if missing or not a number
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function parseInteger(text: string | undefined): number | undefined
{
	if (text === undefined)
	{
		return undefined;
	}

	let value = Number.NaN;

	if (/^0[xX][0-9a-fA-F]+$/.test(text))
	{
		value = Number.parseInt(text.slice(2), 16);
	}

	else if (/^0[bB][01]+$/.test(text))
	{
		value = Number.parseInt(text.slice(2), 2);
	}

	else if (/^0[0-7]+$/.test(text))
	{
		value = Number.parseInt(text.slice(1), 8);
	}

	else if (/^-?[0-9]+$/.test(text))
	{
		value = Number.parseInt(text, 10);
	}

	return Number.isFinite(value) ? value : undefined;
}


/******************* Checking *******************/

type Report = (path: string, element: XmlElement, message: string) => void;


/**
 * 	Description:                This Function is used to check the system description against the System Template rules
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - ModelIssue[]: one per broken rule, each citing its spec ID
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Paths that don't resolve are skipped, checkReferences() already reports them
 * 	Synch/Asynch:               Synch.
 */
export function checkSystem(model: ArModel): ModelIssue[]
{
	const issues: ModelIssue[] = [];

	/*issues point into the file that holds the element the path belongs to*/
	const report: Report = (path, element, message) =>
	{
		const file: ModelFile | undefined = model.byPath.get(path)?.[0]?.file;

		if (file !== undefined)
		{
			issues.push(issueAt(file, element, 'error', message));
		}
	};

	checkFibex(model, report);

	const frames = readCanFrames(model);
	const pdus = readISignalIPdus(model);
	const signals = new Map(readISignals(model).map((signal) => [signal.path, signal]));
	const channels = readCanClusters(model).flatMap((cluster) => cluster.channels);
	const fdFrames = new Set(channels.flatMap((channel) => channel.frameTriggerings).filter((triggering) => triggering.canFd).map((triggering) => triggering.targetPath));

	checkLengths(frames, pdus, fdFrames, report);
	checkSignalLayout(pdus, signals, report);

	const ports = new Map(readEcuInstances(model).flatMap((ecu) => ecu.ports).map((port) => [port.path, port]));

	for (const channel of channels)
	{
		checkChannel(channel, channels, frames, pdus, ports, report);
	}

	return issues;
}


/*[constr_3028] every communication element is referenced by a SYSTEM (only when there is one)*/
function checkFibex(model: ArModel, report: Report): void
{
	const systems = readSystems(model);
	const first = systems[0];

	if (first === undefined)
	{
		return;
	}

	const referenced = new Set(systems.flatMap((system) => system.fibexElementPaths));

	for (const entry of entriesOf(model, (tag) => FIBEX_TAGS.has(tag)))
	{
		if (!referenced.has(entry.path))
		{
			report(entry.path, entry.element, `"${entry.path}" (${entry.element.name}) isn't listed in the FIBEX-ELEMENTS of SYSTEM "${first.path}". Every communication element the system uses has to be referenced there [constr_3028].`);
		}
	}
}


/*[constr_3037, constr_3516] frame lengths, [constr_5235] a PDU carried by a CAN frame fits that protocol*/
function checkLengths(frames: readonly CanFrame[], pdus: readonly ISignalIPdu[], fdFrames: ReadonlySet<string | undefined>, report: Report): void
{
	const pduMax = new Map<string, number>();

	for (const frame of frames)
	{
		const fd = fdFrames.has(frame.path);
		const lengthElement = findChild(frame.element, 'FRAME-LENGTH');

		if ((frame.length !== undefined) && (lengthElement !== undefined) && (fd ? !CAN_FD_LENGTHS.has(frame.length) : (frame.length > CLASSIC_CAN_MAX)))
		{
			const allowed = fd ? `a CAN FD frame can be ${[...CAN_FD_LENGTHS].join(', ')} bytes` : `a classic CAN frame has at most ${CLASSIC_CAN_MAX} bytes (CAN FD needs CAN-FD-FRAME-SUPPORT on its triggering)`;

			report(frame.path, lengthElement, `"${frame.path}" is ${frame.length} bytes long, but ${allowed} [constr_3037, constr_3516].`);
		}

		for (const mapping of frame.pdus)
		{
			if (mapping.pduPath !== undefined)
			{
				pduMax.set(mapping.pduPath, Math.max(pduMax.get(mapping.pduPath) ?? 0, fd ? CAN_FD_MAX : CLASSIC_CAN_MAX));
			}
		}
	}

	for (const pdu of pdus)
	{
		const max = pduMax.get(pdu.path);
		const lengthElement = findChild(pdu.element, 'LENGTH');

		if ((max !== undefined) && (pdu.length !== undefined) && (lengthElement !== undefined) && (pdu.length > max))
		{
			report(pdu.path, lengthElement, `PDU "${pdu.path}" is ${pdu.length} bytes, but it's carried by a CAN frame, and ${(max === CAN_FD_MAX) ? 'CAN FD' : 'classic CAN'} frames hold at most ${max} bytes [constr_5235].`);
		}
	}
}


/*[constr_3009, constr_3010, constr_3514] where the signals sit inside their PDUs*/
function checkSignalLayout(pdus: readonly ISignalIPdu[], signals: ReadonlyMap<string, ISignal>, report: Report): void
{
	const mappedIn = new Map<string, string>();

	for (const pdu of pdus)
	{
		const placed: { path: string; bits: Set<number>; low: number; high: number }[] = [];

		for (const mapping of pdu.signals)
		{
			const signal = (mapping.signalPath === undefined) ? undefined : signals.get(mapping.signalPath);

			if ((signal === undefined) || (mapping.signalPath === undefined))
			{
				continue;
			}

			/*[constr_3514] one ISignalToIPduMapping per ISignal in the whole system*/
			const before = mappedIn.get(signal.path);

			if (before !== undefined)
			{
				report(pdu.path, mapping.element, `"${signal.path}" is mapped into "${before}" already. An ISignal can only be mapped into one PDU [constr_3514].`);
				continue;
			}

			mappedIn.set(signal.path, pdu.path);

			if ((mapping.startPosition === undefined) || (signal.length === undefined))
			{
				continue;
			}

			const bits = signalBits(mapping.startPosition, signal.length, mapping.byteOrder);
			const low = Math.min(...bits);
			const high = Math.max(...bits);
			const clash = placed.find((other) => [...bits].some((bit) => other.bits.has(bit)));

			if (clash !== undefined)
			{
				report(pdu.path, mapping.element, `"${signal.path}" (bits ${low}..${high}) overlaps "${clash.path}" (bits ${clash.low}..${clash.high}) in PDU "${pdu.path}". Signals in one PDU must not share bits [constr_3009].`);
			}

			else if ((pdu.length !== undefined) && (high >= (pdu.length * 8)))
			{
				report(pdu.path, mapping.element, `"${signal.path}" ends at bit ${high}, but PDU "${pdu.path}" is only ${pdu.length} bytes (bits 0..${(pdu.length * 8) - 1}). The mapped signals must fit inside the PDU length [constr_3010].`);
			}

			placed.push({ path: signal.path, bits, low, high });
		}
	}
}


/**
 * 	Description:                This Function is used to list the bits a signal occupies in its PDU
 * 	Parameters:                 - start: ISignalToIPduMapping.startPosition
 * 								- length: ISignal.length in bits
 * 								- byteOrder: MOST-SIGNIFICANT-BYTE-LAST (little endian) or -FIRST (big endian)
 * 	Returns:                    - Set<number>: bit numbers, bit 0 = least significant bit of byte 0
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Little endian counts up from start; big endian starts at the MSB and walks down,
 * 								jumping to the next byte's bit 7 at a byte border
 * 	Synch/Asynch:               Synch.
 */
function signalBits(start: number, length: number, byteOrder: string | undefined): Set<number>
{
	const bits = new Set<number>();
	let bit = start;

	for (let i = 0; i < length; i++)
	{
		bits.add(bit);

		if (byteOrder === 'MOST-SIGNIFICANT-BYTE-FIRST')
		{
			bit = ((bit % 8) === 0) ? (bit + 15) : (bit - 1);
		}

		else
		{
			bit++;
		}
	}

	return bits;
}


/**
 * 	Description:                This Function is used to check one channel's triggerings: chain, channel, ports, directions, ids
 * 	Parameters:                 - channel: the channel, channels: all of them (to find cross-channel refs)
 * 								- frames, pdus: the frame and PDU layouts, ports: every port by path
 * 								- report: where problems go
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               May report issues
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkChannel(channel: CanChannel, channels: readonly CanChannel[], frames: readonly CanFrame[], pdus: readonly ISignalIPdu[], ports: ReadonlyMap<string, CommPort>, report: Report): void
{
	const pduTriggerings = new Map(channels.flatMap((item) => item.pduTriggerings.map((triggering) => [triggering.path, { triggering, channel: item.path }] as const)));
	const signalTriggerings = new Map(channels.flatMap((item) => item.signalTriggerings.map((triggering) => [triggering.path, { triggering, channel: item.path }] as const)));
	for (const frameTriggering of channel.frameTriggerings)
	{
		const frame = frames.find((item) => item.path === frameTriggering.targetPath);
		const referenced = frameTriggering.refs.map((path) => pduTriggerings.get(path)).filter((item) => item !== undefined);

		/*[constr_3243] the frame triggering points at a PDU triggering for each PDU of its frame*/
		for (const pduPath of (frame?.pdus ?? []).map((mapping) => mapping.pduPath))
		{
			if ((pduPath !== undefined) && !referenced.some((item) => item.triggering.targetPath === pduPath))
			{
				report(frameTriggering.path, frameTriggering.element, `"${frameTriggering.path}" sends frame "${frame?.path ?? '?'}", which carries PDU "${pduPath}", but it doesn't reference a PDU triggering of that PDU [constr_3243].`);
			}
		}

		/*[constr_3255] and that PDU triggering lives on the same channel*/
		for (const item of referenced.filter((candidate) => candidate.channel !== channel.path))
		{
			report(frameTriggering.path, frameTriggering.element, `"${frameTriggering.path}" references PDU triggering "${item.triggering.path}" of channel "${item.channel}". A frame triggering can only reference PDU triggerings of its own channel "${channel.path}" [constr_3255].`);
		}

		checkIdentifier(frameTriggering, report);
		checkDirections(frameTriggering, referenced.map((item) => item.triggering), signalTriggerings, ports, report);
	}

	for (const pduTriggering of channel.pduTriggerings)
	{
		const pdu = pdus.find((item) => item.path === pduTriggering.targetPath);
		const referenced = pduTriggering.refs.map((path) => signalTriggerings.get(path)).filter((item) => item !== undefined);

		/*[constr_3250] the PDU triggering points at a signal triggering for each signal of its PDU*/
		for (const signalPath of (pdu?.signals ?? []).map((mapping) => mapping.signalPath))
		{
			if ((signalPath !== undefined) && !referenced.some((item) => item.triggering.targetPath === signalPath))
			{
				report(pduTriggering.path, pduTriggering.element, `"${pduTriggering.path}" sends PDU "${pdu?.path ?? '?'}", which carries signal "${signalPath}", but it doesn't reference a signal triggering of it [constr_3250].`);
			}
		}

		/*[constr_3256] and those signal triggerings live on the same channel*/
		for (const item of referenced.filter((candidate) => candidate.channel !== channel.path))
		{
			report(pduTriggering.path, pduTriggering.element, `"${pduTriggering.path}" references signal triggering "${item.triggering.path}" of channel "${item.channel}". A PDU triggering can only reference signal triggerings of its own channel "${channel.path}" [constr_3256].`);
		}
	}

	/*[constr_3254, constr_3252, constr_3253] a port only through a connector attached to this channel*/
	const attached = new Set(channel.connectorPaths);
	const rules: [readonly Triggering[], string][] = [[channel.frameTriggerings, 'constr_3254'], [channel.signalTriggerings, 'constr_3252'], [channel.pduTriggerings, 'constr_3253']];

	for (const [triggerings, rule] of rules)
	{
		for (const triggering of triggerings)
		{
			for (const port of triggering.portPaths.map((path) => ports.get(path)).filter((item) => item !== undefined))
			{
				if (!attached.has(port.connectorPath))
				{
					report(triggering.path, triggering.element, `"${triggering.path}" uses port "${port.path}", but its connector "${port.connectorPath}" isn't attached to channel "${channel.path}" (COMM-CONNECTORS) [${rule}].`);
				}
			}
		}
	}
}


/*[ECUC_CanIf_00592] 11 bit standard / 29 bit extended identifiers*/
function checkIdentifier(triggering: Triggering, report: Report): void
{
	const element = findChild(triggering.element, 'IDENTIFIER');

	if ((triggering.identifier === undefined) || (element === undefined))
	{
		return;
	}

	const id = triggering.identifier;
	const hex = `0x${id.toString(16).toUpperCase()}`;

	if ((triggering.addressingMode === 'STANDARD') && (id > STANDARD_ID_MAX))
	{
		report(triggering.path, element, `"${triggering.path}" has identifier ${id} (${hex}), but a STANDARD CAN identifier has 11 bits (0..0x7FF). Use a smaller identifier or CAN-ADDRESSING-MODE EXTENDED (29 bits) [ECUC_CanIf_00592].`);
	}

	else if ((triggering.addressingMode === 'EXTENDED') && (id > EXTENDED_ID_MAX))
	{
		report(triggering.path, element, `"${triggering.path}" has identifier ${id} (${hex}), but an EXTENDED CAN identifier has 29 bits (0..0x1FFFFFFF) [ECUC_CanIf_00592].`);
	}
}


/*[TPS_SYST_01142, TPS_SYST_02106] an ECU sends (OUT) or receives (IN) on the frame, its PDUs and their signals alike*/
function checkDirections(frameTriggering: Triggering, pduTriggerings: readonly Triggering[], signalTriggerings: ReadonlyMap<string, { triggering: Triggering }>, ports: ReadonlyMap<string, CommPort>, report: Report): void
{
	const chain = [...pduTriggerings, ...pduTriggerings.flatMap((pdu) => pdu.refs.map((path) => signalTriggerings.get(path)?.triggering)).filter((item) => item !== undefined)];

	for (const framePort of frameTriggering.portPaths.map((path) => ports.get(path)).filter((item) => item !== undefined))
	{
		for (const triggering of chain)
		{
			for (const port of triggering.portPaths.map((path) => ports.get(path)).filter((item) => item !== undefined))
			{
				const directionElement = findChild(port.element, 'COMMUNICATION-DIRECTION');

				if ((port.ecuPath === framePort.ecuPath) && (port.direction !== undefined) && (framePort.direction !== undefined) && (port.direction !== framePort.direction) && (directionElement !== undefined))
				{
					report(port.path, directionElement, `ECU "${port.ecuPath}" has an ${framePort.direction} port on frame triggering "${frameTriggering.path}" but an ${port.direction} port on "${triggering.path}". A sending ECU has OUT ports on the frame, its PDU and its signals, a receiving ECU IN ports on all three [TPS_SYST_01142, TPS_SYST_02106].`);
				}
			}
		}
	}
}

