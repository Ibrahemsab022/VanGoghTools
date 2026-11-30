/***************************************************************************************************
 * @file:           example.real.test.ts
 * @brief:          Replays the examples' commands.txt and compares with the committed example files
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     09:04 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
	checkBehaviors, checkEcucValues, checkReferences, findSchema, loadBundledDefinitions, loadModel, loadSchemaIndex, loadSubtypes, schemaCacheDir,
	validateAgainstSchema,
} from '@vangoghtools/core';

import { run } from '../src/cli.js';
import type { CliIo } from '../src/cli.js';


/******************* Setup *******************/

/*needs the real schema like every authoring command: skipped without it, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
const schemaDir = schemaCacheDir(process.env, process.platform, homedir());
const xsdPath = findSchema(schemaDir);

if ((xsdPath === undefined) && (process.env['VGT_REQUIRE_SCHEMA'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${schemaDir}. The CI "schema fetch" step must run before the tests.`);
}

if (xsdPath === undefined)
{
	console.warn(`[example.real.test] skipped: no verified R22-11 schema in ${schemaDir}. Run "vgt schema fetch" to enable it.`);
}

const EXAMPLE_URL = new URL('../../../examples/vehicle-speed/', import.meta.url);
const NAMES = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml', 'Composition.arxml', 'Network.arxml', 'SensorEcu_Bsw.arxml', 'DashboardEcu_Bsw.arxml'];

/*the vgt lines of a command file as argument lists, comments and blank lines skipped*/
function commandsOf(url: URL): string[][]
{
	return readFileSync(url, 'utf8').split('\n')
		.map((line) => line.trim())
		.filter((line) => line.startsWith('vgt '))
		.map((line) => line.split(/\s+/).slice(1));
}

/*C4's hand-made SensorEcu configuration (EcuC, Com, PduR), kept as a test of the config commands*/
const CONFIG_COMMANDS = commandsOf(new URL('fixtures/config-commands.txt', import.meta.url));
const CONFIG_FIXTURE = new URL('../../core/test/fixtures/ecuc-sensor-bsw.arxml', import.meta.url);


/******************* Helpers *******************/

/*an in-memory folder, the real schema (loaded once), writes land in the map*/
function memoryFolder(files: Map<string, string>): CliIo
{
	const schema = loadSchemaIndex(xsdPath ?? '');
	const subtypes = loadSubtypes(xsdPath ?? '');

	return {
		readFile: (path) =>
		{
			const text = files.get(path);

			if (text === undefined)
			{
				throw new Error(`ENOENT: no such file or directory, open '${path}'`);
			}

			return text;
		},
		schemaDir,
		fetchSchema: () => Promise.reject(new Error('no network in tests')),
		findSchema: () => xsdPath,
		validateSchema: validateAgainstSchema,
		loadSubtypes: () => subtypes,
		loadSchemaIndex: () => schema,
		writeFile: (path, text) => { files.set(path, text); },
		listArxml: (dir) => [...files.keys()].filter((path) => (dirname(path) === dir) && path.endsWith('.arxml')).sort(),
		runProgram: () => { throw new Error('no programs run in this test'); },
	};
}


/*the committed file without the hand-added comment lines before <AUTOSAR> (SPDX + description)*/
function committedWithoutComments(name: string | URL, exampleUrl = EXAMPLE_URL): string
{
	const text = readFileSync((typeof name === 'string') ? new URL(name, exampleUrl) : name, 'utf8');
	const root = text.indexOf('<AUTOSAR');

	return text.slice(0, root).replace(/<!--[\s\S]*?-->\n/g, '') + text.slice(root);
}


/*replays an example's commands.txt in memory: it must give exactly the committed files, and they must pass the schema
  and every model check; the model files and the ECUs are the ones committed in the example's folder and bsw/*/
async function replayExample(exampleUrl: URL): Promise<void>
{
	const names = readdirSync(exampleUrl).filter((name) => name.endsWith('.arxml')).sort();
	const ecus = readdirSync(new URL('bsw/', exampleUrl)).sort();

	/*the application sources step 13 builds with, as the student wrote them*/
	const files = new Map(readdirSync(new URL('src/', exampleUrl)).map((name) => [join('src', name), readFileSync(new URL(`src/${name}`, exampleUrl), 'utf8')]));
	const io = memoryFolder(files);

	for (const args of commandsOf(new URL('commands.txt', exampleUrl)))
	{
		expect(await run(args, io), args.join(' ')).toMatchObject({ exitCode: 0 });
	}

	/*the model files, the ECU views in extract/, the contract headers in gen/, each ECU's config headers in bsw/<Ecu>/ and its RTE in rte/<Ecu>/*/
	const generated = [...files.keys()].filter((path) => dirname(path) === 'gen');
	const views = [...files.keys()].filter((path) => dirname(path) === 'extract');
	const configs = [...files.keys()].filter((path) => ['bsw', 'rte'].includes(dirname(dirname(path))));

	expect([...files.keys()].filter((path) => dirname(path) === '.').sort()).toEqual(names);
	expect(generated.map((path) => basename(path)).sort()).toEqual(readdirSync(new URL('gen/', exampleUrl)).sort());
	expect(views.map((path) => basename(path)).sort()).toEqual(readdirSync(new URL('extract/', exampleUrl)).sort());
	expect(configs.map((path) => path.split(sep).join('/')).sort()).toEqual(['bsw', 'rte'].flatMap((folder) => ecus.flatMap((ecu) => readdirSync(new URL(`${folder}/${ecu}/`, exampleUrl)).map((name) => `${folder}/${ecu}/${name}`))).sort());

	for (const name of names)
	{
		expect(files.get(name), name).toBe(committedWithoutComments(name, exampleUrl));
	}

	/*of each build folder only the Makefile is committed, the rest is what steps 10-12 and the runtime give*/
	for (const ecu of ecus)
	{
		expect(files.get(join('build', ecu, 'Makefile')), ecu).toBe(readFileSync(new URL(`build/${ecu}/Makefile`, exampleUrl), 'utf8'));
	}

	/*the simulator's bus description (step 14), stored under --out as typed*/
	expect(files.get('sim/bus.json')).toBe(readFileSync(new URL('sim/bus.json', exampleUrl), 'utf8'));

	for (const path of [...generated, ...views, ...configs])
	{
		expect(files.get(path), path).toBe(readFileSync(new URL(path.split(sep).join('/'), exampleUrl), 'utf8'));
	}

	const inputs = names.map((name) => ({ name, text: files.get(name) ?? '' }));
	const { model, issues } = loadModel(inputs);

	expect(await validateAgainstSchema(inputs, { xsdPath: xsdPath ?? '', preload: [join(dirname(xsdPath ?? ''), 'xml.xsd')] })).toEqual([]);
	expect([...issues, ...checkReferences(model, loadSubtypes(xsdPath ?? '')), ...checkBehaviors(model)]).toEqual([]);

	/*the derived BSW configurations are complete: no errors and no missing values either*/
	expect(checkEcucValues(model, loadBundledDefinitions())).toEqual([]);
}


/******************* Tests *******************/

/*interior-light: four BOOLEAN signals in one I-PDU, typed from their data [ECUC_Com_00127]. 30 s per test: a replay
  takes about 4.5 s here, more on a Windows runner (the default is 5 s)*/
describe.skipIf(xsdPath === undefined)('examples/interior-light/commands.txt - real R22-11 schema', () =>
{
	it('builds exactly the committed example, and it passes the schema and the model checks', async () =>
	{
		await replayExample(new URL('../../../examples/interior-light/', import.meta.url));
	});
}, 30_000);


/*seatbelt: the tutorials' project (docs/tutorials/), two BOOLEAN signals in one I-PDU*/
describe.skipIf(xsdPath === undefined)('examples/seatbelt/commands.txt - real R22-11 schema', () =>
{
	it('builds exactly the committed example, and it passes the schema and the model checks', async () =>
	{
		await replayExample(new URL('../../../examples/seatbelt/', import.meta.url));
	});
}, 30_000);


describe.skipIf(xsdPath === undefined)('examples/vehicle-speed/commands.txt - real R22-11 schema', () =>
{
	it('builds exactly the committed example, and it passes the schema and the model checks', async () =>
	{
		await replayExample(EXAMPLE_URL);
	});

	it('leaves the files alone when a command would break the model, and says why', async () =>
	{
		const files = new Map(NAMES.map((name) => [name, committedWithoutComments(name)]));
		const before = new Map(files);
		const io = memoryFolder(files);

		/*a second port with the same name, and a dashboard runnable sending through its R-port*/
		const duplicate = await run(['port', 'add', 'Dashboard.arxml', '/Swcs/Dashboard', 'SpeedIn', '--requires', '/Interfaces/VehicleSpeed_If'], io);
		const wrongWay = await run(['runnable', 'add', 'Dashboard.arxml', '/Swcs/Dashboard', 'Dashboard_Tx', '--sends', 'SpeedIn/Speed'], io);
		const missing = await run(['port', 'add', 'Dashboard.arxml', '/Swcs/Dashboard', 'X', '--provides', '/Interfaces/Nope'], io);

		expect(duplicate.exitCode).toBe(1);
		expect(duplicate.output).toMatch(/^error: Dashboard\.arxml was not changed, this edit would break the model:\nDashboard\.arxml:\d+:\d+: error: .*\[constr_2508\]/);
		expect(wrongWay.output).toContain('is a R port');
		expect(missing.output).toBe('error: "/Interfaces/Nope" doesn\'t exist in any .arxml file of this folder. References use absolute short-name paths like /Package/Element [TPS_GST_00169].');
		expect(files).toEqual(before);
	});


	it('says what a config command did: the defaults it wrote, the value it set, what it removed', async () =>
	{
		const files = new Map(NAMES.map((name) => [name, committedWithoutComments(name)]));
		const io = memoryFolder(files);
		const paths = '/SensorEcu_Bsw/PduR/PduRRoutingPaths';

		expect((await run(['config', 'add', 'SensorEcu_Bsw.arxml', `${paths}/Spare`, '--def', 'PduRSrcPdu'], io)).output).toBe([
			`Added ECUC-CONTAINER-VALUE ${paths}/Spare to SensorEcu_Bsw.arxml`,
			`  default ${paths}/Spare/PduRSrcPduUpTxConf = true`,
		].join('\n'));
		expect((await run(['config', 'set', 'SensorEcu_Bsw.arxml', `${paths}/Spare`, 'PduRSourcePduHandleId=1'], io)).output)
			.toBe(`Set ECUC-NUMERICAL-PARAM-VALUE ${paths}/Spare/PduRSourcePduHandleId = 1 in SensorEcu_Bsw.arxml`);
		expect((await run(['config', 'remove', 'SensorEcu_Bsw.arxml', `${paths}/Spare`, '--value', 'PduRSrcPduUpTxConf'], io)).output)
			.toBe(`Removed ECUC-NUMERICAL-PARAM-VALUE ${paths}/Spare/PduRSrcPduUpTxConf from SensorEcu_Bsw.arxml`);
		expect((await run(['config', 'remove', 'SensorEcu_Bsw.arxml', `${paths}/Spare`], io)).output)
			.toBe(`Removed ECUC-CONTAINER-VALUE ${paths}/Spare from SensorEcu_Bsw.arxml`);
		expect(files.get('SensorEcu_Bsw.arxml')).toBe(committedWithoutComments('SensorEcu_Bsw.arxml'));
	});


	it('removes an element with vgt element remove, and refuses while something still refers to it', async () =>
	{
		const files = new Map(NAMES.map((name) => [name, committedWithoutComments(name)]));
		const io = memoryFolder(files);

		await run(['port', 'add', 'Dashboard.arxml', '/Swcs/Dashboard', 'Spare', '--requires', '/Interfaces/VehicleSpeed_If'], io);
		expect((await run(['element', 'remove', 'Dashboard.arxml', '/Swcs/Dashboard/Spare'], io)).output).toBe('Removed R-PORT-PROTOTYPE /Swcs/Dashboard/Spare from Dashboard.arxml');
		expect(files.get('Dashboard.arxml')).toBe(committedWithoutComments('Dashboard.arxml'));

		const used = await run(['element', 'remove', 'Interfaces.arxml', '/Interfaces/VehicleSpeed_If'], io);

		expect(used.exitCode).toBe(1);
		expect(used.output).toMatch(/^error: Interfaces\.arxml was not changed, this edit would break the model:\n/);
		expect(files.get('Interfaces.arxml')).toBe(committedWithoutComments('Interfaces.arxml'));
		expect((await run(['element', 'remove', 'Interfaces.arxml'], io)).output).toBe('Usage: vgt element remove <file.arxml> </Path/To/Element>');
	});


	it('says what config derive covers and lists the virtual-ECU profile values with their reason', async () =>
	{
		const files = new Map(NAMES.filter((name) => !name.endsWith('_Bsw.arxml')).map((name) => [name, committedWithoutComments(name)]));
		const lines = (await run(['config', 'derive', 'Sensor.arxml', '--ecu', '/Ecus/SensorEcu'], memoryFolder(files))).output.split('\n');

		expect(lines.slice(0, 2)).toEqual([
			'Derived the BSW configuration of /Ecus/SensorEcu into Sensor.arxml: EcuC, Com, PduR, CanIf, Can, Det, Os, Rte, EcuM (78 containers)',
			'Virtual-ECU profile values, the extract doesn\'t say these (change them with "vgt config set"):',
		]);
		expect(lines).toContain('  /SensorEcu_Bsw/Can/CanConfigSet/VehicleCan_Channel/Baudrate_500k/CanControllerSeg2 = 2  (bit timing: 16 time quanta, sample point at 87.5 %)');
	});


	it('builds SensorEcu\'s configuration by hand with config add / set, exactly as the C4 fixture', async () =>
	{
		const models = NAMES.filter((name) => !name.endsWith('_Bsw.arxml'));
		const files = new Map(models.map((name) => [name, committedWithoutComments(name)]));
		const io = memoryFolder(files);

		for (const args of CONFIG_COMMANDS)
		{
			expect(await run(args, io), args.join(' ')).toMatchObject({ exitCode: 0 });
		}

		expect(files.get('SensorEcu_Bsw.arxml')).toBe(committedWithoutComments(CONFIG_FIXTURE));
	});
}, 120_000);
