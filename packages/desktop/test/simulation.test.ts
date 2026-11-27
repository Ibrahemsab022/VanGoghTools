/***************************************************************************************************
 * @file:           simulation.test.ts
 * @brief:          Tests for the app's simulation side without Python: the ECU list, serve's lines, start failures
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     07:00 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { lineSplitter, listEcus, parseReadyLine, Simulation } from '../src/simulation.js';


/******************* Helpers *******************/

const EXAMPLE = fileURLToPath(new URL('../../../examples/interior-light/', import.meta.url));

/*every temporary folder a test made, removed after it*/
const made: string[] = [];

function tempFolder(): string
{
	const folder = mkdtempSync(join(tmpdir(), 'vgt-desktop-'));
	made.push(folder);
	return folder;
}

/*a project with the example's bus and nothing built*/
function projectWithBus(): string
{
	const folder = tempFolder();
	mkdirSync(join(folder, 'sim'));
	copyFileSync(join(EXAMPLE, 'sim', 'bus.json'), join(folder, 'sim', 'bus.json'));
	return folder;
}

afterEach(() =>
{
	for (const folder of made.splice(0))
	{
		rmSync(folder, { recursive: true, force: true });
	}
});


/******************* listEcus *******************/

describe('listEcus', () =>
{
	it('lists every sender and receiver of the bus, sorted, none built yet', () =>
	{
		expect(listEcus(projectWithBus())).toEqual({ kind: 'ready', ecus: [{ name: 'BodyEcu', executable: null }, { name: 'DoorEcu', executable: null }] });
	});


	it('finds an ECU that vgt build made (.exe on Windows)', () =>
	{
		const folder = projectWithBus();
		const executable = join(folder, 'build', 'BodyEcu', (process.platform === 'win32') ? 'BodyEcu.exe' : 'BodyEcu');
		mkdirSync(join(folder, 'build', 'BodyEcu'), { recursive: true });
		writeFileSync(executable, '');

		expect(listEcus(folder)).toEqual({ kind: 'ready', ecus: [{ name: 'BodyEcu', executable }, { name: 'DoorEcu', executable: null }] });
	});


	it('explains a project without sim/bus.json, and one that isn\'t JSON', () =>
	{
		const folder = tempFolder();
		expect(listEcus(folder)).toEqual({ kind: 'missing', message: expect.stringContaining('vgt export bus') });

		mkdirSync(join(folder, 'sim'));
		writeFileSync(join(folder, 'sim', 'bus.json'), '{ not json');
		expect(listEcus(folder)).toEqual({ kind: 'missing', message: expect.stringContaining('couldn\'t be read as a bus description') });
	});
});


/******************* serve's lines *******************/

describe('lineSplitter', () =>
{
	it('gives whole lines only, keeps a cut-off one for the next chunk and drops \\r', () =>
	{
		const split = lineSplitter();

		expect(split('{"type": "ok"}\n{"ty')).toEqual(['{"type": "ok"}']);
		expect(split('pe": "replayed"}\r\n\n{"a": 1}\n{"b": 2}\n')).toEqual(['{"type": "replayed"}', '{"a": 1}', '{"b": 2}']);
		expect(split('')).toEqual([]);
	});
});


describe('parseReadyLine', () =>
{
	it('reads the port from serve\'s first line (simulator/src/vgtsim/cli.py) and nothing from other lines', () =>
	{
		expect(parseReadyLine('vgt-sim serve on 127.0.0.1:41733, bus port 47100, simulating DoorEcu')).toBe(41733);
		expect(parseReadyLine('error: something')).toBeNull();
	});
});


/******************* Simulation.start *******************/

describe('Simulation.start', () =>
{
	it('says how to install the simulator when vgt-sim isn\'t on PATH', async () =>
	{
		await expect(Simulation.start(projectWithBus(), [], () => undefined, 'vgt-sim-not-installed')).rejects.toThrow('pip install -e simulator');
	});


	it('passes on what a serve that stops before it\'s ready printed', async () =>
	{
		/*node takes "serve" as a script that doesn't exist, prints why and exits 1: the same shape as serve's own "error: ..."*/
		await expect(Simulation.start(projectWithBus(), [], () => undefined, process.execPath)).rejects.toThrow(/stopped before it was ready \(exit code 1\)\. .*Cannot find module/s);
	});
});
