/***************************************************************************************************
 * @file:           design.test.ts
 * @brief:          Tests for the Design tab's main-process side: the model as plain lists, and edits through author()
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           29-11-2026
 * Last Update:     08:48 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { findSchema, schemaCacheDir } from '@vangoghtools/core';

import { editProject } from '../src/design.js';
import { loadProject } from '../src/project.js';


/******************* Setup *******************/

const EXAMPLE = fileURLToPath(new URL('../../../examples/interior-light/', import.meta.url));

/*editing needs the cached schema, like author.real.test: skipped without it, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
const dir = schemaCacheDir(process.env, process.platform, homedir());
const xsdPath = findSchema(dir);

if ((xsdPath === undefined) && (process.env['VGT_REQUIRE_SCHEMA'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${dir}. The CI "schema fetch" step must run before the tests.`);
}

/*every temporary folder a test made, removed after it*/
const made: string[] = [];

afterEach(() =>
{
	for (const folder of made.splice(0))
	{
		rmSync(folder, { recursive: true, force: true });
	}
});


/******************* Helpers *******************/

/*a copy of the example's .arxml files, so an edit can't touch the committed ones*/
function exampleCopy(): string
{
	const folder = mkdtempSync(join(tmpdir(), 'vgt-design-'));
	made.push(folder);

	for (const name of readdirSync(EXAMPLE).filter((file) => file.endsWith('.arxml')))
	{
		cpSync(join(EXAMPLE, name), join(folder, name));
	}

	return folder;
}


/*every .arxml of a folder by name, to show nothing else changed*/
function snapshot(folder: string): Map<string, string>
{
	return new Map(readdirSync(folder).filter((file) => file.endsWith('.arxml')).map((name) => [name, readFileSync(join(folder, name), 'utf8')]));
}


/******************* Tests *******************/

describe('readDesign', () =>
{
	it('lists the interior-light model the way the vgt commands wrote it', () =>
	{
		const project = loadProject(EXAMPLE);

		if (project.kind !== 'loaded')
		{
			throw new Error(project.message);
		}

		const { design } = project;

		expect(design.dataTypes.find((type) => type.name === 'DoorState_T')).toEqual({ path: '/DataTypes/DoorState_T', name: 'DoorState_T', file: 'DataTypes.arxml', typeOf: '/DataTypes/boolean' });
		expect(design.interfaces.find((item) => item.name === 'LampState_If')?.data).toEqual([{ name: 'LampState', path: '/Interfaces/LampState_If/LampState', typePath: '/DataTypes/LampState_T' }]);

		const light = design.components.find((swc) => swc.name === 'InteriorLight');

		expect(light?.file).toBe('InteriorLight.arxml');
		expect(light?.ports.map((port) => [port.name, port.direction, port.interfacePath])).toEqual([['DoorsIn', 'required', '/Interfaces/DoorStates_If'], ['LampOut', 'provided', '/Interfaces/LampState_If']]);
		expect(light?.runnables[0]?.accesses).toEqual([
			{ role: 'sends', port: 'LampOut', data: 'LampState' },
			...['FrontLeft', 'FrontRight', 'RearLeft', 'RearRight'].map((data) => ({ role: 'receives', port: 'DoorsIn', data })),
		]);
		expect(light?.events).toEqual([{ name: 'Ev_10ms', path: '/Swcs/InteriorLight/InteriorLight_Behavior/Ev_10ms', kind: 'timing', starts: 'InteriorLight_Run', period: 0.01 }]);

		/*the composition isn't listed as a component, it has its own list*/
		expect(design.components.map((swc) => swc.name)).toEqual(['DoorSensor', 'InteriorLight']);
		expect(design.compositions).toEqual([expect.objectContaining({
			path: '/Compositions/InteriorLight',
			file: 'Composition.arxml',
			components: [{ name: 'Doors', path: '/Compositions/InteriorLight/Doors', typePath: '/Swcs/DoorSensor' }, { name: 'Light', path: '/Compositions/InteriorLight/Light', typePath: '/Swcs/InteriorLight' }],
			connectors: [{ name: 'DoorStates', path: '/Compositions/InteriorLight/DoorStates', provider: { component: 'Doors', port: 'DoorsOut' }, requester: { component: 'Light', port: 'DoorsIn' } }],
		})]);
	});


	it('lists the interior-light network the way the vgt commands wrote it', () =>
	{
		const project = loadProject(EXAMPLE);

		if (project.kind !== 'loaded')
		{
			throw new Error(project.message);
		}

		const { network } = project.design;
		const mapping = '/System/InteriorLightSystem/InteriorLightSystem_Mapping';

		expect(network.systems).toEqual([{
			path: '/System/InteriorLightSystem',
			name: 'InteriorLightSystem',
			file: 'Network.arxml',
			rootPath: '/Compositions/InteriorLight',
			swcMappings: [
				{ path: `${mapping}/Doors_To_DoorEcu`, component: 'Doors', ecuPath: '/Ecus/DoorEcu' },
				{ path: `${mapping}/Light_To_BodyEcu`, component: 'Light', ecuPath: '/Ecus/BodyEcu' },
			],
			dataMappings: [
				...['FrontLeft', 'FrontRight', 'RearLeft', 'RearRight'].map((door) => ({ item: `Doors/DoorsOut/${door}`, signalPath: `/Signals/${door}_System` })),
				{ item: 'Light/LampOut/LampState', signalPath: '/Signals/LampState_System' },
			],
		}]);
		expect(network.ecus.map((ecu) => ecu.path)).toEqual(['/Ecus/DoorEcu', '/Ecus/BodyEcu']);
		expect(network.cans).toEqual([{ path: '/Network/BodyCan', name: 'BodyCan', file: 'Network.arxml', baudrate: 500000, ecuPaths: ['/Ecus/DoorEcu', '/Ecus/BodyEcu'] }]);
		expect(network.signals.find((signal) => signal.name === 'RearLeft')).toEqual({ path: '/Signals/RearLeft', name: 'RearLeft', file: 'Network.arxml', length: 1, systemSignalPath: '/Signals/RearLeft_System' });
		expect(network.pdus.find((pdu) => pdu.name === 'DoorPdu')?.signals).toEqual(['FrontLeft', 'FrontRight', 'RearLeft', 'RearRight'].map((door, startBit) => ({ path: `/Signals/${door}`, startBit })));
		expect(network.frames.map((frame) => [frame.name, frame.pduPath])).toEqual([['DoorFrame', '/Pdus/DoorPdu'], ['LampFrame', '/Pdus/LampPdu']]);
	});
});


describe('editProject', () =>
{
	it('only edits a bare .arxml name inside the folder', () =>
	{
		const folder = exampleCopy();
		const before = snapshot(folder);

		for (const file of ['../Outside.arxml', 'sub/Swcs.arxml', 'Swcs.txt', ''])
		{
			expect(editProject(folder, file, { kind: 'swc', path: '/Swcs/X' })).toMatchObject({ ok: false, message: expect.stringContaining('isn\'t a file name the app can edit') });
		}

		expect(snapshot(folder)).toEqual(before);
	});


	it('refuses a network edit whose numbers aren\'t whole numbers in range, and says what to type', () =>
	{
		const folder = exampleCopy();
		const before = snapshot(folder);
		const refused = (action: Parameters<typeof editProject>[2], field: string): void =>
		{
			expect(editProject(folder, 'Network.arxml', action)).toMatchObject({ ok: false, message: expect.stringContaining(`"${field}" needs a whole number`), issues: [] });
		};

		refused({ kind: 'can', path: '/Network/X', baudrate: Number.NaN, ecuPaths: ['/Ecus/DoorEcu'] }, 'Baudrate');
		refused({ kind: 'can', path: '/Network/X', baudrate: 0, ecuPaths: ['/Ecus/DoorEcu'] }, 'Baudrate');
		refused({ kind: 'signal', path: '/Signals/X', length: 1.5 }, 'Length');
		refused({ kind: 'pdu', path: '/Pdus/X', length: 1, signals: [{ path: '/Signals/FrontLeft', startBit: -1 }] }, 'Signal 1 start bit');
		refused({ kind: 'frame', path: '/Frames/X', canPath: '/Network/BodyCan', id: Number.NaN, pduPath: '/Pdus/DoorPdu', senderPath: '/Ecus/DoorEcu', receiverPaths: ['/Ecus/BodyEcu'] }, 'Id');
		expect(snapshot(folder)).toEqual(before);
	});


	it.skipIf(xsdPath === undefined)('writes an edit like the vgt command, and a remove brings the file back byte for byte', () =>
	{
		const folder = exampleCopy();
		const before = snapshot(folder);
		const port = { kind: 'port', swcPath: '/Swcs/InteriorLight', name: 'Spare', direction: 'required', interfacePath: '/Interfaces/DoorStates_If' } as const;

		expect(editProject(folder, 'InteriorLight.arxml', port)).toEqual({ ok: true, message: 'Added R-PORT-PROTOTYPE /Swcs/InteriorLight/Spare to InteriorLight.arxml', issues: [] });
		expect(readFileSync(join(folder, 'InteriorLight.arxml'), 'utf8')).toContain('<SHORT-NAME>Spare</SHORT-NAME>');

		expect(editProject(folder, 'InteriorLight.arxml', { kind: 'remove', path: '/Swcs/InteriorLight/Spare' }))
			.toEqual({ ok: true, message: 'Removed R-PORT-PROTOTYPE /Swcs/InteriorLight/Spare from InteriorLight.arxml', issues: [] });
		expect(snapshot(folder)).toEqual(before);
	});


	it.skipIf(xsdPath === undefined)('refuses an edit that would break the model, or one that can\'t be built, and writes nothing', () =>
	{
		const folder = exampleCopy();
		const before = snapshot(folder);
		const used = editProject(folder, 'Interfaces.arxml', { kind: 'remove', path: '/Interfaces/DoorStates_If' });

		expect(used.ok).toBe(false);
		expect(used.message).toBe('Interfaces.arxml was not changed, this edit would break the model:');
		expect(used.issues).toContainEqual(expect.objectContaining({ file: 'DoorSensor.arxml', message: expect.stringContaining('/Interfaces/DoorStates_If') }));

		expect(editProject(folder, 'Interfaces.arxml', { kind: 'remove', path: '/Interfaces/Nope' }))
			.toMatchObject({ ok: false, message: expect.stringContaining('"/Interfaces/Nope" doesn\'t exist'), issues: [] });
		expect(snapshot(folder)).toEqual(before);
	});
}, 30_000);
