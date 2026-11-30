/***************************************************************************************************
 * @file:           build.ts
 * @brief:          Build generator: one ECU's self-contained build folder (generated files, the runtime, a Makefile), and running make in it
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     09:02 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadModel } from '../model/load.js';
import { lastName } from '../model/views.js';
import { generateConfig, packageModules } from './config.js';
import { type ContractResult, generateContract, type GeneratedFile } from './contract.js';
import { generateRte, rteEcuView } from './rte.js';


/******************* Types *******************/

/** The build folder's files, or the issues that prevent them; and the ECU and the SWC types it builds */
export interface BuildResult extends ContractResult
{
	ecu: string;

	/*one <Swc>.c each is expected in the application folder*/
	applications: string[];
}

/** What running a program gave: its exit status and output, or missing when it isn't on the PATH */
export interface ProgramResult
{
	status: number | null;
	output: string;
	missing: boolean;
}

/** Runs a program, given by the CLI or the app (the core starts no processes itself) */
export type RunProgram = (command: string, args: readonly string[]) => Promise<ProgramResult>;


/******************* Constants *******************/

/*where the C runtime sits, the same depth from src/generate and dist/generate*/
const RUNTIME_FOLDER = new URL('../../../../runtime/', import.meta.url);

/*the runtime folders each configured module needs; CanSM and VCan are our stand-ins under CanIf and Can*/
const RUNTIME_OF: Readonly<Record<string, readonly string[]>> = {
	Can: ['Can', 'VCan'],
	CanIf: ['CanIf', 'CanSM'],
	Com: ['Com'],
	Det: ['Det'],
	EcuC: ['ComStack'],
	EcuM: ['EcuM'],
	Os: ['Os'],
	PduR: ['PduR'],
};

/*the same warnings-as-errors build the generated code is tested with*/
const CFLAGS = '-std=c99 -pedantic -Wall -Wextra -Werror';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to generate one ECU's build folder: the contract headers (gen/), the
 * 								BSW configuration (bsw/), the RTE (rte/), a copy of the runtime modules it uses (runtime/)
 * 								and a Makefile that builds them with the application into <Ecu>(.exe)
 * 	Parameters:                 - inputs: every .arxml of the project
 * 								- packagePath: the package with the ECU's module configurations, e.g. /SensorEcu_Bsw
 * 								- srcDir: the application folder as the Makefile reaches it (relative to the build folder,
 * 								  forward slashes), it holds one <Swc>.c per SWC type on the ECU
 * 								- version: the tool version, written into each file's header
 * 	Returns:                    - BuildResult: the files (names relative to the build folder), or the issues that prevent them
 * 	Preconditions:              - None
 * 	Side effects:               Reads the runtime sources from disk
 * 	Post Conditions:            The same input gives byte-identical files (rule 11)
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation for an unknown package, one without Rte, Os or Com, or a srcDir make can't use
 */
export function generateBuild(inputs: readonly { name: string; text: string }[], packagePath: string, srcDir: string, version: string): BuildResult
{
	/*make splits words at blanks, a folder with one would break every source path*/
	if (/\s/.test(srcDir))
	{
		throw new Error(`The application folder "${srcDir}" has a blank in its path, and make splits paths at blanks. Move it (or the build folder) to a path without spaces.`);
	}

	const contract = generateContract(inputs, version);
	const config = generateConfig(inputs, packagePath, version);
	const rte = generateRte(inputs, packagePath, version);
	const issues = [...contract.issues, ...config.issues, ...rte.issues];

	if (issues.length > 0)
	{
		return { files: [], issues, ecu: '', applications: [] };
	}

	/*the generators above already checked the package, its Rte and the mapping, so the ECU is there*/
	const { model } = loadModel(inputs);
	const modules = packageModules(model, packagePath).map((module) => lastName(module.definitionPath ?? ''));
	const rteModule = packageModules(model, packagePath).find((module) => lastName(module.definitionPath ?? '') === 'Rte');
	const view = (rteModule === undefined) ? undefined : rteEcuView(model, rteModule);

	if (view === undefined)
	{
		throw new Error(`"${packagePath}" has no Rte configuration whose instances run on one ECU, so there's no ECU to build [TPS_SYST_01140].`);
	}

	const folders = [...new Set(modules.flatMap((module) => RUNTIME_OF[module] ?? []))].sort();
	const runtime = folders.flatMap((folder) => runtimeFiles(folder));
	const swcs = [...new Set(view.components.map((component) => lastName(component.typePath ?? '')))].sort();
	const generated = [
		...contract.files.map((file) => ({ name: `gen/${file.name}`, text: file.text })),
		...config.files.map((file) => ({ name: `bsw/${file.name}`, text: file.text })),
		...rte.files.map((file) => ({ name: `rte/${file.name}`, text: file.text })),
	];
	const makefile = makefileText({
		ecu: lastName(view.ecuPath),
		srcDir,
		runtimeSources: runtime.map((file) => file.name).filter((name) => name.endsWith('.c')),
		configSources: generated.map((file) => file.name).filter((name) => name.endsWith('.c')),
		appSources: swcs.map((swc) => `$(SRC)/${swc}.c`),
		includes: ['gen', 'bsw', 'rte', ...folders.map((folder) => `runtime/${folder}`), '$(SRC)'],
	}, version);

	return { files: [...generated, ...runtime, { name: 'Makefile', text: makefile }], issues: [], ecu: lastName(view.ecuPath), applications: swcs };
}


/**
 * 	Description:                This Function is used to build a generated build folder with GNU make: "make", or
 * 								"mingw32-make" as a plain MinGW install calls it
 * 	Parameters:                 - out: the build folder (from generateBuild)
 * 								- ecu: the ECU, the executable's name
 * 								- run: runs a program
 * 	Returns:                    - ok and the lines to show: make's output as it is (the student sees the gcc call and its
 * 								  warnings), then what was built, or an error line that says why not
 * 	Preconditions:              - The build folder was written
 * 	Side effects:               Runs make, which writes the executable into out
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch (returns a Promise).
 */
export async function makeBuild(out: string, ecu: string, run: RunProgram): Promise<{ ok: boolean; lines: string[] }>
{
	const first = await run('make', ['-C', out]);
	const made = first.missing ? await run('mingw32-make', ['-C', out]) : first;
	const output = made.output.trimEnd();

	if (made.missing)
	{
		return { ok: false, lines: ['error: there\'s no "make" (or "mingw32-make") on the PATH to build it with. Install GNU make next to gcc (on Windows it comes with MSYS2 or WinLibs MinGW, elsewhere e.g. "apt install make"), then build again.'] };
	}

	if (made.status !== 0)
	{
		return { ok: false, lines: [output, `error: make failed in ${out}, see its output above.`].filter((line) => line !== '') };
	}

	return { ok: true, lines: [output, `Built ${join(out, ecu)}.`].filter((line) => line !== '') };
}


/******************* Helpers *******************/

/*the .c and .h files of one runtime folder, sorted; its test/ folder stays behind*/
function runtimeFiles(folder: string): GeneratedFile[]
{
	const url = new URL(`${folder}/`, RUNTIME_FOLDER);

	return readdirSync(url).filter((name) => /\.[ch]$/.test(name)).sort()
		.map((name) => ({ name: `runtime/${folder}/${name}`, text: readFileSync(new URL(name, url), 'utf8') }));
}


/**
 * 	Description:                This Function is used to write the Makefile of one ECU, VanGoghTools' own (no AUTOSAR document
 * 								describes a build); the file names it lists come from the generators and the runtime
 * 	Parameters:                 - build: the ECU's name, the application folder, the source lists and include folders
 * 								- version: the tool version, written into the header
 * 	Returns:                    - string: the Makefile
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            No platform, date or absolute path in it: Windows is picked inside make (rule 11)
 * 	Synch/Asynch:               Synch.
 */
function makefileText(build: { ecu: string; srcDir: string; runtimeSources: string[]; configSources: string[]; appSources: string[]; includes: string[] }, version: string): string
{
	const list = (name: string, items: readonly string[]): string => [`${name} = \\`, ...items.map((item, index) => `\t${item}${(index < (items.length - 1)) ? ' \\' : ''}`)].join('\n');

	return [
		'# **************************************************************************************************',
		'# * @file:           Makefile',
		'# * @brief:          Generated by VanGoghTools - do not edit, re-generate from your configuration',
		'# * @author:         VanGoghTools generator (tool by Ibrahim Saber)',
		`# * @version:        ${version}`,
		'# **************************************************************************************************',
		'# SPDX-License-Identifier: Apache-2.0',
		'',
		`# Builds the virtual ECU ${build.ecu}: the BSW runtime under runtime/, the generated configuration (bsw/), RTE (rte/)`,
		'# and contract headers (gen/), and the application in $(SRC). Run "make" in this folder ("mingw32-make" with MinGW on',
		'# Windows), or let "vgt build" do it. The Makefile is VanGoghTools\' own, AUTOSAR doesn\'t describe one.',
		'',
		'',
		'######################## Toolchain ########################',
		'',
		'# make\'s built-in CC is "cc", which MinGW doesn\'t have; "make CC=clang" still picks another compiler',
		'ifeq ($(origin CC),default)',
		'CC = gcc',
		'endif',
		'',
		`CFLAGS = ${CFLAGS}`,
		'',
		'# the virtual CAN bus uses UDP sockets, and on Windows they live in their own library (Winsock)',
		'ifeq ($(OS),Windows_NT)',
		'EXE = .exe',
		'LDLIBS = -lws2_32',
		'endif',
		'',
		'',
		'######################## Sources ########################',
		'',
		`TARGET = ${build.ecu}$(EXE)`,
		'',
		'# the application folder, one <Swc>.c per SWC type mapped to this ECU',
		`SRC = ${build.srcDir}`,
		'',
		'# the BSW modules under the RTE, copied from VanGoghTools\' runtime',
		list('RUNTIME_SRCS', build.runtimeSources),
		'',
		'# generated from the configuration: the module tables, EcuM\'s init lists [SWS_EcuM_02990] and the RTE (Rte.c)',
		list('CONFIG_SRCS', build.configSources),
		'',
		'# the runnables of the SWCs on this ECU',
		list('APP_SRCS', build.appSources),
		'',
		list('INCLUDES', build.includes.map((folder) => `-I${folder}`)),
		'',
		'',
		'######################## Rules ########################',
		'',
		'# one gcc call compiles and links it all, again whenever a source or a header changed',
		'$(TARGET): $(RUNTIME_SRCS) $(CONFIG_SRCS) $(APP_SRCS) $(wildcard gen/*.h bsw/*.h rte/*.h runtime/*/*.h $(SRC)/*.h)',
		'\t$(CC) $(CFLAGS) $(INCLUDES) $(RUNTIME_SRCS) $(CONFIG_SRCS) $(APP_SRCS) -o $@ $(LDLIBS)',
		'',
	].join('\n');
}
