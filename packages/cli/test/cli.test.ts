/***************************************************************************************************
 * @file:           cli.test.ts
 * @brief:          Tests for the vgt command-line argument handling
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     12:52 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

import { run } from '../src/cli.js';
import type { CliIo } from '../src/cli.js';


/******************* Helpers *******************/

/*a fake environment: only the listed fixtures exist, and fetching the schema fails unless a fake is given*/
function filesFrom(names: readonly string[], fetchSchema?: CliIo['fetchSchema']): CliIo
{
	/*fixtures by name, or the running example with an "examples/" prefix*/
	const texts = new Map(names.map((name) =>
	{
		const url = name.startsWith('examples/') ? new URL(`../../../${name}`, import.meta.url) : new URL(`../../core/test/fixtures/${name}`, import.meta.url);
		return [name, readFileSync(url, 'utf8')];
	}));

	return {
		readFile: (path) =>
		{
			/*the fixtures are named with "/", join() gives "\\" on Windows*/
			const text = texts.get(path.replaceAll('\\', '/'));

			if (text === undefined)
			{
				throw new Error(`ENOENT: no such file or directory, open '${path}'`);
			}

			return text;
		},
		schemaDir: '/cache/schema/R22-11',
		fetchSchema: fetchSchema ?? (() => Promise.reject(new Error('no network in tests'))),

		/*no schema cached unless a test says otherwise*/
		findSchema: () => undefined,
		validateSchema: () => Promise.reject(new Error('schema validation not expected in this test')),

		/*an empty table means "no subtype info", references fall back to the plain warning*/
		loadSubtypes: () => new Map(),
		loadSchemaIndex: () => { throw new Error('schema index not expected in this test'); },
		writeFile: (path, text) => { written.push({ path, text }); },
		listArxml: () => [...texts.keys()].filter((name) => name.endsWith('.arxml')),
		runProgram: (command, args) =>
		{
			programs.push([command, ...args]);
			return programAnswers[command] ?? { status: null, output: '', missing: true };
		},
	};
}


/*every writeFile call of the fakes, reset per test*/
let written: { path: string; text: string }[] = [];

/*every runProgram call, and what each program answers (missing when it isn't listed), reset per test*/
let programs: string[][] = [];
let programAnswers: Record<string, { status: number | null; output: string; missing: boolean }> = {};

beforeEach(() =>
{
	written = [];
	programs = [];
	programAnswers = {};
});


const NO_FILES = filesFrom([]);


/******************* Tests *******************/

describe('vgt', () =>
{
	it('prints the version and the target AUTOSAR release', async () =>
	{
		expect(await run(['--version'], NO_FILES)).toEqual({ exitCode: 0, output: 'VanGoghTools 0.0.1 (AUTOSAR Classic R22-11)' });
	});


	it('rejects unknown arguments with usage and exit code 1', async () =>
	{
		const result = await run(['--bogus'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('Usage: vgt');
	});


	it('shows usage when called with no arguments', async () =>
	{
		expect((await run([], NO_FILES)).exitCode).toBe(1);
	});
});


describe('vgt check', () =>
{
	it('passes a clean model and says so', async () =>
	{
		const result = await run(['check', 'swc-sender-receiver.arxml'], filesFrom(['swc-sender-receiver.arxml']));

		expect(result).toEqual({ exitCode: 0, output: 'OK: 1 file checked, no problems found.' });
	});


	it('checks split files together, so cross-file references resolve', async () =>
	{
		const result = await run(['check', 'split-a.arxml', 'split-b.arxml'], filesFrom(['split-a.arxml', 'split-b.arxml']));

		expect(result.exitCode).toBe(0);
	});


	it('lists every problem as file:line:col and fails on errors', async () =>
	{
		const result = await run(['check', 'broken-refs.arxml'], filesFrom(['broken-refs.arxml']));
		const lines = result.output.split('\n');

		expect(result.exitCode).toBe(1);
		expect(lines.filter((line) => /^broken-refs\.arxml:\d+:\d+: (error|warning): /.test(line))).toHaveLength(5);
		expect(lines.at(-1)).toBe('3 errors, 2 warnings in 1 file.');
	});


	it('reports a file it can\'t read instead of crashing', async () =>
	{
		const result = await run(['check', 'missing.arxml'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('missing.arxml: error: can\'t read the file');
	});


	it('needs at least one file', async () =>
	{
		const result = await run(['check'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('Usage: vgt');
	});
});


describe('vgt schema fetch', () =>
{
	it('reports where the schema went and whose terms apply', async () =>
	{
		const io = filesFrom([], (options) => Promise.resolve({ dir: options.dir, xsdPath: `${options.dir}/AUTOSAR_00051.xsd`, alreadyCached: false }));
		const result = await run(['schema', 'fetch'], io);

		expect(result.exitCode).toBe(0);
		expect(result.output).toContain('/cache/schema/R22-11/AUTOSAR_00051.xsd');
		expect(result.output).toContain('_disclaimer.txt');
	});


	it('says when nothing had to be downloaded', async () =>
	{
		const io = filesFrom([], (options) => Promise.resolve({ dir: options.dir, xsdPath: `${options.dir}/AUTOSAR_00051.xsd`, alreadyCached: true }));

		expect((await run(['schema', 'fetch'], io)).output).toContain('already cached');
	});


	it('passes --from on to the fetcher', async () =>
	{
		let seen: string | undefined;
		const io = filesFrom([], (options) =>
		{
			seen = options.fromZip;
			return Promise.resolve({ dir: options.dir, xsdPath: 'x', alreadyCached: false });
		});

		const result = await run(['schema', 'fetch', '--from', 'manual.zip'], io);

		expect(seen).toBe('manual.zip');
		expect(result.output).toContain('imported from manual.zip');
	});


	it('turns a failed fetch into exit code 1 with the reason', async () =>
	{
		const result = await run(['schema', 'fetch'], filesFrom([]));

		expect(result).toEqual({ exitCode: 1, output: 'error: no network in tests' });
	});


	it('rejects unknown schema arguments with the usage text', async () =>
	{
		expect((await run(['schema', 'fetch', '--bogus'], filesFrom([]))).output).toContain('Usage: vgt');
		expect((await run(['schema', 'fetch', '--from'], filesFrom([]))).exitCode).toBe(1);
	});
});


describe('vgt check --schema', () =>
{
	it('asks for "vgt schema fetch" when the schema isn\'t cached', async () =>
	{
		const result = await run(['check', '--schema', 'swc-sender-receiver.arxml'], filesFrom(['swc-sender-receiver.arxml']));

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('vgt schema fetch');
	});


	it('merges schema issues with the other checks, sorted by line', async () =>
	{
		const io = filesFrom(['broken-refs.arxml']);
		io.findSchema = (dir) => `${dir}/AUTOSAR_00051.xsd`;
		io.validateSchema = (files) => Promise.resolve([{ severity: 'error', file: files[0]?.name ?? '', line: 30, column: 7, message: 'fake schema problem' }]);

		const result = await run(['check', '--schema', 'broken-refs.arxml'], io);
		const lines = result.output.split('\n');

		expect(result.exitCode).toBe(1);
		expect(lines.map((line) => /^broken-refs\.arxml:(\d+):/.exec(line)?.[1]).filter((n) => n !== undefined).map(Number)).toEqual([23, 27, 30, 31, 45, 47]);
		expect(lines.at(-1)).toBe('4 errors, 2 warnings in 1 file.');
	});


	it('passes the cached schema and its xml.xsd import to the validator', async () =>
	{
		let seen: { xsdPath: string; preload: readonly string[] } | undefined;
		const io = filesFrom(['swc-sender-receiver.arxml']);
		io.findSchema = (dir) => `${dir}/AUTOSAR_00051.xsd`;
		io.validateSchema = (_files, schema) =>
		{
			seen = schema;
			return Promise.resolve([]);
		};

		const result = await run(['check', '--schema', 'swc-sender-receiver.arxml'], io);

		expect(result).toEqual({ exitCode: 0, output: 'OK: 1 file checked, no problems found.' });
		expect(seen?.xsdPath).toBe('/cache/schema/R22-11/AUTOSAR_00051.xsd');
		expect(seen?.preload.map((path) => path.replace(/\\/g, '/'))).toEqual(['/cache/schema/R22-11/xml.xsd']);
	});


	it('doesn\'t report a file with XML errors twice (once by us, once by the schema)', async () =>
	{
		const io = filesFrom(['swc-sender-receiver.arxml']);
		const readFixture = io.readFile;
		io.readFile = (path) => (path === 'broken.arxml') ? '<AUTOSAR xmlns="http://autosar.org/schema/r4.0">' : readFixture(path);
		io.findSchema = (dir) => `${dir}/AUTOSAR_00051.xsd`;

		/*the fake schema complains about every file it gets*/
		io.validateSchema = (files) => Promise.resolve(files.map((file) => ({ severity: 'error' as const, file: file.name, line: 1, column: 1, message: 'fake schema problem' })));

		const result = await run(['check', '--schema', 'broken.arxml', 'swc-sender-receiver.arxml'], io);
		const lines = result.output.split('\n');

		expect(lines.filter((line) => line.startsWith('broken.arxml:'))).toEqual([expect.not.stringContaining('fake schema problem')]);
		expect(lines).toContain('swc-sender-receiver.arxml:1:1: error: fake schema problem');
	});
});


describe('vgt check --schema - exact DEST check', () =>
{
	it('loads the subtype table from the cached schema and turns a wrong DEST into an error', async () =>
	{
		let loadedFrom: string | undefined;
		const io = filesFrom(['broken-refs.arxml']);
		io.findSchema = (dir) => `${dir}/AUTOSAR_00051.xsd`;
		io.validateSchema = () => Promise.resolve([]);
		io.loadSubtypes = (xsdPath) =>
		{
			loadedFrom = xsdPath;
			return new Map([['CLIENT-SERVER-INTERFACE', new Set(['CLIENT-SERVER-INTERFACE'])]]);
		};

		const result = await run(['check', '--schema', 'broken-refs.arxml'], io);

		expect(loadedFrom).toBe('/cache/schema/R22-11/AUTOSAR_00051.xsd');
		expect(result.output).toContain('Did you mean DEST="SENDER-RECEIVER-INTERFACE"?');
		expect(result.output.split('\n').at(-1)).toBe('4 errors, 1 warning in 1 file.');
	});


	it('doesn\'t touch the schema without --schema', async () =>
	{
		const io = filesFrom(['broken-refs.arxml']);
		io.loadSubtypes = () => { throw new Error('must not be called'); };

		expect((await run(['check', 'broken-refs.arxml'], io)).output.split('\n').at(-1)).toBe('3 errors, 2 warnings in 1 file.');
	});
});


describe('vgt check - internal behavior', () =>
{
	const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard'].map((name) => `examples/vehicle-speed/${name}.arxml`);


	it('passes the vehicle-speed example', async () =>
	{
		expect(await run(['check', ...EXAMPLE], filesFrom(EXAMPLE))).toEqual({ exitCode: 0, output: 'OK: 4 files checked, no problems found.' });
	});


	it('reports a broken behavior rule at the right line', async () =>
	{
		const io = filesFrom(EXAMPLE);
		const readExample = io.readFile;
		const broken = readExample('examples/vehicle-speed/SpeedSensor.arxml').replace('<PERIOD>0.01</PERIOD>', '<PERIOD>0</PERIOD>');
		io.readFile = (path) => path.endsWith('SpeedSensor.arxml') ? broken : readExample(path);

		const result = await run(['check', ...EXAMPLE], io);
		const line = broken.split('\n').findIndex((text) => text.includes('<PERIOD>0</PERIOD>')) + 1;

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain(`examples/vehicle-speed/SpeedSensor.arxml:${line}:19: error: timing event "Ev_10ms" has period "0"`);
		expect(result.output.split('\n').at(-1)).toBe('1 error, 0 warnings in 4 files.');
	});
});


describe('vgt authoring commands (argument handling, no schema needed)', () =>
{
	const COMMANDS: [string[], string][] = [
		[['datatype', 'new', 'T.arxml'], 'vgt datatype new <file.arxml> </Package/Name> [--type-of </Path/To/Type>]'],
		[['datatype', 'new', 'T.arxml', '/T/A', '--type-of', '/T/B', '--type-of', '/T/C'], 'vgt datatype new'],
		[['interface', 'new', 'I.arxml', '/I/If'], 'vgt interface new <file.arxml> </Package/Name> --data <Name>:</Path/To/Type>'],
		[['interface', 'new', 'I.arxml', '/I/If', '--data', 'NoColon'], 'vgt interface new'],
		[['swc', 'new', 'S.arxml', '/S/A', 'extra'], 'vgt swc new <file.arxml> </Package/Name>'],
		[['port', 'add', 'S.arxml', '/S/A', 'P'], 'vgt port add <file.arxml> </Path/To/Swc> <Name> (--provides | --requires)'],
		[['port', 'add', 'S.arxml', '/S/A', 'P', '--provides', '/I/If', '--requires', '/I/If'], 'vgt port add'],
		[['runnable', 'add', 'S.arxml', '/S/A', 'R', '--sends', 'NoSlash'], 'vgt runnable add'],
		[['runnable', 'add', 'S.arxml', '/S/A', 'R', '--bogus', 'x'], 'vgt runnable add'],
		[['runnable', 'add', 'S.arxml', '/S/A', 'R', '--symbol'], 'vgt runnable add'],
		[['event', 'add', 'S.arxml', '/S/A', 'E', '--starts', 'R'], 'vgt event add'],
		[['event', 'add', 'S.arxml', '/S/A', 'E', '--init', '--timing', '0.01', '--starts', 'R'], 'vgt event add'],
		[['event', 'add', 'S.arxml', '/S/A', 'E', '--init'], 'vgt event add'],
		[['composition', 'new', 'C.arxml'], 'vgt composition new <file.arxml> </Package/Name>'],
		[['component', 'add', 'C.arxml', '/C/Top', 'S'], 'vgt component add <file.arxml> </Path/To/Composition> <Name> --type </Path/To/Swc>'],
		[['connector', 'add', 'C.arxml', '/C/Top', 'X', '--provider', 'S/Out'], 'vgt connector add'],
		[['connector', 'add', 'C.arxml', '/C/Top', 'X', '--provider', 'S', '--requester', 'D/In'], 'vgt connector add'],
		[['system', 'new', 'N.arxml', '/S/Car'], 'vgt system new <file.arxml> </Package/Name> --root </Path/To/Composition>'],
		[['ecu', 'new', 'N.arxml'], 'vgt ecu new <file.arxml> </Package/Name>'],
		[['can', 'new', 'N.arxml', '/N/Bus', '--baudrate', '0', '--ecus', '/E/A'], 'vgt can new'],
		[['can', 'new', 'N.arxml', '/N/Bus', '--baudrate', '500000', '--ecus', '/E/A,'], 'vgt can new'],
		[['signal', 'new', 'N.arxml', '/N/S', '--length', 'x'], 'vgt signal new <file.arxml> </Package/Name> --length <bits>'],
		[['pdu', 'new', 'N.arxml', '/N/P', '--length', '2', '--signal', '/N/S'], 'vgt pdu new'],
		[['frame', 'new', 'N.arxml', '/N/F', '--can', '/N/Bus', '--id', '0x100', '--pdu', '/N/P', '--sender', '/E/A'], 'vgt frame new'],
		[['config', 'add', 'B.arxml', '/B/Com'], 'vgt config add <file.arxml> </Path/To/New> --def <Definition>'],
		[['config', 'add', 'B.arxml', '/B/Com', '--def', 'Com', '--def', 'PduR'], 'vgt config add'],
		[['config', 'add', 'B.arxml', '/B/EcuM/L/Det', '--def', 'EcuMDriverInitItem', '--index', 'x'], 'vgt config add <file.arxml> </Path/To/New> --def <Definition> [--index <n>]'],
		[['config', 'add', 'B.arxml', '/B/EcuM/L/Det', '--def', 'EcuMDriverInitItem', '--index', '-1'], 'vgt config add'],
		[['config', 'add', 'B.arxml', '/B/EcuM/L/Det', '--def', 'EcuMDriverInitItem', '--index', '0', '--index', '1'], 'vgt config add'],
		[['config', 'set', 'B.arxml', '/B/Com/ComGeneral', 'NoEquals'], 'vgt config set <file.arxml> </Path/To/Container> <Parameter>=<value> [--append]'],
		[['config', 'set', 'B.arxml', '/B/Com/ComGeneral', '=1'], 'vgt config set'],
		[['config', 'remove', 'B.arxml', '/B/Com', '--value'], 'vgt config remove <file.arxml> </Path/To/Module-or-Container> [--value <Parameter>]'],
		[['config', 'derive', 'B.arxml'], 'vgt config derive <file.arxml> --ecu </Path/To/Ecu>'],
		[['config', 'derive', 'B.arxml', '/Ecus/A'], 'vgt config derive'],
	];


	it.each(COMMANDS)('shows the command\'s own usage for %j', async (args, usage) =>
	{
		const result = await run(args, NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain(`Usage: ${usage}`);
		expect(written).toEqual([]);
	});


	it('lists the authoring commands in the overall usage', async () =>
	{
		const { output } = await run(['--bogus'], NO_FILES);

		for (const command of ['datatype new', 'interface new', 'swc new', 'port add', 'runnable add', 'event add', 'composition new', 'component add', 'connector add', 'system new', 'ecu new', 'can new', 'signal new', 'pdu new', 'frame new', 'config add', 'config set', 'config remove', 'config derive'])
		{
			expect(output).toContain(`vgt ${command} <file.arxml>`);
		}
	});


	it('asks for "vgt schema fetch" before editing, and writes nothing', async () =>
	{
		const result = await run(['swc', 'new', 'S.arxml', '/Swcs/A'], NO_FILES);

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain('Run "vgt schema fetch" first');
		expect(written).toEqual([]);
	});
});


describe('vgt generate contract', () =>
{
	const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard', 'Composition'].map((name) => `examples/vehicle-speed/${name}.arxml`);


	it('writes the contract headers into --out and lists them', async () =>
	{
		const result = await run(['generate', 'contract', 'examples/vehicle-speed', '--out', 'gen'], filesFrom(EXAMPLE));

		expect(result.exitCode).toBe(0);
		expect(result.output).toMatch(/^Generated 11 contract-phase headers in gen: Dashboard_MemMap\.h, Platform_Types\.h, /);
		expect(written.map((file) => file.path)).toContain(join('gen', 'Rte_SpeedSensor.h'));
	});


	it('writes nothing while the model has errors, and lists them', async () =>
	{
		const result = await run(['generate', 'contract', '.', '--out', 'gen'], filesFrom(['broken-refs.arxml']));

		expect(result.exitCode).toBe(1);
		expect(result.output).toMatch(/^error: nothing was generated, fix these first:\nbroken-refs\.arxml:\d+:\d+: error: /);
		expect(written).toEqual([]);
	});


	it('explains an empty folder, and shows the usage for missing arguments', async () =>
	{
		expect((await run(['generate', 'contract', 'empty', '--out', 'gen'], NO_FILES)).output).toBe('error: empty has no .arxml files, there\'s no model to generate from.');
		expect((await run(['generate', 'contract', '.'], NO_FILES)).output).toContain('vgt generate contract <folder> --out <dir>');
	});
});


describe('vgt generate config', () =>
{
	const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard', 'Composition', 'Network', 'SensorEcu_Bsw', 'DashboardEcu_Bsw'].map((name) => `examples/vehicle-speed/${name}.arxml`);


	it('writes one <Module>_Cfg.h per module configuration of the package into --out and lists them', async () =>
	{
		const result = await run(['generate', 'config', 'examples/vehicle-speed', '--package', '/SensorEcu_Bsw', '--out', 'bsw'], filesFrom(EXAMPLE));

		expect(result).toEqual({ exitCode: 0, output: 'Generated 18 configuration files of /SensorEcu_Bsw in bsw: CanIf_Cfg.c, CanIf_Cfg.h, Can_Cfg.c, Can_Cfg.h, ComStack_Cfg.h, Com_Cfg.c, Com_Cfg.h, Det_Cfg.h, Det_Externals.h, EcuC_Cfg.h, EcuM_Callout_Stubs.c, EcuM_Cfg.h, Os_Cfg.c, Os_Cfg.h, PduR_Cfg.c, PduR_Cfg.h, Rte_Cfg.h, SchM_Com.h' });
		expect(written.map((file) => file.path)).toContain(join('bsw', 'Com_Cfg.h'));
	});


	it('writes nothing for an unknown package or a broken model, and says why', async () =>
	{
		const unknown = await run(['generate', 'config', '.', '--package', '/Nope', '--out', 'bsw'], filesFrom(EXAMPLE));
		const broken = await run(['generate', 'config', '.', '--package', '/Nope', '--out', 'bsw'], filesFrom(['broken-refs.arxml']));

		expect(unknown).toMatchObject({ exitCode: 1, output: expect.stringContaining('error: "/Nope" isn\'t a package of this folder.') });
		expect(broken.exitCode).toBe(1);
		expect(written).toEqual([]);
	});


	it('explains an empty folder, and shows the usage for missing arguments', async () =>
	{
		expect((await run(['generate', 'config', 'empty', '--package', '/P', '--out', 'bsw'], NO_FILES)).output).toBe('error: empty has no .arxml files, there\'s no model to generate from.');
		expect((await run(['generate', 'config', '.', '--out', 'bsw'], NO_FILES)).output).toContain('vgt generate config <folder> --package </Ecu_Bsw> --out <dir>');
	});
});


describe('vgt generate rte', () =>
{
	const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard', 'Composition', 'Network', 'SensorEcu_Bsw', 'DashboardEcu_Bsw'].map((name) => `examples/vehicle-speed/${name}.arxml`);


	it('writes the ECU\'s Rte.c, Rte_Cbk.h and Rte_Main.h into --out and lists them', async () =>
	{
		const result = await run(['generate', 'rte', 'examples/vehicle-speed', '--package', '/DashboardEcu_Bsw', '--out', 'rte'], filesFrom(EXAMPLE));

		expect(result).toEqual({ exitCode: 0, output: 'Generated 3 RTE files of /DashboardEcu_Bsw in rte: Rte.c, Rte_Cbk.h, Rte_Main.h' });
		expect(written.map((file) => file.path)).toEqual([join('rte', 'Rte.c'), join('rte', 'Rte_Cbk.h'), join('rte', 'Rte_Main.h')]);
	});


	it('writes nothing for an unknown package, says why, and shows the usage for missing arguments', async () =>
	{
		expect(await run(['generate', 'rte', '.', '--package', '/Nope', '--out', 'rte'], filesFrom(EXAMPLE))).toMatchObject({ exitCode: 1, output: expect.stringContaining('error: "/Nope" isn\'t a package of this folder.') });
		expect(written).toEqual([]);
		expect((await run(['generate', 'rte', '.'], NO_FILES)).output).toContain('vgt generate rte <folder> --package </Ecu_Bsw> --out <dir>');
	});
});


describe('vgt generate build / vgt build', () =>
{
	const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard', 'Composition', 'Network', 'SensorEcu_Bsw', 'DashboardEcu_Bsw'].map((name) => `examples/vehicle-speed/${name}.arxml`);
	const WITH_SRC = [...EXAMPLE, 'examples/vehicle-speed/src/SpeedSensor.c', 'examples/vehicle-speed/src/Dashboard.c'];
	const ARGS = ['examples/vehicle-speed', '--package', '/SensorEcu_Bsw', '--src', 'examples/vehicle-speed/src', '--out', 'build/SensorEcu'];
	const MAKEFILE = join('build', 'SensorEcu', 'Makefile');


	it('generate build writes the whole build folder, its Makefile reaching --src from --out, and runs nothing', async () =>
	{
		const result = await run(['generate', 'build', ...ARGS], filesFrom(WITH_SRC));

		expect(result.exitCode).toBe(0);
		expect(result.output).toMatch(/^Generated the build folder of SensorEcu in build\/SensorEcu: \d+ files \(gen\/, bsw\/, rte\/, runtime\/, Makefile\)\. Build it with "make -C build\/SensorEcu"/);
		expect(written.map((file) => file.path)).toEqual(expect.arrayContaining([MAKEFILE, join('build', 'SensorEcu', 'bsw', 'Com_Cfg.c'), join('build', 'SensorEcu', 'runtime', 'Os', 'Os.c'), join('build', 'SensorEcu', 'gen', 'Rte_SpeedSensor.h')]));
		expect(written.find((file) => file.path === MAKEFILE)?.text).toContain('SRC = ../../examples/vehicle-speed/src\n');
		expect(programs).toEqual([]);
	});


	it('writes nothing when a SWC on the ECU has no <Swc>.c in --src, and says which file it expects', async () =>
	{
		const result = await run(['build', ...ARGS], filesFrom(EXAMPLE));

		expect(result).toEqual({ exitCode: 1, output: `error: SensorEcu runs SpeedSensor, so its runnables are expected in ${join('examples/vehicle-speed/src', 'SpeedSensor.c')}, and that's missing. Write them against the contract headers ("vgt generate contract"), one <Swc>.c per SWC type in --src.` });
		expect(written).toEqual([]);
		expect(programs).toEqual([]);
	});


	it('build runs make in the build folder and names the executable', async () =>
	{
		programAnswers = { make: { status: 0, output: 'gcc -std=c99 ...\n', missing: false } };

		const result = await run(['build', ...ARGS], filesFrom(WITH_SRC));

		/*--out as the student typed it*/
		expect(programs).toEqual([['make', '-C', 'build/SensorEcu']]);
		expect(result.exitCode).toBe(0);
		expect(result.output.split('\n').slice(1)).toEqual(['gcc -std=c99 ...', `Built ${join('build', 'SensorEcu', 'SensorEcu')}.`]);
	});


	it('falls back to mingw32-make, as a plain MinGW install calls GNU make', async () =>
	{
		programAnswers = { 'mingw32-make': { status: 0, output: '', missing: false } };

		expect((await run(['build', ...ARGS], filesFrom(WITH_SRC))).exitCode).toBe(0);
		expect(programs.map((call) => call[0])).toEqual(['make', 'mingw32-make']);
	});


	it('explains how to get make when neither is there, and passes make\'s output on when the build fails', async () =>
	{
		const none = await run(['build', ...ARGS], filesFrom(WITH_SRC));

		programAnswers = { make: { status: 2, output: 'Com.c:1: error: boom\n', missing: false } };
		const failed = await run(['build', ...ARGS], filesFrom(WITH_SRC));

		expect(none.exitCode).toBe(1);
		expect(none.output).toContain('error: there\'s no "make" (or "mingw32-make") on the PATH');
		expect(failed).toMatchObject({ exitCode: 1, output: expect.stringContaining('Com.c:1: error: boom\nerror: make failed in build/SensorEcu, see its output above.') });
	});


	it('shows the usage for missing arguments, and refuses an unknown package', async () =>
	{
		expect((await run(['build', 'examples/vehicle-speed', '--package', '/SensorEcu_Bsw'], NO_FILES)).output).toContain('vgt build <folder> --package </Ecu_Bsw> --src <dir> --out <dir>');
		expect((await run(['generate', 'build', '.'], NO_FILES)).output).toContain('vgt generate build <folder> --package </Ecu_Bsw> --src <dir> --out <dir>');
		expect(await run(['generate', 'build', '.', '--package', '/Nope', '--src', 'src', '--out', 'b'], filesFrom(EXAMPLE))).toMatchObject({ exitCode: 1, output: expect.stringContaining('error: "/Nope" isn\'t a package of this folder.') });
	});
});


describe('vgt export bus', () =>
{
	const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard', 'Composition', 'Network'].map((name) => `examples/vehicle-speed/${name}.arxml`);


	it('writes the committed sim/bus.json and says how to run it', async () =>
	{
		const result = await run(['export', 'bus', 'examples/vehicle-speed', '--out', 'sim/bus.json'], filesFrom(EXAMPLE));

		expect(result).toEqual({ exitCode: 0, output: 'Wrote the bus description to sim/bus.json; run it with "vgt-sim run sim/bus.json"' });
		expect(written).toEqual([{ path: 'sim/bus.json', text: readFileSync(new URL('../../../examples/vehicle-speed/sim/bus.json', import.meta.url), 'utf8') }]);
	});


	it('refuses another extension, explains an empty folder, and shows the usage for missing arguments', async () =>
	{
		expect((await run(['export', 'bus', '.', '--out', 'bus.txt'], NO_FILES)).output).toBe('error: bus.txt has to end in .json, the bus description is JSON so the Python simulator can read it without parsing ARXML.');
		expect((await run(['export', 'bus', 'empty', '--out', 'bus.json'], NO_FILES)).output).toBe('error: empty has no .arxml files, there\'s no system to describe.');
		expect((await run(['export', 'bus', '.'], NO_FILES)).output).toContain('vgt export bus <folder> --out <bus.json>');
		expect(written).toEqual([]);
	});
});


describe('vgt tree', () =>
{
	it('prints every element under its package, indented, a split package once (TPS_GST_00417)', async () =>
	{
		const result = await run(['tree', '.'], filesFrom(['split-a.arxml', 'split-b.arxml']));

		expect(result).toEqual({
			exitCode: 0,
			output: [
				'DataTypes  [AR-PACKAGE]',
				'  uint8  [IMPLEMENTATION-DATA-TYPE]',
				'Interfaces  [AR-PACKAGE]',
				'  Gear_If  [SENDER-RECEIVER-INTERFACE]',
				'    Gear  [VARIABLE-DATA-PROTOTYPE]',
				'  Rpm_If  [SENDER-RECEIVER-INTERFACE]',
				'    Rpm  [VARIABLE-DATA-PROTOTYPE]',
				'Swcs  [AR-PACKAGE]',
				'  Dashboard  [APPLICATION-SW-COMPONENT-TYPE]',
				'    GearIn  [R-PORT-PROTOTYPE]',
				'    RpmInOut  [PR-PORT-PROTOTYPE]',
			].join('\n'),
		});
	});


	it('says when a file couldn\'t be loaded instead of leaving it out quietly', async () =>
	{
		const io = filesFrom(['split-a.arxml']);
		const result = await run(['tree', '.'], { ...io, listArxml: () => ['split-a.arxml', 'broken.arxml'], readFile: (path) => ((path === 'broken.arxml') ? '<AUTOSAR' : io.readFile(path)) });

		expect(result.exitCode).toBe(0);
		expect(result.output.split('\n').at(-1)).toBe('note: 1 file couldn\'t be loaded and isn\'t shown, "vgt check" tells you why.');
	});


	it('explains an empty folder, and shows the usage for missing arguments', async () =>
	{
		expect(await run(['tree', 'empty'], NO_FILES)).toEqual({ exitCode: 1, output: 'error: empty has no .arxml files, there\'s no model to show.' });
		expect((await run(['tree'], NO_FILES)).output).toContain('vgt tree <folder>');
	});
});


describe('vgt rte apis', () =>
{
	const EXAMPLE = ['DataTypes', 'Interfaces', 'SpeedSensor', 'Dashboard', 'Composition', 'Network'].map((name) => `examples/vehicle-speed/${name}.arxml`);

	/*[SWS_Rte_01274] the names the component calls, with the parameter of [SWS_Rte_01017] and [SWS_Rte_01019]*/
	it('prints the prototypes of the APIs one SWC may call', async () =>
	{
		expect(await run(['rte', 'apis', '.', '--swc', 'Dashboard'], filesFrom(EXAMPLE))).toEqual({
			exitCode: 0,
			output: 'Std_ReturnType Rte_Read_SpeedIn_Speed(VehicleSpeed_T *Copy_pData)\nStd_ReturnType Rte_Write_WarningOut_OverSpeed(OverSpeed_T Copy_Data)',
		});
	});


	it('explains an unknown SWC and a composition, and shows the usage for missing arguments', async () =>
	{
		expect(await run(['rte', 'apis', '.', '--swc', 'Wiper'], filesFrom(EXAMPLE))).toMatchObject({ exitCode: 1, output: expect.stringContaining('error: There\'s no SWC type called "Wiper"') });
		expect(await run(['rte', 'apis', '.', '--swc', 'VehicleSpeed'], filesFrom(EXAMPLE))).toMatchObject({ exitCode: 1, output: expect.stringContaining('[TPS_SWCT_01097, SWS_Rte_01000]') });
		expect((await run(['rte', 'apis', '.'], NO_FILES)).output).toContain('vgt rte apis <folder> --swc <Swc>');
	});
});
