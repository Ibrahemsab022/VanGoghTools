/***************************************************************************************************
 * @file:           ecu-extract.real.test.ts
 * @brief:          Tests for the ECU_EXTRACT ARXML writer, they need the real R22-11 schema
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           10-11-2026
 * Last Update:     07:09 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { generateEcuExtract } from '../../src/generate/ecu-extract.js';
import { checkBehaviors } from '../../src/model/behavior.js';
import { checkCompositions } from '../../src/model/composition.js';
import { extractEcu } from '../../src/model/extract.js';
import { loadModel } from '../../src/model/load.js';
import { checkMappings } from '../../src/model/mapping.js';
import { checkReferences } from '../../src/model/references.js';
import { checkSystem } from '../../src/model/system.js';
import type { EcuViewFrame } from '../../src/model/types.js';
import { findSchema, schemaCacheDir } from '../../src/schema/fetch.js';
import { loadSchemaIndex, type SchemaIndex } from '../../src/schema/order.js';
import { loadSubtypes } from '../../src/schema/subtypes.js';
import { validateAgainstSchema } from '../../src/schema/validate.js';


/******************* Setup *******************/

/*same rule as the other real-schema tests: skipped without a cached schema, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
const dir = schemaCacheDir(process.env, process.platform, homedir());
const xsdPath = findSchema(dir);

if ((xsdPath === undefined) && (process.env['VGT_REQUIRE_SCHEMA'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${dir}. The CI "schema fetch" step must run before the tests.`);
}

if (xsdPath === undefined)
{
	console.warn(`[ecu-extract.real.test] skipped: no verified R22-11 schema in ${dir}. Run "vgt schema fetch" to enable it.`);
}

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const NAMES = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml', 'Composition.arxml', 'Network.arxml'];
const EXAMPLE = NAMES.map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));
const ECUS = ['SensorEcu', 'DashboardEcu'];


/******************* Tests *******************/

describe.skipIf(xsdPath === undefined)('generateEcuExtract - real R22-11 schema, on the vehicle-speed example', () =>
{
	let schema: SchemaIndex;
	let subtypes: Map<string, Set<string>>;

	beforeAll(() =>
	{
		schema = loadSchemaIndex(xsdPath ?? '');
		subtypes = loadSubtypes(xsdPath ?? '');
	});

	function extract(inputs: readonly { name: string; text: string }[], ecu: string): string
	{
		const result = generateEcuExtract(inputs, `/Ecus/${ecu}`, schema, subtypes, '0.0.1');

		expect(result.issues).toEqual([]);
		return result.text;
	}

	/*an extract on its own: the real XSD, then every model check with the exact DEST table*/
	async function expectSelfContained(name: string, text: string): Promise<void>
	{
		const { model, issues } = loadModel([{ name, text }]);

		expect(await validateAgainstSchema([{ name, text }], { xsdPath: xsdPath ?? '', preload: [join(dirname(xsdPath ?? ''), 'xml.xsd')] })).toEqual([]);
		expect([...issues, ...checkReferences(model, subtypes), ...checkBehaviors(model), ...checkCompositions(model), ...checkSystem(model), ...checkMappings(model)]).toEqual([]);
	}

	/*the communication part of a view, without the SWC side (that one lives behind the outer ports in an extract)*/
	function frames(list: readonly EcuViewFrame[]): unknown
	{
		return list.map((frame) => ({ ...frame, pdus: frame.pdus.map((pdu) => ({ ...pdu, signals: pdu.signals.map((signal) => ({ ...signal, data: [] })) })) }));
	}


	it('writes the committed extracts of both ECUs, the same for any input order', () =>
	{
		for (const ecu of ECUS)
		{
			const text = extract(EXAMPLE, ecu);

			expect(text, ecu).toBe(readFileSync(new URL(`extract/${ecu}.arxml`, EXAMPLE_URL), 'utf8'));
			expect(extract([...EXAMPLE].reverse(), ecu), ecu).toBe(text);
		}
	});


	it('gives files that pass the schema and every check on their own [TPS_SYST_01139, constr_5328]', async () =>
	{
		for (const ecu of ECUS)
		{
			await expectSelfContained(`${ecu}.arxml`, extract(EXAMPLE, ecu));
		}
	});


	it('keeps the ECU\'s frames, PDUs and signals: its view of the extract matches its view of the system', () =>
	{
		for (const ecu of ECUS)
		{
			const fromSystem = extractEcu(loadModel(EXAMPLE).model, `/Ecus/${ecu}`);
			const fromExtract = extractEcu(loadModel([{ name: 'x.arxml', text: extract(EXAMPLE, ecu) }]).model, `/Ecus/${ecu}`);

			expect(fromExtract.systemPath).toBe(`/${ecu}_Extract/${ecu}_Extract`);
			expect(fromExtract.components.map((item) => item.typePath)).toEqual(fromSystem.components.map((item) => item.typePath));
			expect(frames(fromExtract.frames)).toEqual(frames(fromSystem.frames));
		}
	});


	it('turns a connector inside one ECU into an assembly connector of the flat view (14.2.2), the bus side stays as the topology says', async () =>
	{
		const local = EXAMPLE.map((file) => ((file.name === 'Network.arxml')
			? { name: file.name, text: file.text.replace('<ECU-INSTANCE-REF DEST="ECU-INSTANCE">/Ecus/DashboardEcu<', '<ECU-INSTANCE-REF DEST="ECU-INSTANCE">/Ecus/SensorEcu<') }
			: file));
		const sensor = extract(local, 'SensorEcu');
		const dashboard = extract(local, 'DashboardEcu');

		expect(sensor).toContain([
			'            <ASSEMBLY-SW-CONNECTOR>',
			'              <SHORT-NAME>Speed</SHORT-NAME>',
			'              <PROVIDER-IREF>',
			'                <CONTEXT-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">/SensorEcu_Extract/SensorEcu_FlatView/Sensor</CONTEXT-COMPONENT-REF>',
		].join('\n'));
		/*the frame is still sent by SensorEcu and the speed still mapped to its signal, so the outer port stays too*/
		expect(sensor).toContain('<SHORT-NAME>Sensor_SpeedOut_Delegation</SHORT-NAME>');
		/*[TPS_SYST_02384, TPS_SYST_02385] SensorEcu receives the dashboard's WarningFrame, but WarningOut is a P-port: no outer R-port for it*/
		expect(sensor).not.toContain('Dashboard_WarningOut');
		expect(dashboard).not.toContain('<COMPONENTS>');
		expect(dashboard).not.toContain('<MAPPINGS>');

		await expectSelfContained('SensorEcu.arxml', sensor);
		await expectSelfContained('DashboardEcu.arxml', dashboard);
	});


	it('keeps the derived elements in a package of their own (14.5.1), and refuses a broken model', () =>
	{
		const clash = [...EXAMPLE, { name: 'Clash.arxml', text: EXAMPLE[0]?.text.replace('<SHORT-NAME>DataTypes</SHORT-NAME>', '<SHORT-NAME>SensorEcu_Extract</SHORT-NAME>') ?? '' }];

		expect(() => generateEcuExtract(clash, '/Ecus/SensorEcu', schema, subtypes, '0.0.1')).toThrow('a package "/SensorEcu_Extract" already exists in this model');

		const broken = EXAMPLE.map((file) => ((file.name === 'Network.arxml') ? { name: file.name, text: file.text.replace(/\n\s*<DATA-MAPPINGS>[\s\S]*<\/DATA-MAPPINGS>/, '') } : file));
		const result = generateEcuExtract(broken, '/Ecus/SensorEcu', schema, subtypes, '0.0.1');

		expect(result.text).toBe('');
		expect(result.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('[TPS_SYST_01030, TPS_SystemTemplate §14.2.3]')]);
	});
}, 60_000);
