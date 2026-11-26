/***************************************************************************************************
 * @file:           compile.test.ts
 * @brief:          Compiles the example's C code and its generated files (contract, BSW config, RTE) with gcc, plus the runtime's Det.c, Can.c, CanIf.c and PduR.c
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     05:36 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { generateConfig } from '../../src/generate/config.js';
import { generateContract } from '../../src/generate/contract.js';
import { generateRte } from '../../src/generate/rte.js';
import { VERSION } from '../../src/index.js';


/******************* Setup *******************/

/*milestone M1: the student's code has to compile against the contract, strictly*/
const FLAGS = ['-std=c99', '-pedantic', '-Wall', '-Wextra', '-Werror'];

const hasGcc = spawnSync('gcc', ['--version'], { encoding: 'utf8' }).status === 0;

/*CI sets VGT_REQUIRE_GCC=1: there a missing compiler is a failure, never a quiet skip*/
if (!hasGcc && (process.env['VGT_REQUIRE_GCC'] === '1'))
{
	throw new Error('VGT_REQUIRE_GCC=1 but "gcc" isn\'t on the PATH. The contract headers must be compiled in CI.');
}

if (!hasGcc)
{
	console.warn('[compile.test] skipped: "gcc" isn\'t on the PATH, install it to compile the example against the generated headers.');
}

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const NAMES = ['DataTypes.arxml', 'Interfaces.arxml', 'SpeedSensor.arxml', 'Dashboard.arxml', 'Composition.arxml', 'Network.arxml'];
const work = mkdtempSync(join(tmpdir(), 'vgt-compile-'));

afterAll(() =>
{
	rmSync(work, { recursive: true, force: true });
});


/******************* Helpers *******************/

/*compiles one C file against the headers in work/gen, only to an object file (no RTE to link against yet)*/
function compile(source: string): { status: number | null; output: string }
{
	const result = spawnSync('gcc', [...FLAGS, '-I', join(work, 'gen'), '-c', source, '-o', join(work, 'out.o')], { encoding: 'utf8' });

	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}


/******************* Tests *******************/

/*30 s each: gcc's first start can be slow on a fresh Windows runner (7.9 s seen in CI, the default is 5 s)*/
describe.skipIf(!hasGcc)('the example compiles against the generated contract headers (gcc)', () =>
{
	/*fresh headers from the example model, not the committed copies, so this tests the generator itself*/
	beforeAll(() =>
	{
		const result = generateContract(NAMES.map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') })), VERSION);

		expect(result.issues).toEqual([]);
		mkdirSync(join(work, 'gen'));

		for (const file of result.files)
		{
			writeFileSync(join(work, 'gen', file.name), file.text);
		}
	});


	it.each(['SpeedSensor.c', 'Dashboard.c'])('compiles src/%s with -std=c99 -pedantic -Wall -Wextra -Werror', (name) =>
	{
		expect(compile(fileURLToPath(new URL(`src/${name}`, EXAMPLE_URL)))).toEqual({ status: 0, output: '' });
	});


	it('rejects code that uses an API its SWC doesn\'t have, so the contract really constrains it', () =>
	{
		const source = readFileSync(new URL('src/Dashboard.c', EXAMPLE_URL), 'utf8').replace('Rte_Read_SpeedIn_Speed(&Local_u16Speed)', 'Rte_Write_SpeedOut_Speed(Local_u16Speed)');
		const path = join(work, 'WrongDashboard.c');
		writeFileSync(path, source);

		const result = compile(path);

		expect(result.status).not.toBe(0);
		expect(result.output).toContain('Rte_Write_SpeedOut_Speed');
	});


	it('rejects including two application headers in one file [SWS_Rte_01006]', () =>
	{
		const path = join(work, 'TwoHeaders.c');
		writeFileSync(path, '#include "Rte_SpeedSensor.h"\n#include "Rte_Dashboard.h"\n');

		expect(compile(path).output).toContain('Multiple application header files included.');
	});


	/*C6: every <Module>_Cfg.h of an ECU, each included twice to prove its guard [SWS_BSW_00249], uses a switch in #if [SWS_BSW_00183]*/
	it.each(['SensorEcu', 'DashboardEcu'])('compiles every generated <Module>_Cfg.h of %s', (ecu) =>
	{
		const result = generateConfig(readdirSync(EXAMPLE_URL).filter((name) => name.endsWith('.arxml')).map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') })), `/${ecu}_Bsw`, VERSION);
		const folder = join(work, ecu);

		expect(result.issues).toEqual([]);
		mkdirSync(folder);

		for (const file of result.files)
		{
			writeFileSync(join(folder, file.name), file.text);
		}

		const includes = result.files.filter((file) => file.name.endsWith('.h')).map((file) => `#include "${file.name}"\n#include "${file.name}"\n`).join('');
		const source = join(work, `${ecu}_Cfg.c`);
		writeFileSync(source, `${includes}#if (CanIfDevErrorDetect == STD_OFF)\nconst uint8 ${ecu}_CanController = (uint8)CanIfConf_CanIfCtrlCfg_VehicleCan_Channel;\n#endif\n`);

		const output = spawnSync('gcc', [...FLAGS, '-I', join(work, 'gen'), '-I', folder, '-c', source, '-o', join(work, 'cfg.o')], { encoding: 'utf8' });

		expect({ status: output.status, output: `${output.stdout}${output.stderr}` }).toEqual({ status: 0, output: '' });
	});


	/*R2, milestone M2: each ECU's Rte.c with its config headers, against the runtime's Com.h (X3c), Os.h (X4a),
	  ComStack_Types.h (X1) and Can.h (X2), whose main functions Task_Bsw calls (X4b)*/
	const STUBS = fileURLToPath(new URL('../fixtures/stubs/', import.meta.url));
	const RUNTIME = fileURLToPath(new URL('../../../../runtime/', import.meta.url));

	/*the ECU's config headers in work/<ecu>-bsw, its RTE in work/<ecu>-rte; gcc's result for Rte.c with Com.h from com*/
	function compileRte(ecu: string, com: string): { status: number | null; output: string }
	{
		const inputs = readdirSync(EXAMPLE_URL).filter((name) => name.endsWith('.arxml')).map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));
		const bsw = join(work, `${ecu}-bsw`);
		const rte = join(work, `${ecu}-rte`);
		const config = generateConfig(inputs, `/${ecu}_Bsw`, VERSION);
		const generated = generateRte(inputs, `/${ecu}_Bsw`, VERSION);

		expect([...config.issues, ...generated.issues]).toEqual([]);
		mkdirSync(bsw, { recursive: true });
		mkdirSync(rte, { recursive: true });
		config.files.forEach((file) => { writeFileSync(join(bsw, file.name), file.text); });
		generated.files.forEach((file) => { writeFileSync(join(rte, file.name), file.text); });

		const result = spawnSync('gcc', [...FLAGS, '-I', join(work, 'gen'), '-I', bsw, '-I', rte, '-I', com, '-I', join(RUNTIME, 'Os'), '-I', join(RUNTIME, 'Can'), '-I', join(RUNTIME, 'ComStack'), '-c', join(rte, 'Rte.c'), '-o', join(work, `${ecu}-rte.o`)], { encoding: 'utf8' });

		return { status: result.status, output: `${result.stdout}${result.stderr}` };
	}


	it.each(['SensorEcu', 'DashboardEcu'])('compiles the generated Rte.c of %s against the SWS_COM/SWS_OS signatures', (ecu) =>
	{
		expect(compileRte(ecu, join(RUNTIME, 'Com'))).toEqual({ status: 0, output: '' });
	});


	/*X1: the runtime's Det.c with the Det_Cfg.h and Det_Externals.h of each ECU (no hooks, no version info API)*/
	it.each(['SensorEcu', 'DashboardEcu'])('compiles the runtime\'s Det.c against the generated Det configuration of %s', (ecu) =>
	{
		const inputs = readdirSync(EXAMPLE_URL).filter((name) => name.endsWith('.arxml')).map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));
		const config = generateConfig(inputs, `/${ecu}_Bsw`, VERSION);
		const bsw = join(work, `${ecu}-det`);

		expect(config.issues).toEqual([]);
		mkdirSync(bsw, { recursive: true });
		config.files.forEach((file) => { writeFileSync(join(bsw, file.name), file.text); });

		const result = spawnSync('gcc', [...FLAGS, '-I', join(work, 'gen'), '-I', bsw, '-I', join(RUNTIME, 'Det'), '-c', join(RUNTIME, 'Det', 'Det.c'), '-o', join(work, `${ecu}-det.o`)], { encoding: 'utf8' });

		expect({ status: result.status, output: `${result.stdout}${result.stderr}` }).toEqual({ status: 0, output: '' });
	});


	/*X2, X3, X4a: the runtime's Can, CanIf, PduR, Com and Os with the generated tables of each ECU (CanSM as a stub);
	  DashboardEcu's Com_Cfg.c calls the generated RTE's Rte_COMCbk*/
	it.each(['SensorEcu', 'DashboardEcu'])('compiles the runtime\'s Can.c, CanIf.c, PduR.c, Com.c and Os.c with the generated tables of %s', (ecu) =>
	{
		const inputs = readdirSync(EXAMPLE_URL).filter((name) => name.endsWith('.arxml')).map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));
		const config = generateConfig(inputs, `/${ecu}_Bsw`, VERSION);
		const generated = generateRte(inputs, `/${ecu}_Bsw`, VERSION);
		const bsw = join(work, `${ecu}-can`);
		const rte = join(work, `${ecu}-can-rte`);
		const includes = [join(work, 'gen'), bsw, rte, join(RUNTIME, 'Com'), join(RUNTIME, 'PduR'), join(RUNTIME, 'CanIf'), join(RUNTIME, 'Can'), join(RUNTIME, 'ComStack'), join(RUNTIME, 'Det'), join(RUNTIME, 'VCan'), join(RUNTIME, 'Os'), join(RUNTIME, 'CanSM'), STUBS].flatMap((folder) => ['-I', folder]);

		expect([...config.issues, ...generated.issues]).toEqual([]);
		mkdirSync(bsw, { recursive: true });
		mkdirSync(rte, { recursive: true });
		config.files.forEach((file) => { writeFileSync(join(bsw, file.name), file.text); });
		generated.files.forEach((file) => { writeFileSync(join(rte, file.name), file.text); });

		for (const source of [join(RUNTIME, 'Can', 'Can.c'), join(bsw, 'Can_Cfg.c'), join(RUNTIME, 'CanIf', 'CanIf.c'), join(bsw, 'CanIf_Cfg.c'), join(RUNTIME, 'PduR', 'PduR.c'), join(bsw, 'PduR_Cfg.c'), join(RUNTIME, 'Com', 'Com.c'), join(bsw, 'Com_Cfg.c'), join(RUNTIME, 'Os', 'Os.c'), join(bsw, 'Os_Cfg.c')])
		{
			const result = spawnSync('gcc', [...FLAGS, ...includes, '-c', source, '-o', join(work, `${ecu}-can.o`)], { encoding: 'utf8' });

			expect({ status: result.status, output: `${result.stdout}${result.stderr}` }, source).toEqual({ status: 0, output: '' });
		}
	});


	it('rejects Rte.c when Com_SendSignal has another signature, so the compile really checks the calls [SWS_Com_00197]', () =>
	{
		const wrong = join(work, 'wrong-com');
		const text = readFileSync(join(RUNTIME, 'Com', 'Com.h'), 'utf8');

		const prototype = 'uint8 Com_SendSignal(Com_SignalIdType Copy_SignalId, const void *Copy_pSignalData);';

		expect(text).toContain(prototype);
		mkdirSync(wrong, { recursive: true });
		writeFileSync(join(wrong, 'Com.h'), text.replace(prototype, prototype.replace('const void', 'const uint32')));

		const result = compileRte('SensorEcu', wrong);

		expect(result.status).not.toBe(0);
		expect(result.output).toContain('Com_SendSignal');
	});

}, 30_000);
