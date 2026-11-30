/***************************************************************************************************
 * @file:           panel.ts
 * @brief:          Loads a project's sim/panel.json, the widgets of its simulation panel, checked against sim/bus.json
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           29-11-2026
 * Last Update:     12:56 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { busFile } from '@vangoghtools/core';


/******************* Types *******************/

/** The four doors of the top-view vehicle */
export type DoorName = 'frontLeft' | 'frontRight' | 'rearLeft' | 'rearRight';

/** One widget of the panel, each bound to bus signals by name (raw values, like vgt-sim serve's) */
export type PanelWidget =
	| { type: 'vehicle'; doors: Record<DoorName, string>; lamp: string }
	| { type: 'lamp'; signal: string; label: string }
	| { type: 'gauge'; signal: string; label: string; min: number; max: number; unit?: string }
	| { type: 'slider'; signal: string; label: string; min: number; max: number };

/** A project's panel: none without sim/panel.json, or why it couldn't be used */
export type PanelSetup =
	| { kind: 'none' }
	| { kind: 'ready'; widgets: PanelWidget[] }
	| { kind: 'failed'; message: string };


/******************* Constants *******************/

const TYPES = ['vehicle', 'lamp', 'gauge', 'slider'];
const DOORS: DoorName[] = ['frontLeft', 'frontRight', 'rearLeft', 'rearRight'];


/******************* Helpers *******************/

/*the bus's signals with their length in bits, the names serve's frames and set use*/
function busSignals(folder: string): Map<string, number>
{
	const bus = JSON.parse(readFileSync(busFile(folder), 'utf8')) as { channels: { frames: { pdus: { signals: { name: string; length: number }[] }[] }[] }[] };
	return new Map(bus.channels.flatMap((channel) => channel.frames.flatMap((frame) => frame.pdus.flatMap((pdu) => pdu.signals.map((signal) => [signal.name, signal.length] as const)))));
}

/*a field that has to be a non-empty string*/
function text(widget: Record<string, unknown>, field: string, where: string): string
{
	const value = widget[field];

	if ((typeof value !== 'string') || (value === ''))
	{
		throw new Error(`${where} needs "${field}" as a text.`);
	}

	return value;
}

/*a signal name that has to be on the bus*/
function signal(widget: Record<string, unknown>, field: string, where: string, signals: Map<string, number>): string
{
	const name = text(widget, field, where);

	if (!signals.has(name))
	{
		throw new Error(`${where}: "${name}" isn't a signal of sim/bus.json. Its signals are ${[...signals.keys()].sort().join(', ')}. If you renamed or added one in the model, write the bus again with "vgt export bus".`);
	}

	return name;
}

/*min and max of a gauge or slider: whole numbers, min below max, max within the signal's raw range*/
function range(widget: Record<string, unknown>, name: string, where: string, signals: Map<string, number>): { min: number; max: number }
{
	const { min, max } = widget;
	const bits = signals.get(name) ?? 0;
	const top = (2 ** bits) - 1;

	if (!Number.isInteger(min) || !Number.isInteger(max))
	{
		throw new Error(`${where} needs "min" and "max" as whole numbers: the panel works with raw signal values.`);
	}

	if ((min as number) >= (max as number))
	{
		throw new Error(`${where}: min (${String(min)}) has to be below max (${String(max)}).`);
	}

	if (((min as number) < 0) || ((max as number) > top))
	{
		throw new Error(`${where}: ${name} has ${bits} bit${(bits === 1) ? '' : 's'}, so its raw value goes from 0 to ${top}. Keep min and max in that range.`);
	}

	return { min: min as number, max: max as number };
}

/*one widget of the file, checked and with only the fields the panel uses*/
function readWidget(raw: unknown, index: number, signals: Map<string, number>): PanelWidget
{
	const widget = ((typeof raw === 'object') && (raw !== null)) ? raw as Record<string, unknown> : {};
	const type = widget.type;
	let where = `Widget ${index + 1}`;

	if ((typeof type !== 'string') || !TYPES.includes(type))
	{
		throw new Error(`${where} has the type ${JSON.stringify(type)}, but the panel knows ${TYPES.join(', ')}.`);
	}

	where = `${where} (${type})`;

	switch (type)
	{
		case 'vehicle':
		{
			const doors = ((typeof widget.doors === 'object') && (widget.doors !== null)) ? widget.doors as Record<string, unknown> : {};
			const named = Object.fromEntries(DOORS.map((door) => [door, signal(doors, door, `${where}, doors`, signals)])) as Record<DoorName, string>;
			return { type, doors: named, lamp: signal(widget, 'lamp', where, signals) };
		}

		case 'lamp':
		{
			return { type, signal: signal(widget, 'signal', where, signals), label: text(widget, 'label', where) };
		}

		case 'gauge':
		{
			const name = signal(widget, 'signal', where, signals);
			const gauge: PanelWidget = { type, signal: name, label: text(widget, 'label', where), ...range(widget, name, where, signals) };
			return (typeof widget.unit === 'string') ? { ...gauge, unit: widget.unit } : gauge;
		}

		default:
		{
			const name = signal(widget, 'signal', where, signals);
			return { type: 'slider', signal: name, label: text(widget, 'label', where), ...range(widget, name, where, signals) };
		}
	}
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to load the panel of a project: <folder>/sim/panel.json
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - PanelSetup: none without the file, the checked widgets, or a message that says what to fix
 * 	Preconditions:              - None
 * 	Side effects:               Reads sim/panel.json and sim/bus.json
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function loadPanel(folder: string): PanelSetup
{
	const file = join(folder, 'sim', 'panel.json');

	if (!existsSync(file))
	{
		return { kind: 'none' };
	}

	let panel: unknown;

	try
	{
		panel = JSON.parse(readFileSync(file, 'utf8'));
	}

	catch (error)
	{
		return { kind: 'failed', message: `${file} isn't valid JSON (${(error as Error).message}).` };
	}

	try
	{
		const { format, widgets } = ((typeof panel === 'object') && (panel !== null)) ? panel as Record<string, unknown> : {};

		if ((format !== 1) || !Array.isArray(widgets))
		{
			throw new Error('It needs "format": 1 and a "widgets" list, the only panel format there is so far.');
		}

		const signals = busSignals(folder);
		return { kind: 'ready', widgets: widgets.map((widget, index) => readWidget(widget, index, signals)) };
	}

	catch (error)
	{
		return { kind: 'failed', message: `${join('sim', 'panel.json')}: ${(error as Error).message}` };
	}
}
