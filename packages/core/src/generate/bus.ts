/***************************************************************************************************
 * @file:           bus.ts
 * @brief:          Writes the bus description (bus.json) the Python simulator reads: frames, senders, receivers, signal layout
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     06:50 PM, Tuesday, December 1, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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


/** An ECU of the bus description, with the executable "vgt build" made for it, if there is one */
export interface BusEcu
{
	name: string;
	executable: string | null;
}

/** The ECUs of a project's bus, or why there's no bus to simulate */
export type BusEcus =
	| { kind: 'ready'; ecus: BusEcu[] }
	| { kind: 'missing'; message: string };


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


/******************* Reading bus.json *******************/

/**
 * 	Description:                This Function is used to find the bus file of a project: <folder>/sim/bus.json
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - string: the path, whether it exists or not
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function busFile(folder: string): string
{
	return join(folder, 'sim', 'bus.json');
}


/**
 * 	Description:                This Function is used to list the ECUs of a project's bus, and which of them are built
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - BusEcus: the ECUs sorted by name (every sender and receiver of a frame),
 * 								  or a message saying why there's no bus to simulate
 * 	Preconditions:              - None
 * 	Side effects:               Reads sim/bus.json and looks for build/<Ecu>/<Ecu> (.exe on Windows)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function listBusEcus(folder: string): BusEcus
{
	const file = busFile(folder);

	if (!existsSync(file))
	{
		return { kind: 'missing', message: `There's no ${join('sim', 'bus.json')} in this project, so there's no bus to simulate. Write it from the model with Export bus in the app, or "vgt export bus" on the command line.` };
	}

	try
	{
		const bus = JSON.parse(readFileSync(file, 'utf8')) as { channels: { frames: { senders: string[]; receivers: string[] }[] }[] };
		const names = new Set(bus.channels.flatMap((channel) => channel.frames.flatMap((frame) => [...frame.senders, ...frame.receivers])));
		const suffix = (process.platform === 'win32') ? '.exe' : '';

		const ecus = [...names].sort().map((name) =>
		{
			const executable = join(folder, 'build', name, name + suffix);
			return { name, executable: existsSync(executable) ? executable : null };
		});

		return { kind: 'ready', ecus };
	}

	catch (error)
	{
		return { kind: 'missing', message: `${file} couldn't be read as a bus description (${(error as Error).message}). Write it again with Export bus in the app, or "vgt export bus" on the command line.` };
	}
}
