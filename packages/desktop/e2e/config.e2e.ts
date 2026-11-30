/***************************************************************************************************
 * @file:           config.e2e.ts
 * @brief:          The Configuration tab against the real app: derive and generate give the vgt commands' files, the forms edit like vgt config
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     09:02 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron as electron, expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { author, findSchema, loadSchemaIndex, loadSubtypes, schemaCacheDir } from '@vangoghtools/core';
import type { AuthorAction } from '@vangoghtools/core';


/******************* Constants *******************/

/*resolve() drops the trailing separator, see smoke.e2e.ts (CI run 46031180800)*/
const APP = resolve(fileURLToPath(new URL('..', import.meta.url)));
const INTERIOR = fileURLToPath(new URL('../../../examples/interior-light', import.meta.url));

/*the files steps 1-7 of examples/interior-light/commands.txt write: everything derive reads*/
const MODEL_FILES = ['Composition.arxml', 'DataTypes.arxml', 'DoorSensor.arxml', 'Interfaces.arxml', 'InteriorLight.arxml', 'Network.arxml'];

/*editing needs the cached schema, like design.e2e: skipped without it, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
const SCHEMA_DIR = schemaCacheDir(process.env, process.platform, homedir());
const XSD = findSchema(SCHEMA_DIR);

/*building needs GNU make and gcc: skipped without them, a failure in CI (VGT_REQUIRE_GCC=1)*/
const HAS_MAKE = ['make', 'mingw32-make'].some((make) => spawnSync(make, ['--version']).status === 0);

if (!HAS_MAKE && (process.env.VGT_REQUIRE_GCC === '1'))
{
	throw new Error('VGT_REQUIRE_GCC=1 but there\'s no "make" (or "mingw32-make") on the PATH.');
}

if ((XSD === undefined) && (process.env.VGT_REQUIRE_SCHEMA === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${SCHEMA_DIR}. Run "vgt schema fetch" before the UI tests.`);
}

const PDU = '/BodyEcu_Bsw/Com/ComConfig/DoorPdu';


/******************* Helpers *******************/

/*the committed file without the hand-added comment lines before <AUTOSAR> (SPDX + description), like design.e2e*/
function committedWithoutComments(name: string): string
{
	const text = readFileSync(join(INTERIOR, name), 'utf8');
	const root = text.indexOf('<AUTOSAR');

	return text.slice(0, root).replace(/<!--[\s\S]*?-->\n/g, '') + text.slice(root);
}


/*every file of a folder by name*/
function filesOf(folder: string): Map<string, string>
{
	return new Map(readdirSync(folder).map((name) => [name, readFileSync(join(folder, name), 'utf8')]));
}


/*what vgt config set/add/remove would write for this edit in the folder as it is now: core author(), as the CLI runs it*/
function cliText(folder: string, file: string, action: AuthorAction): string
{
	const files = readdirSync(folder).filter((name) => name.endsWith('.arxml')).sort().map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }));

	return author({ files, target: file, schema: loadSchemaIndex(XSD ?? ''), subtypes: loadSubtypes(XSD ?? '') }, action).text;
}


/*the Configuration tab's module tree (the Model tab has data-path items too)*/
function tree(window: Page): ReturnType<Page['getByRole']>
{
	return window.getByRole('navigation', { name: 'Module tree' });
}


/*picks one module or container in the tree, which unfolds the containers on the way to it*/
async function select(window: Page, path: string): Promise<void>
{
	await tree(window).locator(`li[data-path="${path}"]`).getByRole('button', { name: path.split('/').pop(), exact: true }).first().click();
}


/******************* Tests *******************/

test('deriving, generating and building interior-light in the app writes exactly the files its vgt commands write, and exports its bus', async () =>
{
	test.skip(XSD === undefined, `no R22-11 schema in ${SCHEMA_DIR}: run "vgt schema fetch" first`);
	test.setTimeout(120_000);

	const folder = mkdtempSync(join(tmpdir(), 'vgt-config-e2e-'));

	for (const name of MODEL_FILES)
	{
		cpSync(join(INTERIOR, name), join(folder, name));
	}

	cpSync(join(INTERIOR, 'src'), join(folder, 'src'), { recursive: true });

	const app = await electron.launch({ args: [APP, '--project', folder], timeout: 30_000 });

	try
	{
		const window = await app.firstWindow();
		const derive = window.getByRole('form', { name: 'Derive configuration' });
		const generate = window.getByRole('form', { name: 'Generate' });

		await window.getByRole('button', { name: 'Configuration' }).click();

		/*9. vgt config derive, the file name defaults to <Ecu>_Bsw.arxml*/
		for (const ecu of ['DoorEcu', 'BodyEcu'])
		{
			await derive.getByLabel('ECU', { exact: true }).selectOption(`/Ecus/${ecu}`);
			await derive.getByRole('button', { name: 'Derive' }).click();
			await expect(window.getByTestId('edit-result')).toContainText(`/${ecu}_Bsw into ${ecu}_Bsw.arxml`);
			expect(readFileSync(join(folder, `${ecu}_Bsw.arxml`), 'utf8'), ecu).toBe(committedWithoutComments(`${ecu}_Bsw.arxml`));
		}

		/*the tree shows both packages*/
		await expect(tree(window).locator('li[data-path="/DoorEcu_Bsw/Com"]')).toBeVisible();
		await expect(tree(window).locator('li[data-path="/BodyEcu_Bsw/Rte"]')).toBeVisible();

		/*10-13. vgt generate contract/config/rte/build, byte for byte the committed outputs (rule 11)*/
		for (const ecu of ['DoorEcu', 'BodyEcu'])
		{
			await generate.getByLabel('Package', { exact: true }).selectOption(`/${ecu}_Bsw`);
			await generate.getByRole('button', { name: 'Generate' }).click();
			await expect(window.getByTestId('generate-result')).toContainText(`Generated the build folder of ${ecu} in build/${ecu}`);

			for (const sub of ['gen', `bsw/${ecu}`, `rte/${ecu}`])
			{
				expect(filesOf(join(folder, sub)), sub).toEqual(filesOf(join(INTERIOR, sub)));
			}

			expect(readFileSync(join(folder, 'build', ecu, 'Makefile'), 'utf8')).toBe(readFileSync(join(INTERIOR, 'build', ecu, 'Makefile'), 'utf8'));
		}

		/*vgt build: the same, then make, whose output and the executable's name show*/
		if (HAS_MAKE)
		{
			await generate.getByLabel('Package', { exact: true }).selectOption('/BodyEcu_Bsw');
			await generate.getByLabel('Build with make', { exact: true }).check();
			await generate.getByRole('button', { name: 'Generate' }).click();
			await expect(window.getByTestId('generate-result')).toContainText(`Built ${join(folder, 'build', 'BodyEcu', 'BodyEcu')}.`, { timeout: 60_000 });
			expect(existsSync(join(folder, 'build', 'BodyEcu', (process.platform === 'win32') ? 'BodyEcu.exe' : 'BodyEcu'))).toBe(true);
		}

		/*14. vgt export bus, from the Simulation tab, which then lists the bus's ECUs*/
		await window.getByRole('button', { name: 'Simulation' }).click();
		await expect(window.locator('.simulation .hint')).toContainText('There\'s no');
		await window.getByRole('button', { name: 'Export bus' }).click();
		await expect(window.getByTestId('role-BodyEcu')).toBeVisible();
		await expect(window.getByTestId('sim-status')).toContainText('Wrote the bus description to');
		expect(readFileSync(join(folder, 'sim', 'bus.json'), 'utf8')).toBe(readFileSync(join(INTERIOR, 'sim', 'bus.json'), 'utf8'));
	}

	finally
	{
		await app.close();
		rmSync(folder, { recursive: true, force: true });
	}
});


test('the parameter form checks while typing, saves like vgt config set, and adds and removes containers like vgt config add/remove', async () =>
{
	test.skip(XSD === undefined, `no R22-11 schema in ${SCHEMA_DIR}: run "vgt schema fetch" first`);
	test.setTimeout(120_000);

	/*a copy of the example's model, so the committed files stay as they are*/
	const folder = mkdtempSync(join(tmpdir(), 'vgt-config-form-e2e-'));

	for (const name of readdirSync(INTERIOR).filter((file) => file.endsWith('.arxml')))
	{
		cpSync(join(INTERIOR, name), join(folder, name));
	}

	const file = join(folder, 'BodyEcu_Bsw.arxml');
	const app = await electron.launch({ args: [APP, '--project', folder], timeout: 30_000 });

	try
	{
		const window = await app.firstWindow();
		const result = window.getByTestId('edit-result');

		await window.getByRole('button', { name: 'Configuration' }).click();
		await select(window, '/BodyEcu_Bsw/Com/ComConfig');
		await select(window, PDU);

		const form = window.getByRole('region', { name: 'Container DoorPdu' });
		const handle = form.getByTestId('field-ComIPduHandleId');

		/*the definition shows with its ID, and the field starts from the file*/
		await expect(form.getByTestId('field-ComIPduDirection')).toContainText('[ECUC_Com_00493]');
		await expect(handle.getByLabel('ComIPduHandleId', { exact: true })).toHaveValue('0');

		/*an out-of-range value: the core's message with its spec ID shows while typing, the file stays*/
		const before = readFileSync(file, 'utf8');

		await handle.getByLabel('ComIPduHandleId', { exact: true }).fill('70000');
		await expect(handle.getByTestId('check-ComIPduHandleId')).toContainText('outside the allowed range 0..65535 [TPS_ECUC_02027]');
		expect(readFileSync(file, 'utf8')).toBe(before);

		/*a valid one: the check says so, Enter saves exactly what vgt config set writes*/
		const setHandle = { kind: 'configSet', containerPath: PDU, name: 'ComIPduHandleId', value: '7', append: false } as const;
		const expectedHandle = cliText(folder, 'BodyEcu_Bsw.arxml', setHandle);

		await handle.getByLabel('ComIPduHandleId', { exact: true }).fill('7');
		await expect(handle.getByTestId('check-ComIPduHandleId')).toContainText('OK');
		await handle.getByLabel('ComIPduHandleId', { exact: true }).press('Enter');
		await expect(result).toHaveText(`Set ECUC-NUMERICAL-PARAM-VALUE ${PDU}/ComIPduHandleId in BodyEcu_Bsw.arxml`);
		expect(readFileSync(file, 'utf8')).toBe(expectedHandle);

		/*an enumeration is picked from its literals and saved right away [TPS_ECUC_02036]*/
		const setProcessing = { kind: 'configSet', containerPath: PDU, name: 'ComIPduSignalProcessing', value: 'DEFERRED', append: false } as const;
		const expectedProcessing = cliText(folder, 'BodyEcu_Bsw.arxml', setProcessing);

		await form.getByTestId('field-ComIPduSignalProcessing').getByLabel('ComIPduSignalProcessing', { exact: true }).selectOption('DEFERRED');
		await expect(result).toHaveText(`Set ECUC-TEXTUAL-PARAM-VALUE ${PDU}/ComIPduSignalProcessing in BodyEcu_Bsw.arxml`);
		expect(readFileSync(file, 'utf8')).toBe(expectedProcessing);

		/*a container goes in like vgt config add, and out again like vgt config remove: the file is back as it was*/
		const add = { kind: 'configAdd', path: '/BodyEcu_Bsw/Com/ComConfig/SparePdu', definition: 'ComIPdu' } as const;
		const expectedAdd = cliText(folder, 'BodyEcu_Bsw.arxml', add);
		const container = window.getByRole('region', { name: 'Container ComConfig' }).getByRole('form', { name: 'Add container' });

		await select(window, '/BodyEcu_Bsw/Com/ComConfig');

		/*the form starts folded to its name*/
		await window.getByRole('region', { name: 'Container ComConfig' }).locator('summary', { hasText: 'Add container' }).click();
		await container.getByLabel('Definition', { exact: true }).selectOption('ComIPdu');
		await container.getByLabel('Name', { exact: true }).fill('SparePdu');
		await container.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(result).toHaveText('Added ECUC-CONTAINER-VALUE /BodyEcu_Bsw/Com/ComConfig/SparePdu to BodyEcu_Bsw.arxml');
		expect(readFileSync(file, 'utf8')).toBe(expectedAdd);

		await window.getByRole('button', { name: 'Remove /BodyEcu_Bsw/Com/ComConfig/SparePdu', exact: true }).click();
		await expect(result).toHaveText('Removed ECUC-CONTAINER-VALUE /BodyEcu_Bsw/Com/ComConfig/SparePdu from BodyEcu_Bsw.arxml');
		expect(readFileSync(file, 'utf8')).toBe(expectedProcessing);
	}

	finally
	{
		await app.close();
		rmSync(folder, { recursive: true, force: true });
	}
});
