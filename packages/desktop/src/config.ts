/***************************************************************************************************
 * @file:           config.ts
 * @brief:          The Configuration tab's side of the main process: the configuration as plain data, and generate
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     08:12 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { generateBuild, generateConfig, generateContract, generateRte, loadBundledDefinitions, readEcucConfig, readEcuInstances, VERSION } from '@vangoghtools/core';
import type { ArModel, EcucModuleView, GeneratedFile, ModelIssue } from '@vangoghtools/core';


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
 * 	Returns:                    - GenerateResult: one line per generator, or the issues; nothing is written on any issue
 * 	Preconditions:              - None
 * 	Side effects:               Writes the generated files into the project folder. The build folder is skipped (with the
 * 								CLI's message) when src/ lacks a <Swc>.c, like vgt generate build failing last
 * 	Post Conditions:            The same files as the four vgt commands (rule 11, byte-identical)
 * 	Synch/Asynch:               Synch.
 */
export function generateProject(folder: string, packagePath: string): GenerateResult
{
	try
	{
		const inputs = readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.arxml')).sort()
			.map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }));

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

		return { ok: true, lines: [...lines, `Generated the build folder of ${build.ecu} in ${buildFolder}: ${build.files.length} files (gen/, bsw/, rte/, runtime/, Makefile). Build it with "make -C ${buildFolder}" or "vgt build".`], issues: [] };
	}

	catch (error)
	{
		return { ok: false, lines: [(error instanceof Error) ? error.message : String(error)], issues: [] };
	}
}
