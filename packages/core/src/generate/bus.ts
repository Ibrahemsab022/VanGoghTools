/***************************************************************************************************
 * @file:           bus.ts
 * @brief:          Writes the bus description (bus.json) the Python simulator reads: frames, senders, receivers, signal layout
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     06:28 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { checkBehaviors } from '../model/behavior.js';
import { checkCompositions } from '../model/composition.js';
import { extractEcu } from '../model/extract.js';
import { loadModel } from '../model/load.js';
import { checkMappings } from '../model/mapping.js';
import { checkReferences } from '../model/references.js';
import { checkSystem, readEcuInstances } from '../model/system.js';
import type { EcuViewFrame, ModelIssue } from '../model/types.js';
import { lastName } from '../model/views.js';


/******************* Types *******************/

export interface BusDescriptionResult
{
	/*empty when there are issues*/
	text: string;
	issues: ModelIssue[];
}


/*one frame on the bus as the simulator sees it, the key order is the JSON's order*/
interface BusFrame
{
	name: string;
	path: string;
	id: number;
	extended: boolean;
	length: number;
	senders: string[];
	receivers: string[];
	pdus: { name: string; path: string; startPosition: number; length: number; signals: BusSignal[] }[];
}


interface BusSignal
{
	name: string;
	path: string;
	startPosition: number;
	length: number;
	byteOrder: string;
	systemSignal: string | null;
}


/******************* Defines *******************/

/*the virtual bus carries classic CAN frames only (runtime/VCan/VCan.h)*/
const CLASSIC_CAN_MAX = 8;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to describe every frame on the system's CAN channels for the simulator:
 * 								CAN id, who sends and receives it, and where each signal sits in it
 * 	Parameters:                 - inputs: every .arxml of the project
 * 								- version: the tool version, written into the "generator" field
 * 	Returns:                    - BusDescriptionResult: the JSON text, or the issues that prevent it
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, the caller writes the file
 * 	Post Conditions:            The same input gives byte-identical text, no timestamp (rule 11)
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation when a frame can't go on the virtual bus (CAN FD, values missing)
 */
export function generateBusDescription(inputs: readonly { name: string; text: string }[], version: string): BusDescriptionResult
{
	const { model, issues: loadIssues } = loadModel(inputs);

	/*the same checks as the ECU views, the bus is built from them*/
	const errors = [...loadIssues, ...checkReferences(model), ...checkBehaviors(model), ...checkCompositions(model), ...checkSystem(model), ...checkMappings(model)].filter((issue) => issue.severity === 'error');

	if (errors.length > 0)
	{
		return { text: '', issues: errors };
	}

	const ecuPaths = readEcuInstances(model).map((ecu) => ecu.path).sort();

	if (ecuPaths.length === 0)
	{
		throw new Error('there\'s no ECU-INSTANCE in this model, so nobody sends or receives on a bus. Create the ECUs with "vgt ecu new" and the bus with "vgt can new".');
	}

	/*[TPS_SYST_01139] each ECU's view says what it sends and receives; together they are the whole bus*/
	const views = ecuPaths.map((path) => extractEcu(model, path));
	const systems = [...new Set(views.map((view) => view.systemPath))];

	if (systems.length > 1)
	{
		throw new Error(`the ECUs belong to more than one SYSTEM (${systems.join(', ')}). A bus description covers one system; keep one SYSTEM per project folder.`);
	}

	/*triggering path -> its channel and frame, the frame filled in by every ECU that sends or receives it*/
	const frames = new Map<string, { channelPath: string; baudrate: number | undefined; frame: BusFrame }>();

	for (const view of views)
	{
		for (const item of view.frames)
		{
			const entry = frames.get(item.triggeringPath) ?? { channelPath: item.channelPath, baudrate: item.baudrate, frame: busFrame(item) };
			const list = (item.direction === 'sent') ? entry.frame.senders : entry.frame.receivers;

			list.push(lastName(view.ecuPath));
			frames.set(item.triggeringPath, entry);
		}
	}

	/*channels by path, their frames by CAN id, so the file only changes when the bus does*/
	const channels = [...new Set([...frames.values()].map((entry) => entry.channelPath))].sort().map((channelPath) =>
	{
		const entries = [...frames.values()].filter((entry) => entry.channelPath === channelPath);

		return {
			path: channelPath,
			baudrate: entries[0]?.baudrate ?? null,
			frames: entries.map((entry) => entry.frame).sort((a, b) => ((a.id === b.id) ? ((a.path < b.path) ? -1 : 1) : (a.id - b.id))),
		};
	});

	const description = { format: 1, generator: `VanGoghTools ${version}`, autosar: 'R22-11', system: systems[0] ?? null, channels };

	return { text: `${JSON.stringify(description, undefined, 2)}\n`, issues: [] };
}


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to turn one frame of an ECU view into a bus frame, without senders/receivers yet
 * 	Parameters:                 - frame: the frame as extractEcu gives it
 * 	Returns:                    - BusFrame: id, length and the signal layout as AUTOSAR states them
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            A missing byte order is little endian, the same rule "vgt config derive" gives Com
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation for a CAN FD frame or a missing id, length or position
 */
function busFrame(frame: EcuViewFrame): BusFrame
{
	const name = lastName(frame.framePath);

	if (frame.canFd)
	{
		throw new Error(`frame "${frame.framePath}" is sent as CAN FD, but the virtual bus carries classic CAN frames only (at most ${CLASSIC_CAN_MAX} bytes). Send it as classic CAN.`);
	}

	if ((frame.identifier === undefined) || (frame.length === undefined))
	{
		throw new Error(`frame "${frame.framePath}" has no ${(frame.identifier === undefined) ? 'IDENTIFIER on its CAN-FRAME-TRIGGERING' : 'FRAME-LENGTH'}. The simulator needs it to send and recognize the frame [TPS_SystemTemplate 14.4.1].`);
	}

	const pdus = frame.pdus.map((pdu) =>
	{
		if ((pdu.startPosition === undefined) || (pdu.length === undefined))
		{
			throw new Error(`PDU "${pdu.pduPath}" in frame "${name}" has no ${(pdu.startPosition === undefined) ? 'START-POSITION in its PDU-TO-FRAME-MAPPING' : 'LENGTH'}, so the simulator can't tell where its signals are.`);
		}

		const signals = pdu.signals.map((signal) =>
		{
			if ((signal.startPosition === undefined) || (signal.length === undefined))
			{
				throw new Error(`signal "${signal.signalPath}" in PDU "${lastName(pdu.pduPath)}" has no ${(signal.startPosition === undefined) ? 'START-POSITION in its I-SIGNAL-TO-I-PDU-MAPPING' : 'LENGTH'}, so the simulator can't pack or unpack it.`);
			}

			return {
				name: lastName(signal.signalPath),
				path: signal.signalPath,
				startPosition: signal.startPosition,
				length: signal.length,
				byteOrder: signal.byteOrder ?? 'MOST-SIGNIFICANT-BYTE-LAST',
				systemSignal: signal.systemSignalPath ?? null,
			};
		});

		return { name: lastName(pdu.pduPath), path: pdu.pduPath, startPosition: pdu.startPosition, length: pdu.length, signals };
	});

	return { name, path: frame.framePath, id: frame.identifier, extended: frame.addressingMode === 'EXTENDED', length: frame.length, senders: [], receivers: [], pdus };
}
