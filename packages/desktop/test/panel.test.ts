/***************************************************************************************************
 * @file:           panel.test.ts
 * @brief:          Tests for loading a project's sim/panel.json against its bus: both examples, and every teaching error
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           29-11-2026
 * Last Update:     03:25 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { loadPanel } from '../src/panel.js';


/******************* Helpers *******************/

const INTERIOR = fileURLToPath(new URL('../../../examples/interior-light/', import.meta.url));
const SPEED = fileURLToPath(new URL('../../../examples/vehicle-speed/', import.meta.url));

/*every temporary folder a test made, removed after it*/
const made: string[] = [];

/*a project with the interior-light bus and the given panel.json text (none when undefined)*/
function projectWithPanel(panel: unknown): string
{
	const folder = mkdtempSync(join(tmpdir(), 'vgt-panel-'));
	made.push(folder);
	mkdirSync(join(folder, 'sim'));
	copyFileSync(join(INTERIOR, 'sim', 'bus.json'), join(folder, 'sim', 'bus.json'));

	if (panel !== undefined)
	{
		writeFileSync(join(folder, 'sim', 'panel.json'), (typeof panel === 'string') ? panel : JSON.stringify(panel));
	}

	return folder;
}

/*the message of a panel that has to fail*/
function failure(panel: unknown): string
{
	const setup = loadPanel(projectWithPanel(panel));
	expect(setup.kind).toBe('failed');
	return (setup.kind === 'failed') ? setup.message : '';
}

const DOORS = { frontLeft: 'FrontLeft', frontRight: 'FrontRight', rearLeft: 'RearLeft', rearRight: 'RearRight' };

afterEach(() =>
{
	for (const folder of made.splice(0))
	{
		rmSync(folder, { recursive: true, force: true });
	}
});


/******************* loadPanel *******************/

describe('loadPanel', () =>
{
	it('loads the interior-light panel: the vehicle, a switch, a push button, a telltale and the dome light pictures', () =>
	{
		const svg = expect.stringMatching(/^data:image\/svg\+xml;base64,/) as unknown as string;

		expect(loadPanel(INTERIOR)).toEqual({ kind: 'ready', widgets: [
			{ type: 'vehicle', doors: DOORS, lamp: 'LampState' },
			{ type: 'switch', signal: 'FrontLeft', label: 'Front left door', on: 1 },
			{ type: 'button', signal: 'RearRight', label: 'Rear right door (hold)', on: 1 },
			{ type: 'telltale', signal: 'LampState', label: 'Door open', icon: 'door' },
			{ type: 'image', signal: 'LampState', label: 'Dome light', images: [{ value: 0, src: svg }, { value: 1, src: svg }] },
		] });
	});

	it('hands the pictures over as the files themselves', () =>
	{
		const setup = loadPanel(INTERIOR);
		const image = (setup.kind === 'ready') ? setup.widgets.find((widget) => widget.type === 'image') : undefined;
		const on = (image?.type === 'image') ? image.images[1]?.src ?? '' : '';

		expect(Buffer.from(on.split(',')[1] ?? '', 'base64').toString('utf8')).toBe(readFileSync(join(INTERIOR, 'sim', 'images', 'dome-on.svg'), 'utf8'));
	});

	it('loads the vehicle-speed panel: gauge, display, slider, lamp and telltale', () =>
	{
		expect(loadPanel(SPEED)).toEqual({ kind: 'ready', widgets: [
			{ type: 'gauge', signal: 'VehicleSpeed', label: 'Speed', min: 0, max: 200, unit: 'km/h' },
			{ type: 'display', signal: 'VehicleSpeed', label: 'Speed', digits: 5, unit: 'km/h' },
			{ type: 'slider', signal: 'VehicleSpeed', label: 'Set speed', min: 0, max: 200 },
			{ type: 'lamp', signal: 'OverSpeed', label: 'Over speed' },
			{ type: 'telltale', signal: 'OverSpeed', label: 'Over speed', icon: 'speed' },
		] });
	});

	it('gives none without a panel.json, the tab then has no panel', () =>
	{
		expect(loadPanel(projectWithPanel(undefined))).toEqual({ kind: 'none' });
	});

	it('explains a file that is not JSON', () =>
	{
		expect(failure('{ "format": 1,')).toMatch(/isn't valid JSON/);
	});

	it('explains an unknown format', () =>
	{
		expect(failure({ format: 2, widgets: [] })).toMatch(/"format": 1/);
	});

	it('names the widget types it knows', () =>
	{
		expect(failure({ format: 1, widgets: [{ type: 'knob', signal: 'FrontLeft' }] })).toMatch(/"knob".*vehicle, lamp, gauge, slider, switch, button, telltale, display, image/);
	});

	it('names the bus signals when a widget uses one the bus does not have', () =>
	{
		const message = failure({ format: 1, widgets: [{ type: 'lamp', signal: 'Headlight', label: 'Head' }] });
		expect(message).toMatch(/"Headlight" isn't a signal of sim\/bus\.json/);
		expect(message).toMatch(/FrontLeft, FrontRight, LampState, RearLeft, RearRight/);
		expect(message).toMatch(/vgt export bus/);
	});

	it('wants all four doors on a vehicle', () =>
	{
		expect(failure({ format: 1, widgets: [{ type: 'vehicle', doors: { frontLeft: 'FrontLeft' }, lamp: 'LampState' }] })).toMatch(/frontRight/);
	});

	it('wants min below max', () =>
	{
		expect(failure({ format: 1, widgets: [{ type: 'slider', signal: 'LampState', label: 'L', min: 1, max: 1 }] })).toMatch(/min.*below max/);
	});

	it('wants max to fit the signal: a 1-bit signal goes up to 1', () =>
	{
		expect(failure({ format: 1, widgets: [{ type: 'gauge', signal: 'LampState', label: 'L', min: 0, max: 5, unit: '' }] })).toMatch(/1 bit.*0 to 1/);
	});

	it('wants a label on a lamp', () =>
	{
		expect(failure({ format: 1, widgets: [{ type: 'lamp', signal: 'LampState' }] })).toMatch(/label/);
	});

	it('wants a switch\'s on value to fit the signal', () =>
	{
		expect(failure({ format: 1, widgets: [{ type: 'switch', signal: 'FrontLeft', label: 'L', on: 2 }] })).toMatch(/2 isn't a raw value of FrontLeft.*1 bit.*0 to 1/);
	});

	it('names the telltale symbols there are', () =>
	{
		expect(failure({ format: 1, widgets: [{ type: 'telltale', signal: 'LampState', label: 'L', icon: 'fuel' }] })).toMatch(/"fuel".*door, speed, warning, headlight/);
	});

	it('wants pictures on an image, as files under sim/ of a known kind', () =>
	{
		expect(failure({ format: 1, widgets: [{ type: 'image', signal: 'LampState', label: 'L' }] })).toMatch(/needs "images"/);
		expect(failure({ format: 1, widgets: [{ type: 'image', signal: 'LampState', label: 'L', images: { 0: 'off.gif' } }] })).toMatch(/\.svg, \.png, \.jpg, \.jpeg/);
		expect(failure({ format: 1, widgets: [{ type: 'image', signal: 'LampState', label: 'L', images: { 0: 'off.svg' } }] })).toMatch(/off\.svg doesn't exist.*sim folder/);
		expect(failure({ format: 1, widgets: [{ type: 'image', signal: 'LampState', label: 'L', images: { 5: 'off.svg' } }] })).toMatch(/5 isn't a raw value of LampState/);
	});
});
