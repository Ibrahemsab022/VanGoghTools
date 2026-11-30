/***************************************************************************************************
 * @file:           commands.ts
 * @brief:          The command lines behind Generate, Build, Run and Test, the same ones as commands.txt (no VS Code imports)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     12:59 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

import { generateBuild, listBusEcus, loadModel, readEcucConfig, VERSION } from '@vangoghtools/core';


/******************* Types *******************/

/** A package with module configurations and the ECU they configure, e.g. /DoorEcu_Bsw and DoorEcu */
export interface EcuPackage
{
	path: string;
	ecu: string;
}

/** What one terminal runs */
export interface TerminalRun
{
	name: string;
	line: string;
}


/******************* Constants *******************/

/*the example layout, the same as commands.txt: --src src from the project folder*/
const SRC = 'src';
const SRC_FROM_BUILD = '../../src';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to find the packages that configure an ECU, and that ECU's name
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - EcuPackage[]: sorted by package, or a message saying why there's nothing to generate
 * 	Preconditions:              - None
 * 	Side effects:               Reads every .arxml of the folder
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function ecuPackages(folder: string): EcuPackage[] | { message: string }
{
	const inputs = readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.arxml')).sort()
		.map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }));

	/*the package a module configuration is in, /DoorEcu_Bsw for /DoorEcu_Bsw/Com*/
	const paths = [...new Set(readEcucConfig(loadModel(inputs).model).map((module) => module.path.slice(0, module.path.lastIndexOf('/'))))].sort();

	if (paths.length === 0)
	{
		return { message: `${basename(folder)} has no module configuration yet, so there's no ECU to generate. Derive one with "vgt config derive <Ecu>_Bsw.arxml --ecu /Path/To/Ecu" (see the example's commands.txt).` };
	}

	const packages: EcuPackage[] = [];

	for (const path of paths)
	{
		/*generateBuild checks everything and knows the ECU, the out folders are named after it*/
		const build = generateBuild(inputs, path, SRC_FROM_BUILD, VERSION);
		const issue = build.issues[0];

		if (issue !== undefined)
		{
			return { message: `${path} can't be generated yet (${build.issues.length} issue${(build.issues.length === 1) ? '' : 's'}), the first: ${issue.file}:${issue.line}:${issue.column}: ${issue.message} "vgt check" lists them all.` };
		}

		packages.push({ path, ecu: build.ecu });
	}

	return packages;
}


/**
 * 	Description:                This Function is used to give the vgt lines that generate everything of some ECUs, in the
 * 								example layout: gen/, bsw/<Ecu>, rte/<Ecu>, build/<Ecu>
 * 	Parameters:                 - vgt: how to start vgt, e.g. "vgt" or "node packages/cli/dist/main.js"
 * 								- packages: the ECU packages to generate
 * 	Returns:                    - string[]: the lines, run in the project folder
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            The same lines as commands.txt steps 10-13
 * 	Synch/Asynch:               Synch.
 */
export function generateLines(vgt: string, packages: readonly EcuPackage[]): string[]
{
	return [
		`${vgt} generate contract . --out gen`,
		...packages.map((pkg) => `${vgt} generate config . --package ${pkg.path} --out bsw/${pkg.ecu}`),
		...packages.map((pkg) => `${vgt} generate rte . --package ${pkg.path} --out rte/${pkg.ecu}`),
		...packages.map((pkg) => `${vgt} generate build . --package ${pkg.path} --src ${SRC} --out build/${pkg.ecu}`),
	];
}


/**
 * 	Description:                This Function is used to give the vgt lines that build some ECUs (generate build + make)
 * 	Parameters:                 - vgt: how to start vgt
 * 								- packages: the ECU packages to build
 * 	Returns:                    - string[]: one "vgt build" line per ECU, run in the project folder
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function buildLines(vgt: string, packages: readonly EcuPackage[]): string[]
{
	return packages.map((pkg) => `${vgt} build . --package ${pkg.path} --src ${SRC} --out build/${pkg.ecu}`);
}


/**
 * 	Description:                This Function is used to plan a run: every built ECU in its own terminal, and vgt-sim playing
 * 								the ECUs that aren't built, tracing the bus
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - TerminalRun[]: the ECUs first, vgt-sim last, or a message saying why there's no bus
 * 	Preconditions:              - None
 * 	Side effects:               Reads sim/bus.json, looks for build/<Ecu>/<Ecu> (.exe on Windows)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function runPlan(folder: string): TerminalRun[] | { message: string }
{
	const setup = listBusEcus(folder);

	if (setup.kind === 'missing')
	{
		return { message: setup.message };
	}

	const built = setup.ecus.flatMap((ecu) => ((ecu.executable === null) ? [] : [{ name: ecu.name, line: `.${sep}${relative(folder, ecu.executable)}` }]));
	const simulate = setup.ecus.filter((ecu) => ecu.executable === null).map((ecu) => ` --simulate ${ecu.name}`).join('');

	return [...built, { name: 'vgt-sim', line: `vgt-sim run sim/bus.json${simulate}` }];
}


/**
 * 	Description:                This Function is used to give the pytest line of a project's bus tests, with the HTML and
 * 								JUnit reports named after the folder
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - string: the line, run in the project folder
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function testLine(folder: string): string
{
	const name = basename(folder);

	return `pytest tests --html=reports/${name}.html --self-contained-html --junitxml=reports/${name}.xml`;
}
