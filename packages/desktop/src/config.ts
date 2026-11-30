/***************************************************************************************************
 * @file:           config.ts
 * @brief:          The Configuration tab's side of the main process: the configuration as plain data, and generate
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     09:13 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { busFile, generateBuild, generateBusDescription, generateConfig, generateContract, generateRte, loadBundledDefinitions, makeBuild, readEcucConfig, readEcuInstances, VERSION } from '@vangoghtools/core';
import type { ArModel, EcucModuleView, GeneratedFile, ModelIssue, RunProgram } from '@vangoghtools/core';


/******************* Types *******************/

/** What the Configuration tab shows: the module configurations, the ECUs to derive from and the modules to add */
export interface Config
{
	modules: EcucModuleView[];
	ecus: { name: string; path: string }[];
	moduleDefinitions: string[];
}

/** What a generate did, one line per generator like the vgt commands print, or the issues that stopped it */
export interface GenerateResult
{
	ok: boolean;
	lines: string[];
	issues: ModelIssue[];
}


/******************* Constants *******************/

/*the example layout, the same as commands.txt steps 10-13: --src src --out build/<Ecu> reaches src from two levels down*/
const SRC = 'src';
const SRC_FROM_BUILD = '../../src';


/******************* Helpers *******************/

/*every .arxml of the project folder, sorted so the model loads in the same order on every OS (like the CLI)*/
function arxmlOf(folder: string): { name: string; text: string }[]
{
	return readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.arxml')).sort()
		.map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }));
}


/*writes generated files under one folder of the project, creating it*/
function writeAll(folder: string, files: readonly GeneratedFile[]): void
{
	for (const file of files)
	{
		const path = join(folder, file.name);

		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, file.text, 'utf8');
	}
}


/*"a, b, c" of the file names, the way the CLI lists them*/
function names(files: readonly GeneratedFile[]): string
{
	return files.map((file) => file.name).join(', ');
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to turn a loaded model into what the Configuration tab shows
 * 	Parameters:                 - model: from checkModel()/loadModel()
 * 	Returns:                    - Config: the module configurations with their definitions, the ECU instances and the
 * 								  module definitions VanGoghTools ships
 * 	Preconditions:              - None
 * 	Side effects:               Loads the bundled definitions on first use
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function readConfig(model: ArModel): Config
{
	const definitions = [...loadBundledDefinitions().byPath.values()].flatMap((list) => ((list[0]?.element.name === 'ECUC-MODULE-DEF') ? [list[0].path.split('/').pop() ?? ''] : []));

	return {
		modules: readEcucConfig(model),
		ecus: readEcuInstances(model).map((ecu) => ({ name: ecu.shortName, path: ecu.path })),
		moduleDefinitions: definitions.sort(),
	};
}


/**
 * 	Description:                This Function is used to run all four generators for one ECU package, in the example
 * 								layout: vgt generate contract (gen/), config (bsw/<Ecu>), rte (rte/<Ecu>) and build
 * 								(build/<Ecu> with --src src)
 * 	Parameters:                 - folder: the project folder
 * 								- packagePath: the package with the ECU's module configurations, e.g. /DoorEcu_Bsw
 * 								- run: runs a program; given, make builds the build folder afterwards, like vgt build
 * 	Returns:                    - GenerateResult: one line per generator (and make's output), or the issues; nothing is
 * 								  written on any issue
 * 	Preconditions:              - None
 * 	Side effects:               Writes the generated files into the project folder. The build folder is skipped (with the
 * 								CLI's message) when src/ lacks a <Swc>.c, like vgt generate build failing last. Runs make
 * 	Post Conditions:            The same files as the four vgt commands (rule 11, byte-identical)
 * 	Synch/Asynch:               Asynch (returns a Promise).
 */
export async function generateProject(folder: string, packagePath: string, run?: RunProgram): Promise<GenerateResult>
{
	try
	{
		const inputs = arxmlOf(folder);

		/*build runs the other three generators first, so its issues cover them all, and it knows the ECU's name*/
		const build = generateBuild(inputs, packagePath, SRC_FROM_BUILD, VERSION);

		if (build.issues.length > 0)
		{
			return { ok: false, lines: ['Nothing was generated, fix these first:'], issues: build.issues };
		}

		const contract = generateContract(inputs, VERSION).files;
		const config = generateConfig(inputs, packagePath, VERSION).files;
		const rte = generateRte(inputs, packagePath, VERSION).files;
		const bsw = `bsw/${build.ecu}`;
		const rteFolder = `rte/${build.ecu}`;
		const buildFolder = `build/${build.ecu}`;

		writeAll(join(folder, 'gen'), contract);
		writeAll(join(folder, bsw), config);
		writeAll(join(folder, rteFolder), rte);

		const lines = [
			`Generated ${contract.length} contract-phase headers in gen: ${names(contract)}`,
			`Generated ${config.length} configuration files of ${packagePath} in ${bsw}: ${names(config)}`,
			`Generated ${rte.length} RTE files of ${packagePath} in ${rteFolder}: ${names(rte)}`,
		];

		/*the RTE calls each SWC's runnables by name, so each SWC on the ECU needs its source file*/
		const missing = build.applications.filter((swc) => !existsSync(join(folder, SRC, `${swc}.c`)));

		if (missing.length > 0)
		{
			return { ok: false, lines: [...lines, `error: ${build.ecu} runs ${missing.join(', ')}, so its runnables are expected in ${missing.map((swc) => `${SRC}/${swc}.c`).join(', ')}, and that's missing. Write them against the contract headers in gen/, one <Swc>.c per SWC type in src/, then generate again for the build folder.`], issues: [] };
		}

		writeAll(join(folder, buildFolder), build.files);

		const generated = `Generated the build folder of ${build.ecu} in ${buildFolder}: ${build.files.length} files (gen/, bsw/, rte/, runtime/, Makefile).`;

		if (run === undefined)
		{
			return { ok: true, lines: [...lines, `${generated} Build it with "make -C ${buildFolder}" or "vgt build".`], issues: [] };
		}

		/*like vgt build: make runs in the build folder, its output shown as it is*/
		const made = await makeBuild(join(folder, buildFolder), build.ecu, run);

		return { ok: made.ok, lines: [...lines, generated, ...made.lines], issues: [] };
	}

	catch (error)
	{
		return { ok: false, lines: [(error instanceof Error) ? error.message : String(error)], issues: [] };
	}
}


/**
 * 	Description:                This Function is used to write the contract-phase headers, like vgt generate contract . --out gen:
 * 								what the application code compiles against before any ECU is configured
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - GenerateResult: the line naming the headers, or the issues; nothing is written on any issue
 * 	Preconditions:              - None
 * 	Side effects:               Writes gen/
 * 	Post Conditions:            The same files as the vgt command (rule 11, byte-identical)
 * 	Synch/Asynch:               Synch.
 */
export function generateContractHeaders(folder: string): GenerateResult
{
	try
	{
		const result = generateContract(arxmlOf(folder), VERSION);

		if (result.issues.length > 0)
		{
			return { ok: false, lines: ['Nothing was generated, fix these first:'], issues: result.issues };
		}

		writeAll(join(folder, 'gen'), result.files);
		return { ok: true, lines: [`Generated ${result.files.length} contract-phase headers in gen: ${names(result.files)}`], issues: [] };
	}

	catch (error)
	{
		return { ok: false, lines: [(error instanceof Error) ? error.message : String(error)], issues: [] };
	}
}


/**
 * 	Description:                This Function is used to write the project's bus for the simulator, like vgt export bus . --out sim/bus.json
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - GenerateResult: the line saying where it went, or the issues; nothing is written on any issue
 * 	Preconditions:              - None
 * 	Side effects:               Writes sim/bus.json, creating sim/
 * 	Post Conditions:            The same file as the vgt command (rule 11, byte-identical)
 * 	Synch/Asynch:               Synch.
 */
export function exportBus(folder: string): GenerateResult
{
	try
	{
		const result = generateBusDescription(arxmlOf(folder), VERSION);

		if (result.issues.length > 0)
		{
			return { ok: false, lines: ['Nothing was written, fix these first:'], issues: result.issues };
		}

		const file = busFile(folder);

		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, result.text, 'utf8');
		return { ok: true, lines: [`Wrote the bus description to ${join('sim', 'bus.json')}, the simulator's view of the CAN network.`], issues: [] };
	}

	catch (error)
	{
		return { ok: false, lines: [(error instanceof Error) ? error.message : String(error)], issues: [] };
	}
}
