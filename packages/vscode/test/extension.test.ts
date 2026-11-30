/***************************************************************************************************
 * @file:           extension.test.ts
 * @brief:          Tests for the extension's logic without VS Code: which SWC a file is, its APIs, the command lines
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     01:01 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { apisFor, swcOfFile } from '../src/apis.js';
import { buildLines, ecuPackages, generateLines, runPlan, testLine } from '../src/commands.js';


/******************* Helpers *******************/

const EXAMPLE = fileURLToPath(new URL('../../../examples/interior-light/', import.meta.url));

/*the vgt lines of commands.txt, without the comment lines*/
const COMMANDS = readFileSync(join(EXAMPLE, 'commands.txt'), 'utf8').split(/\r?\n/);

/*every temporary folder a test made, removed after it*/
const made: string[] = [];

/*a copy of the example's model files (and its bus), nothing generated or built*/
function copyOfExample(): string
{
	const folder = mkdtempSync(join(tmpdir(), 'vgt-vscode-'));
	made.push(folder);

	for (const name of readdirSync(EXAMPLE).filter((file) => file.endsWith('.arxml')))
	{
		copyFileSync(join(EXAMPLE, name), join(folder, name));
	}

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


/******************* Tests *******************/

describe('swcOfFile', () =>
{
	it('reads <folder>/src/<Swc>.c as the SWC type <Swc> of that project', () =>
	{
		expect(swcOfFile(join(EXAMPLE, 'src', 'InteriorLight.c'))).toEqual({ folder: join(EXAMPLE, '.'), swc: 'InteriorLight' });
	});


	it('leaves every other file alone', () =>
	{
		expect(swcOfFile(join(EXAMPLE, 'gen', 'Rte_InteriorLight.h'))).toBeNull();
		expect(swcOfFile(join(EXAMPLE, 'rte', 'BodyEcu', 'Rte.c'))).toBeNull();
		expect(swcOfFile(join(EXAMPLE, 'src', 'Interior-Light.c'))).toBeNull();
	});
});


describe('apisFor', () =>
{
	/*[SWS_Rte_01274] the names the committed contract header maps*/
	it('gives the APIs of gen/Rte_<Swc>.h', () =>
	{
		const header = readFileSync(join(EXAMPLE, 'gen', 'Rte_InteriorLight.h'), 'utf8');
		const defined = [...header.matchAll(/^#define (Rte_(?:Read|Write)_\w+) /gm)].map((match) => match[1]);

		expect(apisFor(EXAMPLE, 'InteriorLight').apis.map((api) => api.name)).toEqual(defined);
	});


	it('reads the model again only when an .arxml file changed', () =>
	{
		const folder = copyOfExample();
		const first = apisFor(folder, 'DoorSensor');

		expect(apisFor(folder, 'DoorSensor')).toBe(first);

		utimesSync(join(folder, 'DoorSensor.arxml'), new Date(), new Date(Date.now() + 5000));
		expect(apisFor(folder, 'DoorSensor')).not.toBe(first);
		expect(apisFor(folder, 'DoorSensor')).toEqual(first);
	});
});


describe('command lines', () =>
{
	it('finds the ECU packages and their ECUs', () =>
	{
		expect(ecuPackages(EXAMPLE)).toEqual([{ path: '/BodyEcu_Bsw', ecu: 'BodyEcu' }, { path: '/DoorEcu_Bsw', ecu: 'DoorEcu' }]);
	});


	it('explains a project without module configurations', () =>
	{
		const folder = copyOfExample();
		rmSync(join(folder, 'BodyEcu_Bsw.arxml'));
		rmSync(join(folder, 'DoorEcu_Bsw.arxml'));

		expect(ecuPackages(folder)).toEqual({ message: expect.stringContaining('vgt config derive') });
	});


	/*golden: the same lines as the example's commands.txt, steps 10-13*/
	it('generates with the lines of commands.txt', () =>
	{
		const packages = ecuPackages(EXAMPLE);
		expect(Array.isArray(packages)).toBe(true);

		const lines = generateLines('vgt', Array.isArray(packages) ? packages : []);

		expect([...lines].sort()).toEqual(COMMANDS.filter((line) => line.startsWith('vgt generate ')).sort());
	});


	it('builds with "vgt build" and the arguments of commands.txt step 13', () =>
	{
		const lines = buildLines('node main.js', [{ path: '/DoorEcu_Bsw', ecu: 'DoorEcu' }]);
		const step13 = COMMANDS.find((line) => line.startsWith('vgt generate build . --package /DoorEcu_Bsw'));

		expect(lines).toEqual([step13?.replace('vgt generate build', 'node main.js build')]);
	});


	it('runs the built ECUs and lets vgt-sim play the others', () =>
	{
		const folder = copyOfExample();
		const executable = join(folder, 'build', 'BodyEcu', (process.platform === 'win32') ? 'BodyEcu.exe' : 'BodyEcu');
		mkdirSync(join(folder, 'build', 'BodyEcu'), { recursive: true });
		writeFileSync(executable, '');

		expect(runPlan(folder)).toEqual([
			{ name: 'BodyEcu', line: (process.platform === 'win32') ? '.\\build\\BodyEcu\\BodyEcu.exe' : './build/BodyEcu/BodyEcu' },
			{ name: 'vgt-sim', line: 'vgt-sim run sim/bus.json --simulate DoorEcu' },
		]);
	});


	it('explains a project without a bus', () =>
	{
		const folder = copyOfExample();
		rmSync(join(folder, 'sim'), { recursive: true });

		expect(runPlan(folder)).toEqual({ message: expect.stringContaining('vgt export bus') });
	});


	/*golden: commands.txt step 15*/
	it('tests with the pytest line of commands.txt', () =>
	{
		expect(COMMANDS.map((line) => line.replace(/^#\s+/, ''))).toContain(testLine(EXAMPLE.replace(/[\\/]$/, '')));
	});
});
