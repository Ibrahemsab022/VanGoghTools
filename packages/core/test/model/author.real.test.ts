/***************************************************************************************************
 * @file:           author.real.test.ts
 * @brief:          Tests for authoring (new SWCs, ports, runnables...), they need the real R22-11 schema
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     10:36 PM, Sunday, November 29, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { beforeAll, describe, expect, it } from 'vitest';

import { author, type AuthorAction, type AuthorContext } from '../../src/model/author.js';
import { findSchema, schemaCacheDir } from '../../src/schema/fetch.js';
import { loadSchemaIndex, type SchemaIndex } from '../../src/schema/order.js';
import { loadSubtypes } from '../../src/schema/subtypes.js';


/******************* Setup *******************/

/*same rule as validate.real.test: skipped without a cached schema, a failure in CI (VGT_REQUIRE_SCHEMA=1)*/
const dir = schemaCacheDir(process.env, process.platform, homedir());
const xsdPath = findSchema(dir);

if ((xsdPath === undefined) && (process.env['VGT_REQUIRE_SCHEMA'] === '1'))
{
	throw new Error(`VGT_REQUIRE_SCHEMA=1 but there's no verified R22-11 schema in ${dir}. The CI "schema fetch" step must run before the tests.`);
}

if (xsdPath === undefined)
{
	console.warn(`[author.real.test] skipped: no verified R22-11 schema in ${dir}. Run "vgt schema fetch" to enable it.`);
}

const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard'].map((name) =>
	({ name: `${name}.arxml`, text: readFileSync(new URL(`../../../../examples/vehicle-speed/${name}.arxml`, import.meta.url), 'utf8') }));

const ROOT = [
	'<?xml version="1.0" encoding="UTF-8"?>',
	'<AUTOSAR',
	'  xmlns="http://autosar.org/schema/r4.0"',
	'  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
	'  xsi:schemaLocation="http://autosar.org/schema/r4.0 AUTOSAR_00051.xsd">',
];


/******************* Tests *******************/

describe.skipIf(xsdPath === undefined)('author - real R22-11 schema, on the vehicle-speed example', () =>
{
	let schema: SchemaIndex;
	let subtypes: Map<string, Set<string>>;

	beforeAll(() =>
	{
		schema = loadSchemaIndex(xsdPath ?? '');
		subtypes = loadSubtypes(xsdPath ?? '');
	});

	/*runs one action against the example folder (plus extra files, one with an example's name replaces it),
	  target = the file that gets the edit*/
	function run(target: string, action: AuthorAction, extra: { name: string; text: string }[] = []): ReturnType<typeof author>
	{
		const files = [...EXAMPLE.filter((file) => !extra.some((item) => item.name === file.name)), ...extra];
		const context: AuthorContext = { files, target, schema, subtypes };
		return author(context, action);
	}

	function original(name: string): string
	{
		return EXAMPLE.find((file) => file.name === name)?.text ?? '';
	}

	/*the original with lines put in right after the last anchor, by slicing: proves nothing else moved*/
	function insertedAfter(source: string, anchor: string, lines: string[]): string
	{
		const index = source.lastIndexOf(anchor) + anchor.length;

		expect(source.lastIndexOf(anchor)).toBeGreaterThanOrEqual(0);
		return source.slice(0, index) + ['', ...lines].join('\n') + source.slice(index);
	}


	it('creates a new file with nested packages for a data type', () =>
	{
		const result = run('Types.arxml', { kind: 'datatype', path: '/Base/Types/uint8' });

		expect(result.issues).toEqual([]);
		expect(result.added).toEqual({ tag: 'IMPLEMENTATION-DATA-TYPE', path: '/Base/Types/uint8' });
		expect(result.text).toBe([
			...ROOT,
			'  <AR-PACKAGES>',
			'    <AR-PACKAGE>',
			'      <SHORT-NAME>Base</SHORT-NAME>',
			'      <AR-PACKAGES>',
			'        <AR-PACKAGE>',
			'          <SHORT-NAME>Types</SHORT-NAME>',
			'          <ELEMENTS>',
			'            <IMPLEMENTATION-DATA-TYPE>',
			'              <SHORT-NAME>uint8</SHORT-NAME>',
			'              <CATEGORY>VALUE</CATEGORY>',
			'            </IMPLEMENTATION-DATA-TYPE>',
			'          </ELEMENTS>',
			'        </AR-PACKAGE>',
			'      </AR-PACKAGES>',
			'    </AR-PACKAGE>',
			'  </AR-PACKAGES>',
			'</AUTOSAR>',
			'',
		].join('\n'));
	});


	it('adds a data type that redefines another one, category TYPE_REFERENCE [TPS_SWCT_01442]', () =>
	{
		const result = run('DataTypes.arxml', { kind: 'datatype', path: '/DataTypes/Speed_T', typeOf: '/DataTypes/uint16' });

		expect(result.issues).toEqual([]);
		expect(result.text).toBe(insertedAfter(original('DataTypes.arxml'), '</IMPLEMENTATION-DATA-TYPE>', [
			'        <IMPLEMENTATION-DATA-TYPE>',
			'          <SHORT-NAME>Speed_T</SHORT-NAME>',
			'          <CATEGORY>TYPE_REFERENCE</CATEGORY>',
			'          <SW-DATA-DEF-PROPS>',
			'            <SW-DATA-DEF-PROPS-VARIANTS>',
			'              <SW-DATA-DEF-PROPS-CONDITIONAL>',
			'                <IMPLEMENTATION-DATA-TYPE-REF DEST="IMPLEMENTATION-DATA-TYPE">/DataTypes/uint16</IMPLEMENTATION-DATA-TYPE-REF>',
			'              </SW-DATA-DEF-PROPS-CONDITIONAL>',
			'            </SW-DATA-DEF-PROPS-VARIANTS>',
			'          </SW-DATA-DEF-PROPS>',
			'        </IMPLEMENTATION-DATA-TYPE>',
		]));

		expect(() => run('DataTypes.arxml', { kind: 'datatype', path: '/DataTypes/X_T', typeOf: '/Interfaces/VehicleSpeed_If' }))
			.toThrow('but the referred type of a TYPE_REFERENCE data type must be an IMPLEMENTATION-DATA-TYPE');
	});


	it('adds a sender/receiver interface next to the existing one [TPS_SWCT_01114]', () =>
	{
		const result = run('Interfaces.arxml', { kind: 'interface', path: '/Interfaces/Accel_If', data: [{ name: 'Accel', typePath: '/DataTypes/uint16' }] });

		expect(result.issues).toEqual([]);
		expect(result.text).toBe(insertedAfter(original('Interfaces.arxml'), '</SENDER-RECEIVER-INTERFACE>', [
			'        <SENDER-RECEIVER-INTERFACE>',
			'          <SHORT-NAME>Accel_If</SHORT-NAME>',
			'          <DATA-ELEMENTS>',
			'            <VARIABLE-DATA-PROTOTYPE>',
			'              <SHORT-NAME>Accel</SHORT-NAME>',
			'              <TYPE-TREF DEST="IMPLEMENTATION-DATA-TYPE">/DataTypes/uint16</TYPE-TREF>',
			'            </VARIABLE-DATA-PROTOTYPE>',
			'          </DATA-ELEMENTS>',
			'        </SENDER-RECEIVER-INTERFACE>',
		]));
	});


	it('creates a SWC, then a runnable creates its behavior <Swc>_Behavior', () =>
	{
		const swc = run('Gauge.arxml', { kind: 'swc', path: '/Swcs/Gauge' });

		expect(swc.issues).toEqual([]);
		expect(swc.text).toBe([
			...ROOT,
			'  <AR-PACKAGES>',
			'    <AR-PACKAGE>',
			'      <SHORT-NAME>Swcs</SHORT-NAME>',
			'      <ELEMENTS>',
			'        <APPLICATION-SW-COMPONENT-TYPE>',
			'          <SHORT-NAME>Gauge</SHORT-NAME>',
			'        </APPLICATION-SW-COMPONENT-TYPE>',
			'      </ELEMENTS>',
			'    </AR-PACKAGE>',
			'  </AR-PACKAGES>',
			'</AUTOSAR>',
			'',
		].join('\n'));

		const runnable = run('Gauge.arxml', { kind: 'runnable', swcPath: '/Swcs/Gauge', name: 'Gauge_Init', accesses: [] }, [{ name: 'Gauge.arxml', text: swc.text }]);

		expect(runnable.issues).toEqual([]);
		expect(runnable.added).toEqual({ tag: 'RUNNABLE-ENTITY', path: '/Swcs/Gauge/Gauge_Behavior/Gauge_Init' });
		expect(runnable.text).toBe(insertedAfter(swc.text, '<SHORT-NAME>Gauge</SHORT-NAME>', [
			'          <INTERNAL-BEHAVIORS>',
			'            <SWC-INTERNAL-BEHAVIOR>',
			'              <SHORT-NAME>Gauge_Behavior</SHORT-NAME>',
			'              <RUNNABLES>',
			'                <RUNNABLE-ENTITY>',
			'                  <SHORT-NAME>Gauge_Init</SHORT-NAME>',
			'                  <MINIMUM-START-INTERVAL>0</MINIMUM-START-INTERVAL>',
			'                  <CAN-BE-INVOKED-CONCURRENTLY>false</CAN-BE-INVOKED-CONCURRENTLY>',
			'                  <SYMBOL>Gauge_Init</SYMBOL>',
			'                </RUNNABLE-ENTITY>',
			'              </RUNNABLES>',
			'            </SWC-INTERNAL-BEHAVIOR>',
			'          </INTERNAL-BEHAVIORS>',
		]));
	});


	it('adds an R-port typed by an interface from another file [TPS_SWCT_01070]', () =>
	{
		const result = run('SpeedSensor.arxml', { kind: 'port', swcPath: '/Swcs/SpeedSensor', name: 'SpeedBack', direction: 'required', interfacePath: '/Interfaces/VehicleSpeed_If' });

		expect(result.issues).toEqual([]);
		expect(result.added).toEqual({ tag: 'R-PORT-PROTOTYPE', path: '/Swcs/SpeedSensor/SpeedBack' });
		expect(result.text).toBe(insertedAfter(original('SpeedSensor.arxml'), '</P-PORT-PROTOTYPE>', [
			'            <R-PORT-PROTOTYPE>',
			'              <SHORT-NAME>SpeedBack</SHORT-NAME>',
			'              <REQUIRED-INTERFACE-TREF DEST="SENDER-RECEIVER-INTERFACE">/Interfaces/VehicleSpeed_If</REQUIRED-INTERFACE-TREF>',
			'            </R-PORT-PROTOTYPE>',
		]));
	});


	it('adds a runnable with a read access and its own symbol [TPS_SWCT_01323, constr_1936]', () =>
	{
		const result = run('Dashboard.arxml', {
			kind: 'runnable', swcPath: '/Swcs/Dashboard', name: 'Dashboard_Check', symbol: 'Dash_Check', accesses: [{ role: 'reads', port: 'SpeedIn', data: 'Speed' }],
		});

		expect(result.issues).toEqual([]);
		expect(result.text).toBe(insertedAfter(original('Dashboard.arxml'), '</RUNNABLE-ENTITY>', [
			'                <RUNNABLE-ENTITY>',
			'                  <SHORT-NAME>Dashboard_Check</SHORT-NAME>',
			'                  <MINIMUM-START-INTERVAL>0</MINIMUM-START-INTERVAL>',
			'                  <CAN-BE-INVOKED-CONCURRENTLY>false</CAN-BE-INVOKED-CONCURRENTLY>',
			'                  <DATA-READ-ACCESSS>',
			'                    <VARIABLE-ACCESS>',
			'                      <SHORT-NAME>Read_Speed</SHORT-NAME>',
			'                      <ACCESSED-VARIABLE>',
			'                        <AUTOSAR-VARIABLE-IREF>',
			'                          <PORT-PROTOTYPE-REF DEST="R-PORT-PROTOTYPE">/Swcs/Dashboard/SpeedIn</PORT-PROTOTYPE-REF>',
			'                          <TARGET-DATA-PROTOTYPE-REF DEST="VARIABLE-DATA-PROTOTYPE">/Interfaces/VehicleSpeed_If/Speed</TARGET-DATA-PROTOTYPE-REF>',
			'                        </AUTOSAR-VARIABLE-IREF>',
			'                      </ACCESSED-VARIABLE>',
			'                    </VARIABLE-ACCESS>',
			'                  </DATA-READ-ACCESSS>',
			'                  <SYMBOL>Dash_Check</SYMBOL>',
			'                </RUNNABLE-ENTITY>',
		]));
	});


	it('adds timing and data-received events [TPS_SWCT_01519]', () =>
	{
		const timing = run('Dashboard.arxml', { kind: 'event', swcPath: '/Swcs/Dashboard', name: 'Ev_100ms', trigger: { kind: 'timing', period: '0.1' }, starts: 'Dashboard_OnSpeed' });

		expect(timing.issues).toEqual([]);
		expect(timing.text).toBe(insertedAfter(original('Dashboard.arxml'), '</DATA-RECEIVED-EVENT>', [
			'                <TIMING-EVENT>',
			'                  <SHORT-NAME>Ev_100ms</SHORT-NAME>',
			'                  <START-ON-EVENT-REF DEST="RUNNABLE-ENTITY">/Swcs/Dashboard/Dashboard_Behavior/Dashboard_OnSpeed</START-ON-EVENT-REF>',
			'                  <PERIOD>0.1</PERIOD>',
			'                </TIMING-EVENT>',
		]));

		const received = run('Dashboard.arxml', {
			kind: 'event', swcPath: '/Swcs/Dashboard', name: 'Ev_Again', trigger: { kind: 'dataReceived', port: 'SpeedIn', data: 'Speed' }, starts: 'Dashboard_Init',
		});

		expect(received.issues).toEqual([]);
		expect(received.text).toBe(insertedAfter(original('Dashboard.arxml'), '</DATA-RECEIVED-EVENT>', [
			'                <DATA-RECEIVED-EVENT>',
			'                  <SHORT-NAME>Ev_Again</SHORT-NAME>',
			'                  <START-ON-EVENT-REF DEST="RUNNABLE-ENTITY">/Swcs/Dashboard/Dashboard_Behavior/Dashboard_Init</START-ON-EVENT-REF>',
			'                  <DATA-IREF>',
			'                    <CONTEXT-R-PORT-REF DEST="R-PORT-PROTOTYPE">/Swcs/Dashboard/SpeedIn</CONTEXT-R-PORT-REF>',
			'                    <TARGET-DATA-ELEMENT-REF DEST="VARIABLE-DATA-PROTOTYPE">/Interfaces/VehicleSpeed_If/Speed</TARGET-DATA-ELEMENT-REF>',
			'                  </DATA-IREF>',
			'                </DATA-RECEIVED-EVENT>',
		]));
	});


	it('explains a reference that doesn\'t exist, or points at the wrong kind of element [TPS_GST_00173]', () =>
	{
		const port = (interfacePath: string): AuthorAction => ({ kind: 'port', swcPath: '/Swcs/SpeedSensor', name: 'X', direction: 'provided', interfacePath });

		expect(() => run('SpeedSensor.arxml', port('/Interfaces/Nope'))).toThrow('"/Interfaces/Nope" doesn\'t exist in any .arxml file of this folder');
		expect(() => run('SpeedSensor.arxml', port('/DataTypes/uint16')))
			.toThrow('"/DataTypes/uint16" is an <IMPLEMENTATION-DATA-TYPE>, but a port\'s interface must be a PORT-INTERFACE (or one of its subclasses) [TPS_SWCT_01070, TPS_GST_00173].');
		expect(() => run('Interfaces.arxml', { kind: 'interface', path: '/Interfaces/B_If', data: [{ name: 'B', typePath: '/Interfaces/VehicleSpeed_If' }] }))
			.toThrow('but a data element\'s type must be an AUTOSAR-DATA-TYPE');
	});


	it('explains an unknown port, data element or runnable, listing what exists', () =>
	{
		const runnable = (port: string, data: string): AuthorAction => ({ kind: 'runnable', swcPath: '/Swcs/Dashboard', name: 'R', accesses: [{ role: 'reads', port, data }] });

		expect(() => run('Dashboard.arxml', runnable('Nope', 'Speed'))).toThrow('"/Swcs/Dashboard" has no port "Nope"; its ports: SpeedIn, WarningOut.');
		expect(() => run('Dashboard.arxml', runnable('SpeedIn', 'Nope'))).toThrow('"/Interfaces/VehicleSpeed_If" (the interface of port "SpeedIn") has no data element "Nope"; it has: Speed.');
		expect(() => run('Dashboard.arxml', { kind: 'event', swcPath: '/Swcs/Dashboard', name: 'E', trigger: { kind: 'init' }, starts: 'Nope' }))
			.toThrow('"/Swcs/Dashboard/Dashboard_Behavior" has no runnable "Nope"; its runnables: Dashboard_Init, Dashboard_OnSpeed.');
	});


	it('rejects names that aren\'t AUTOSAR identifiers, and an owner from another file', () =>
	{
		expect(() => run('Gauge.arxml', { kind: 'swc', path: '/Swcs/Speed Gauge' }))
			.toThrow('"Speed Gauge" isn\'t a valid short name: it must start with a letter and contain only letters, digits and underscores');
		expect(() => run('Dashboard.arxml', { kind: 'runnable', swcPath: '/Swcs/Dashboard', name: 'R', symbol: '1st', accesses: [] }))
			.toThrow('"1st" isn\'t a valid C symbol');
		expect(() => run('Dashboard.arxml', { kind: 'port', swcPath: '/Swcs/SpeedSensor', name: 'X', direction: 'provided', interfacePath: '/Interfaces/VehicleSpeed_If' }))
			.toThrow('"/Swcs/SpeedSensor" is in SpeedSensor.arxml, not in Dashboard.arxml');
	});


	it('reports what the edit would break instead of hiding it: a duplicate name, a wrong port direction', () =>
	{
		const duplicate = run('Dashboard.arxml', { kind: 'port', swcPath: '/Swcs/Dashboard', name: 'SpeedIn', direction: 'required', interfacePath: '/Interfaces/VehicleSpeed_If' });

		expect(duplicate.issues).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringContaining('[constr_2508]') })]);

		const wrongWay = run('Dashboard.arxml', { kind: 'runnable', swcPath: '/Swcs/Dashboard', name: 'R', accesses: [{ role: 'sends', port: 'SpeedIn', data: 'Speed' }] });

		expect(wrongWay.issues).toEqual([expect.objectContaining({ message: expect.stringContaining('"SpeedIn" is a R port') })]);
	});


	it('builds a composition, its components and an assembly connector [TPS_SWCT_01035, TPS_SWCT_01082]', () =>
	{
		const composition = run('Composition.arxml', { kind: 'composition', path: '/Compositions/VehicleSpeed' });

		expect(composition.issues).toEqual([]);
		expect(composition.text).toBe([
			...ROOT,
			'  <AR-PACKAGES>',
			'    <AR-PACKAGE>',
			'      <SHORT-NAME>Compositions</SHORT-NAME>',
			'      <ELEMENTS>',
			'        <COMPOSITION-SW-COMPONENT-TYPE>',
			'          <SHORT-NAME>VehicleSpeed</SHORT-NAME>',
			'        </COMPOSITION-SW-COMPONENT-TYPE>',
			'      </ELEMENTS>',
			'    </AR-PACKAGE>',
			'  </AR-PACKAGES>',
			'</AUTOSAR>',
			'',
		].join('\n'));

		const sensor = run('Composition.arxml', { kind: 'component', compositionPath: '/Compositions/VehicleSpeed', name: 'Sensor', typePath: '/Swcs/SpeedSensor' },
			[{ name: 'Composition.arxml', text: composition.text }]);

		expect(sensor.issues).toEqual([]);
		expect(sensor.added).toEqual({ tag: 'SW-COMPONENT-PROTOTYPE', path: '/Compositions/VehicleSpeed/Sensor' });
		expect(sensor.text).toBe(insertedAfter(composition.text, '<SHORT-NAME>VehicleSpeed</SHORT-NAME>', [
			'          <COMPONENTS>',
			'            <SW-COMPONENT-PROTOTYPE>',
			'              <SHORT-NAME>Sensor</SHORT-NAME>',
			'              <TYPE-TREF DEST="APPLICATION-SW-COMPONENT-TYPE">/Swcs/SpeedSensor</TYPE-TREF>',
			'            </SW-COMPONENT-PROTOTYPE>',
			'          </COMPONENTS>',
		]));

		const both = run('Composition.arxml', { kind: 'component', compositionPath: '/Compositions/VehicleSpeed', name: 'Dashboard', typePath: '/Swcs/Dashboard' },
			[{ name: 'Composition.arxml', text: sensor.text }]).text;
		const connector = run('Composition.arxml', {
			kind: 'connector', compositionPath: '/Compositions/VehicleSpeed', name: 'Speed',
			provider: { component: 'Sensor', port: 'SpeedOut' }, requester: { component: 'Dashboard', port: 'SpeedIn' },
		}, [{ name: 'Composition.arxml', text: both }]);

		expect(connector.issues).toEqual([]);
		expect(connector.added).toEqual({ tag: 'ASSEMBLY-SW-CONNECTOR', path: '/Compositions/VehicleSpeed/Speed' });
		expect(connector.text).toBe(insertedAfter(both, '</COMPONENTS>', [
			'          <CONNECTORS>',
			'            <ASSEMBLY-SW-CONNECTOR>',
			'              <SHORT-NAME>Speed</SHORT-NAME>',
			'              <PROVIDER-IREF>',
			'                <CONTEXT-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">/Compositions/VehicleSpeed/Sensor</CONTEXT-COMPONENT-REF>',
			'                <TARGET-P-PORT-REF DEST="P-PORT-PROTOTYPE">/Swcs/SpeedSensor/SpeedOut</TARGET-P-PORT-REF>',
			'              </PROVIDER-IREF>',
			'              <REQUESTER-IREF>',
			'                <CONTEXT-COMPONENT-REF DEST="SW-COMPONENT-PROTOTYPE">/Compositions/VehicleSpeed/Dashboard</CONTEXT-COMPONENT-REF>',
			'                <TARGET-R-PORT-REF DEST="R-PORT-PROTOTYPE">/Swcs/Dashboard/SpeedIn</TARGET-R-PORT-REF>',
			'              </REQUESTER-IREF>',
			'            </ASSEMBLY-SW-CONNECTOR>',
			'          </CONNECTORS>',
		]));

		/*connecting the same ports again breaks [constr_1086], the after-check catches it*/
		const again = run('Composition.arxml', {
			kind: 'connector', compositionPath: '/Compositions/VehicleSpeed', name: 'SpeedAgain',
			provider: { component: 'Sensor', port: 'SpeedOut' }, requester: { component: 'Dashboard', port: 'SpeedIn' },
		}, [{ name: 'Composition.arxml', text: connector.text }]);

		expect(again.issues).toEqual([expect.objectContaining({ message: expect.stringContaining('[constr_1086]') })]);
	});


	it('explains wrong components, ports and port directions, and a composition inside itself', () =>
	{
		const base = [
			{ kind: 'composition', path: '/Compositions/VehicleSpeed' },
			{ kind: 'component', compositionPath: '/Compositions/VehicleSpeed', name: 'Sensor', typePath: '/Swcs/SpeedSensor' },
			{ kind: 'component', compositionPath: '/Compositions/VehicleSpeed', name: 'Dashboard', typePath: '/Swcs/Dashboard' },
		] as const satisfies readonly AuthorAction[];
		let text = '';

		for (const action of base)
		{
			text = run('Composition.arxml', action, (text === '') ? [] : [{ name: 'Composition.arxml', text }]).text;
		}

		const file = [{ name: 'Composition.arxml', text }];
		const connect = (provider: string, requester: string): AuthorAction =>
		{
			const [pc = '', pp = ''] = provider.split('/');
			const [rc = '', rp = ''] = requester.split('/');
			return { kind: 'connector', compositionPath: '/Compositions/VehicleSpeed', name: 'C', provider: { component: pc, port: pp }, requester: { component: rc, port: rp } };
		};

		expect(() => run('Composition.arxml', connect('Nope/SpeedOut', 'Dashboard/SpeedIn'), file))
			.toThrow('"/Compositions/VehicleSpeed" has no component "Nope"; its components: Sensor, Dashboard.');
		expect(() => run('Composition.arxml', connect('Sensor/Nope', 'Dashboard/SpeedIn'), file))
			.toThrow('"/Swcs/SpeedSensor" (the type of component "Sensor") has no port "Nope"; its ports: SpeedOut.');
		expect(() => run('Composition.arxml', connect('Sensor/SpeedOut', 'Sensor/SpeedOut'), file))
			.toThrow('"/Swcs/SpeedSensor/SpeedOut" is a <P-PORT-PROTOTYPE>, but the requester side of an assembly connector must be an ABSTRACT-REQUIRED-PORT-PROTOTYPE (or one of its subclasses) [constr_1202, TPS_GST_00173].');
		expect(() => run('Composition.arxml', { kind: 'component', compositionPath: '/Swcs/SpeedSensor', name: 'X', typePath: '/Swcs/Dashboard' }))
			.toThrow('"/Swcs/SpeedSensor" is an APPLICATION-SW-COMPONENT-TYPE, not a composition. Components can only be added to a composition, create one with "vgt composition new" [TPS_SWCT_01035].');
		expect(() => run('Composition.arxml', { kind: 'component', compositionPath: '/Compositions/VehicleSpeed', name: 'X', typePath: '/Interfaces/VehicleSpeed_If' }, file))
			.toThrow('but a component\'s type must be a SW-COMPONENT-TYPE');

		const self = run('Composition.arxml', { kind: 'component', compositionPath: '/Compositions/VehicleSpeed', name: 'Me', typePath: '/Compositions/VehicleSpeed' }, file);

		expect(self.issues).toEqual([expect.objectContaining({ message: expect.stringContaining('[constr_1035]') })]);
	});


	it('builds the CAN network step by step, the frame wiring triggerings and ports on both ECUs [TPS_SYST_01142, TPS_SYST_02106]', () =>
	{
		const composition = { name: 'Composition.arxml', text: readFileSync(new URL('../../../../examples/vehicle-speed/Composition.arxml', import.meta.url), 'utf8') };
		const steps: AuthorAction[] = [
			{ kind: 'system', path: '/System/Car', rootPath: '/Compositions/VehicleSpeed' },
			{ kind: 'ecu', path: '/Ecus/A' },
			{ kind: 'ecu', path: '/Ecus/B' },
			{ kind: 'can', path: '/Net/Bus', baudrate: 500000, ecuPaths: ['/Ecus/A', '/Ecus/B'] },
			{ kind: 'signal', path: '/Net/Speed', length: 16 },
			{ kind: 'pdu', path: '/Net/Pdu', length: 2, signals: [{ path: '/Net/Speed', startBit: 0 }] },
			{ kind: 'frame', path: '/Net/Frame', canPath: '/Net/Bus', id: 0x100, pduPath: '/Net/Pdu', senderPath: '/Ecus/A', receiverPaths: ['/Ecus/B'] },
		];
		let text = '';
		let last: ReturnType<typeof author> | undefined;

		for (const step of steps)
		{
			last = run('Net.arxml', step, [composition, ...((text === '') ? [] : [{ name: 'Net.arxml', text }])]);
			expect(last.issues, step.kind).toEqual([]);
			text = last.text;
		}

		expect(last?.written.map((item) => `${item.tag} ${item.path}`)).toEqual(expect.arrayContaining([
			'FRAME-PORT /Ecus/A/Bus/Frame_Out',
			'I-SIGNAL-PORT /Ecus/B/Bus/Speed_In',
			'CAN-FRAME-TRIGGERING /Net/Bus/Bus_Channel/Frame',
			'PDU-TRIGGERING /Net/Bus/Bus_Channel/Pdu',
		]));
		expect(text.match(/<FIBEX-ELEMENT-REF /g)).toHaveLength(6);

		/*the wrong ways: a PDU too big for classic CAN, a sender that isn't on the bus, a root that isn't a composition*/
		const files = [composition, { name: 'Net.arxml', text }];
		const big = run('Net.arxml', { kind: 'pdu', path: '/Net/Big', length: 9, signals: [] }, files);
		const bigFrame = run('Net.arxml', { kind: 'frame', path: '/Net/BigFrame', canPath: '/Net/Bus', id: 0x101, pduPath: '/Net/Big', senderPath: '/Ecus/A', receiverPaths: ['/Ecus/B'] },
			[composition, { name: 'Net.arxml', text: big.text }]);

		expect(bigFrame.issues.map((issue) => issue.message)).toEqual(expect.arrayContaining([expect.stringContaining('[constr_5235]'), expect.stringContaining('[constr_3037, constr_3516]')]));
		expect(() => run('Net.arxml', { kind: 'frame', path: '/Net/F2', canPath: '/Net/Bus', id: 1, pduPath: '/Net/Pdu', senderPath: '/Ecus/A', receiverPaths: ['/Ecus/C'] }, files))
			.toThrow('ECU "/Ecus/C" isn\'t connected to "/Net/Bus"');
		expect(() => run('Net.arxml', { kind: 'system', path: '/System/Other', rootPath: '/Swcs/SpeedSensor' }, files))
			.toThrow('but the root of a system must be a COMPOSITION-SW-COMPONENT-TYPE');
	});


	it('maps the data to its system signal, then the SWCs to their ECUs [TPS_SYST_01030, TPS_SYST_01001]', () =>
	{
		const read = (name: string): { name: string; text: string } => ({ name, text: readFileSync(new URL(`../../../../examples/vehicle-speed/${name}`, import.meta.url), 'utf8') });
		const composition = read('Composition.arxml');
		const example = read('Network.arxml').text;

		/*the example's network without its mappings, the four steps below have to give it back byte for byte*/
		const unmapped = example.replace(/\n\s*<MAPPINGS>[\s\S]*<\/MAPPINGS>/, '');
		const steps: AuthorAction[] = [
			{ kind: 'mapData', systemPath: '/System/VehicleSpeedSystem', component: 'Sensor', port: 'SpeedOut', data: 'Speed', signalPath: '/Signals/VehicleSpeed_System' },
			{ kind: 'mapData', systemPath: '/System/VehicleSpeedSystem', component: 'Dashboard', port: 'WarningOut', data: 'OverSpeed', signalPath: '/Signals/OverSpeed_System' },
			{ kind: 'mapSwc', systemPath: '/System/VehicleSpeedSystem', component: 'Sensor', ecuPath: '/Ecus/SensorEcu' },
			{ kind: 'mapSwc', systemPath: '/System/VehicleSpeedSystem', component: 'Dashboard', ecuPath: '/Ecus/DashboardEcu' },
		];
		let text = unmapped;
		const results: ReturnType<typeof author>[] = [];

		for (const step of steps)
		{
			const result = run('Network.arxml', step, [composition, { name: 'Network.arxml', text }]);

			expect(result.issues, step.kind).toEqual([]);
			results.push(result);
			text = result.text;
		}

		expect(unmapped).not.toBe(example);
		expect(text).toBe(example);
		expect(results.map((result) => result.added)).toEqual([
			{ tag: 'SENDER-RECEIVER-TO-SIGNAL-MAPPING', path: '/System/VehicleSpeedSystem/VehicleSpeedSystem_Mapping' },
			{ tag: 'SENDER-RECEIVER-TO-SIGNAL-MAPPING', path: '/System/VehicleSpeedSystem/VehicleSpeedSystem_Mapping' },
			{ tag: 'SWC-TO-ECU-MAPPING', path: '/System/VehicleSpeedSystem/VehicleSpeedSystem_Mapping/Sensor_To_SensorEcu' },
			{ tag: 'SWC-TO-ECU-MAPPING', path: '/System/VehicleSpeedSystem/VehicleSpeedSystem_Mapping/Dashboard_To_DashboardEcu' },
		]);

		/*the SWCs first: the second one puts the speed between two ECUs with no signal, so the edit is refused*/
		const files = (network: string): { name: string; text: string }[] => [composition, { name: 'Network.arxml', text: network }];
		const sensorOnly = run('Network.arxml', steps[2] as AuthorAction, files(unmapped));
		const both = run('Network.arxml', steps[3] as AuthorAction, files(sensorOnly.text));

		expect(sensorOnly.issues).toEqual([]);
		expect(both.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('"Speed" travels over the network')]);
		expect(both.issues[0]?.message).toContain('[TPS_SYST_01030, TPS_SystemTemplate §14.2.3]');

		/*the wrong ways: a receiving port, the I-SIGNAL instead of its system signal, an unknown component, a second ECU*/
		const data = steps[0] as Extract<AuthorAction, { kind: 'mapData' }>;

		expect(() => run('Network.arxml', { ...data, component: 'Dashboard', port: 'SpeedIn' }, files(unmapped)))
			.toThrow('"/Swcs/Dashboard/SpeedIn" is a required port');
		expect(() => run('Network.arxml', { ...data, signalPath: '/Signals/VehicleSpeed' }, files(unmapped)))
			.toThrow('A data mapping points at the SYSTEM-SIGNAL it stands for, here "/Signals/VehicleSpeed_System" [TPS_SYST_01030]');
		expect(() => run('Network.arxml', { kind: 'mapSwc', systemPath: '/System/VehicleSpeedSystem', component: 'Nope', ecuPath: '/Ecus/SensorEcu' }, files(unmapped)))
			.toThrow('has no component "Nope"; its components: Sensor, Dashboard');
		expect(() => run('Network.arxml', { kind: 'mapSwc', systemPath: '/System/VehicleSpeedSystem', component: 'Sensor', ecuPath: '/Signals/VehicleSpeed_System' }, files(unmapped)))
			.toThrow('but the ECU of a SWC to ECU mapping must be an ECU-INSTANCE');

		const twice = run('Network.arxml', { kind: 'mapSwc', systemPath: '/System/VehicleSpeedSystem', component: 'Sensor', ecuPath: '/Ecus/DashboardEcu' }, files(example));

		expect(twice.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('[TPS_SYST_01001]')]);
	});


	it('removes what it added: the file is byte-identical again, and an emptied wrapper goes too [TPS_ASR_00016]', () =>
	{
		const added = run('SpeedSensor.arxml', { kind: 'port', swcPath: '/Swcs/SpeedSensor', name: 'SpeedBack', direction: 'required', interfacePath: '/Interfaces/VehicleSpeed_If' });
		const removed = run('SpeedSensor.arxml', { kind: 'remove', path: '/Swcs/SpeedSensor/SpeedBack' }, [{ name: 'SpeedSensor.arxml', text: added.text }]);

		expect(removed.issues).toEqual([]);
		expect(removed.verb).toBe('Removed');
		expect(removed.added).toEqual({ tag: 'R-PORT-PROTOTYPE', path: '/Swcs/SpeedSensor/SpeedBack' });
		expect(removed.text).toBe(original('SpeedSensor.arxml'));

		/*the only data element out: DATA-ELEMENTS would be empty, so it's the same as an interface made without data*/
		const withData = run('Interfaces.arxml', { kind: 'interface', path: '/Interfaces/B_If', data: [{ name: 'B', typePath: '/DataTypes/uint16' }] });
		const without = run('Interfaces.arxml', { kind: 'interface', path: '/Interfaces/B_If', data: [] });

		expect(run('Interfaces.arxml', { kind: 'remove', path: '/Interfaces/B_If/B' }, [{ name: 'Interfaces.arxml', text: withData.text }]).text).toBe(without.text);
	});


	it('refuses to remove what something still refers to, and explains an unknown path, another file and ECUC values', () =>
	{
		const used = run('Interfaces.arxml', { kind: 'remove', path: '/Interfaces/VehicleSpeed_If' });

		expect(used.issues.length).toBeGreaterThan(0);
		expect(used.issues).toContainEqual(expect.objectContaining({ severity: 'error', message: expect.stringContaining('/Interfaces/VehicleSpeed_If') }));

		expect(() => run('Interfaces.arxml', { kind: 'remove', path: '/Interfaces/Nope' }))
			.toThrow('"/Interfaces/Nope" doesn\'t exist in any .arxml file of this folder, so there\'s nothing to remove. Give the element\'s absolute short-name path, like /Package/Element [TPS_GST_00169].');
		expect(() => run('Dashboard.arxml', { kind: 'remove', path: '/Swcs/SpeedSensor' }))
			.toThrow('"/Swcs/SpeedSensor" is in SpeedSensor.arxml, not in Dashboard.arxml. Give the file it\'s in.');

		const bsw = { name: 'SensorEcu_Bsw.arxml', text: readFileSync(new URL('../../../../examples/vehicle-speed/SensorEcu_Bsw.arxml', import.meta.url), 'utf8') };

		expect(() => run('SensorEcu_Bsw.arxml', { kind: 'remove', path: '/SensorEcu_Bsw/EcuC' }, [bsw]))
			.toThrow('"/SensorEcu_Bsw/EcuC" is an ECUC-MODULE-CONFIGURATION-VALUES. Configuration values are removed with "vgt config remove".');
	});


	it('keeps the system description in one file [constr_3028]', () =>
	{
		const composition = { name: 'Composition.arxml', text: readFileSync(new URL('../../../../examples/vehicle-speed/Composition.arxml', import.meta.url), 'utf8') };
		const system = run('Sys.arxml', { kind: 'system', path: '/System/Car', rootPath: '/Compositions/VehicleSpeed' }, [composition]);
		const ecu = run('Ecu.arxml', { kind: 'ecu', path: '/Ecus/A' }, [composition]);

		expect(() => run('Ecu.arxml', { kind: 'ecu', path: '/Ecus/B' }, [composition, { name: 'Sys.arxml', text: system.text }]))
			.toThrow('the SYSTEM "/System/Car" is in another file');
		expect(() => run('Sys.arxml', { kind: 'can', path: '/Net/Bus', baudrate: 500000, ecuPaths: ['/Ecus/A'] }, [composition, { name: 'Sys.arxml', text: system.text }, { name: 'Ecu.arxml', text: ecu.text }]))
			.toThrow('"/Ecus/A" is in Ecu.arxml, not in Sys.arxml');
	});
}, 60_000);
