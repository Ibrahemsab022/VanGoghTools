/***************************************************************************************************
 * @file:           design.e2e.ts
 * @brief:          The Design tab against the real app: building interior-light's model in the app gives the vgt commands' files
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     05:21 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron as electron, expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { findSchema, schemaCacheDir } from '@vangoghtools/core';


/******************* Constants *******************/

/*resolve() drops the trailing separator, see smoke.e2e.ts (CI run 46031180800)*/
const APP = resolve(fileURLToPath(new URL('..', import.meta.url)));
const INTERIOR = fileURLToPath(new URL('../../../examples/interior-light', import.meta.url));

/*the files steps 1-5 of examples/interior-light/commands.txt write*/
const MODEL_FILES = ['Composition.arxml', 'DataTypes.arxml', 'DoorSensor.arxml', 'Interfaces.arxml', 'InteriorLight.arxml'];
const DOORS = ['FrontLeft', 'FrontRight', 'RearLeft', 'RearRight'];

/*editing needs the cached schema, like the vitest tests: skipped without it, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
const SCHEMA_DIR = schemaCacheDir(process.env, process.platform, homedir());
const HAS_SCHEMA = findSchema(SCHEMA_DIR) !== undefined;

if (!HAS_SCHEMA && (process.env.VGT_REQUIRE_SCHEMA === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${SCHEMA_DIR}. Run "vgt schema fetch" before the UI tests.`);
}


/******************* Helpers *******************/

/*the committed file without the hand-added comment lines before <AUTOSAR> (SPDX + description), like example.real.test*/
function committedWithoutComments(name: string): string
{
	const text = readFileSync(join(INTERIOR, name), 'utf8');
	const root = text.indexOf('<AUTOSAR');

	return text.slice(0, root).replace(/<!--[\s\S]*?-->\n/g, '') + text.slice(root);
}


/*fills and runs one form, then waits for the edit's line: the main process wrote the file by then*/
async function submit(window: Page, form: string, fields: Record<string, string>, expected: string): Promise<void>
{
	const locator = window.getByRole('form', { name: form });

	for (const [label, value] of Object.entries(fields))
	{
		const field = locator.getByLabel(label, { exact: true });

		if (await field.evaluate((element) => element.tagName === 'SELECT'))
		{
			await field.selectOption(value);
		}

		else
		{
			await field.fill(value);
		}
	}

	await locator.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(window.getByTestId('edit-result')).toHaveText(expected);
}


/*adds the data-access rows a runnable form needs before its fields can be filled*/
async function addRows(window: Page, form: string, button: string, count: number): Promise<void>
{
	for (let i = 0; i < count; i++)
	{
		await window.getByRole('form', { name: form }).getByRole('button', { name: button }).click();
	}
}


/******************* Tests *******************/

test('building interior-light\'s model in the Design tab writes exactly the files its vgt commands write', async () =>
{
	test.skip(!HAS_SCHEMA, `no R22-11 schema in ${SCHEMA_DIR}: run "vgt schema fetch" first`);
	test.setTimeout(120_000);

	const folder = mkdtempSync(join(tmpdir(), 'vgt-design-e2e-'));
	const app = await electron.launch({ args: [APP, '--project', folder], timeout: 30_000 });

	try
	{
		const window = await app.firstWindow();

		await window.getByRole('button', { name: 'Design' }).click();

		/*1. the data types, the default files are the ones commands.txt names*/
		await submit(window, 'New data type', { Path: '/DataTypes/boolean' }, 'Added IMPLEMENTATION-DATA-TYPE /DataTypes/boolean to DataTypes.arxml');
		await submit(window, 'New data type', { Path: '/DataTypes/DoorState_T', 'Type of': '/DataTypes/boolean' }, 'Added IMPLEMENTATION-DATA-TYPE /DataTypes/DoorState_T to DataTypes.arxml');
		await submit(window, 'New data type', { Path: '/DataTypes/LampState_T', 'Type of': '/DataTypes/boolean' }, 'Added IMPLEMENTATION-DATA-TYPE /DataTypes/LampState_T to DataTypes.arxml');

		/*2. the interfaces*/
		await addRows(window, 'New interface', 'Add data element', 3);
		await submit(window, 'New interface', {
			Path: '/Interfaces/DoorStates_If',
			...Object.fromEntries(DOORS.flatMap((door, index) => [[`Data ${index + 1} name`, door], [`Data ${index + 1} type`, '/DataTypes/DoorState_T']])),
		}, 'Added SENDER-RECEIVER-INTERFACE /Interfaces/DoorStates_If to Interfaces.arxml');
		await submit(window, 'New interface', { Path: '/Interfaces/LampState_If', 'Data 1 name': 'LampState', 'Data 1 type': '/DataTypes/LampState_T' }, 'Added SENDER-RECEIVER-INTERFACE /Interfaces/LampState_If to Interfaces.arxml');

		/*3. the door sensor*/
		await submit(window, 'New component', { Path: '/Swcs/DoorSensor' }, 'Added APPLICATION-SW-COMPONENT-TYPE /Swcs/DoorSensor to DoorSensor.arxml');
		await window.getByRole('button', { name: 'DoorSensor', exact: true }).click();
		await submit(window, 'Add port', { Name: 'DoorsOut', Direction: 'provided', Interface: '/Interfaces/DoorStates_If' }, 'Added P-PORT-PROTOTYPE /Swcs/DoorSensor/DoorsOut to DoorSensor.arxml');
		await addRows(window, 'Add runnable', 'Add data access', 4);
		await submit(window, 'Add runnable', {
			Name: 'DoorSensor_Run',
			...Object.fromEntries(DOORS.flatMap((door, index) => [[`Access ${index + 1} role`, 'sends'], [`Access ${index + 1} data`, `DoorsOut/${door}`]])),
		}, 'Added RUNNABLE-ENTITY /Swcs/DoorSensor/DoorSensor_Behavior/DoorSensor_Run to DoorSensor.arxml');
		await submit(window, 'Add event', { Name: 'Ev_10ms', Trigger: 'timing', 'Period (s)': '0.01', Starts: 'DoorSensor_Run' }, 'Added TIMING-EVENT /Swcs/DoorSensor/DoorSensor_Behavior/Ev_10ms to DoorSensor.arxml');

		/*4. the interior light*/
		await submit(window, 'New component', { Path: '/Swcs/InteriorLight' }, 'Added APPLICATION-SW-COMPONENT-TYPE /Swcs/InteriorLight to InteriorLight.arxml');
		await window.getByRole('button', { name: 'InteriorLight', exact: true }).click();
		await submit(window, 'Add port', { Name: 'DoorsIn', Direction: 'required', Interface: '/Interfaces/DoorStates_If' }, 'Added R-PORT-PROTOTYPE /Swcs/InteriorLight/DoorsIn to InteriorLight.arxml');
		await submit(window, 'Add port', { Name: 'LampOut', Direction: 'provided', Interface: '/Interfaces/LampState_If' }, 'Added P-PORT-PROTOTYPE /Swcs/InteriorLight/LampOut to InteriorLight.arxml');
		await addRows(window, 'Add runnable', 'Add data access', 5);
		await submit(window, 'Add runnable', {
			Name: 'InteriorLight_Run',
			...Object.fromEntries(DOORS.flatMap((door, index) => [[`Access ${index + 1} role`, 'receives'], [`Access ${index + 1} data`, `DoorsIn/${door}`]])),
			'Access 5 role': 'sends',
			'Access 5 data': 'LampOut/LampState',
		}, 'Added RUNNABLE-ENTITY /Swcs/InteriorLight/InteriorLight_Behavior/InteriorLight_Run to InteriorLight.arxml');
		await submit(window, 'Add event', { Name: 'Ev_10ms', Trigger: 'timing', 'Period (s)': '0.01', Starts: 'InteriorLight_Run' }, 'Added TIMING-EVENT /Swcs/InteriorLight/InteriorLight_Behavior/Ev_10ms to InteriorLight.arxml');

		/*5. the composition*/
		await submit(window, 'New composition', { Path: '/Compositions/InteriorLight' }, 'Added COMPOSITION-SW-COMPONENT-TYPE /Compositions/InteriorLight to Composition.arxml');
		await window.getByRole('navigation').getByRole('button', { name: 'InteriorLight', exact: true }).last().click();
		await submit(window, 'Add component', { Name: 'Doors', Type: '/Swcs/DoorSensor' }, 'Added SW-COMPONENT-PROTOTYPE /Compositions/InteriorLight/Doors to Composition.arxml');
		await submit(window, 'Add component', { Name: 'Light', Type: '/Swcs/InteriorLight' }, 'Added SW-COMPONENT-PROTOTYPE /Compositions/InteriorLight/Light to Composition.arxml');
		await submit(window, 'Add connector', { Name: 'DoorStates', Provider: 'Doors/DoorsOut', Requester: 'Light/DoorsIn' }, 'Added ASSEMBLY-SW-CONNECTOR /Compositions/InteriorLight/DoorStates to Composition.arxml');

		/*byte for byte what the vgt commands wrote, and nothing else*/
		expect(readdirSync(folder).sort()).toEqual(MODEL_FILES);

		for (const name of MODEL_FILES)
		{
			expect(readFileSync(join(folder, name), 'utf8'), name).toBe(committedWithoutComments(name));
		}

		/*an interface the ports still use can't go: the app says what would break and the file stays*/
		await window.getByRole('button', { name: 'Remove /Interfaces/DoorStates_If', exact: true }).click();
		await expect(window.getByTestId('edit-result')).toContainText('Interfaces.arxml was not changed, this edit would break the model:');
		await expect(window.getByTestId('edit-result')).toContainText('/Interfaces/DoorStates_If');
		expect(readFileSync(join(folder, 'Interfaces.arxml'), 'utf8')).toBe(committedWithoutComments('Interfaces.arxml'));

		/*a connector can go, and adding it again gives the same file*/
		await window.getByRole('button', { name: 'Remove /Compositions/InteriorLight/DoorStates', exact: true }).click();
		await expect(window.getByTestId('edit-result')).toHaveText('Removed ASSEMBLY-SW-CONNECTOR /Compositions/InteriorLight/DoorStates from Composition.arxml');
		await submit(window, 'Add connector', { Name: 'DoorStates', Provider: 'Doors/DoorsOut', Requester: 'Light/DoorsIn' }, 'Added ASSEMBLY-SW-CONNECTOR /Compositions/InteriorLight/DoorStates to Composition.arxml');
		expect(readFileSync(join(folder, 'Composition.arxml'), 'utf8')).toBe(committedWithoutComments('Composition.arxml'));
	}

	finally
	{
		await app.close();
		rmSync(folder, { recursive: true, force: true });
	}
});
