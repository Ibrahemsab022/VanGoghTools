/***************************************************************************************************
 * @file:           cli.ts
 * @brief:          Argument handling for the vgt command, kept free of process I/O so it's testable
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     12:52 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { dirname, join, relative, sep } from 'node:path';

import { checkModel, generateBuild, generateBusDescription, generateConfig, generateContract, generateRte, generateEcuExtract, generateEcuView, loadModel, readModelTree, readRteApis, TARGET_AUTOSAR_RELEASE, VERSION } from '@vangoghtools/core';
import type { fetchSchema, ModelIssue, ModelTreeNode, SchemaIndex, validateAgainstSchema } from '@vangoghtools/core';

import { AUTHOR_USAGE, runAuthor } from './author.js';


/******************* Types *******************/

export interface CliResult
{
	exitCode: number;
	output: string;
}


/** Everything vgt needs from the outside world, passed in so tests use fakes instead of disk and network */
export interface CliIo
{
	/*reads a file as UTF-8 text, throws if it can't*/
	readFile: (path: string) => string;

	/*where the schema is cached, see schemaCacheDir()*/
	schemaDir: string;
	fetchSchema: typeof fetchSchema;

	/*path of the verified cached XSD, undefined if it isn't there (see findSchema())*/
	findSchema: (dir: string) => string | undefined;
	validateSchema: typeof validateAgainstSchema;

	/*which classes count as which, read from the cached schema, makes the DEST check exact*/
	loadSubtypes: (xsdPath: string) => ReadonlyMap<string, ReadonlySet<string>>;

	/*child order and allowed children from the cached schema, for the authoring commands*/
	loadSchemaIndex: (xsdPath: string) => SchemaIndex;

	/*writes a whole file as UTF-8 text*/
	writeFile: (path: string, text: string) => void;

	/*paths of every .arxml file in a folder (path joined with the folder), throws if the folder can't be read*/
	listArxml: (dir: string) => string[];

	/*runs a program and waits for it: its exit status and output, missing when it isn't on the PATH*/
	runProgram: (command: string, args: readonly string[]) => { status: number | null; output: string; missing: boolean };
}


/******************* Constants *******************/

const USAGE = ['vgt --version', 'vgt check [--schema] <file.arxml>...', 'vgt schema fetch [--from <downloaded.zip>]', ...AUTHOR_USAGE, 'vgt generate contract <folder> --out <dir>', 'vgt generate config <folder> --package </Ecu_Bsw> --out <dir>', 'vgt generate rte <folder> --package </Ecu_Bsw> --out <dir>', 'vgt generate build <folder> --package </Ecu_Bsw> --src <dir> --out <dir>', 'vgt build <folder> --package </Ecu_Bsw> --src <dir> --out <dir>', 'vgt extract <folder> --ecu </Path/To/Ecu> --out <file.txt|file.arxml>', 'vgt export bus <folder> --out <bus.json>', 'vgt tree <folder>', 'vgt rte apis <folder> --swc <Swc>']
	.map((line, index) => ((index === 0) ? `Usage: ${line}` : `       ${line}`)).join('\n');


/******************* Functions *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to run vgt with the given command-line arguments
 * 	Parameters:                 - args: the arguments after the program name (process.argv.slice(2))
 * 								- io: file reading and schema fetching (fakes in tests)
 * 	Returns:                    - Promise of CliResult: the exit code and the text to print
 * 	Preconditions:              - None
 * 	Side effects:               Only what io does, the caller does the printing
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch.
 *************************************************************************************************************/
export async function run(args: readonly string[], io: CliIo): Promise<CliResult>
{
	if ((args.length === 1) && (args[0] === '--version'))
	{
		return { exitCode: 0, output: `VanGoghTools ${VERSION} (AUTOSAR Classic ${TARGET_AUTOSAR_RELEASE})` };
	}

	if (args[0] === 'check')
	{
		const withSchema = args[1] === '--schema';
		const paths = args.slice(withSchema ? 2 : 1);

		if (paths.length > 0)
		{
			return check(paths, io, withSchema);
		}
	}

	/*vgt schema fetch, optionally --from <zip>, nothing else*/
	if ((args[0] === 'schema') && (args[1] === 'fetch'))
	{
		if (args.length === 2)
		{
			return schemaFetch(io, undefined);
		}

		if ((args.length === 4) && (args[2] === '--from'))
		{
			return schemaFetch(io, args[3]);
		}
	}

	/*vgt generate contract <folder> --out <dir>*/
	if ((args[0] === 'generate') && (args[1] === 'contract') && (args.length === 5) && (args[3] === '--out'))
	{
		return contract(args[2] ?? '', args[4] ?? '', io);
	}

	/*vgt generate config|rte <folder> --package </Ecu_Bsw> --out <dir>*/
	if ((args[0] === 'generate') && ((args[1] === 'config') || (args[1] === 'rte')) && (args.length === 7) && (args[3] === '--package') && (args[5] === '--out'))
	{
		return generateForPackage(args[1], args[2] ?? '', args[4] ?? '', args[6] ?? '', io);
	}

	/*vgt generate build | vgt build <folder> --package </Ecu_Bsw> --src <dir> --out <dir>*/
	const buildArgs = (args[0] === 'build') ? args.slice(1) : (((args[0] === 'generate') && (args[1] === 'build')) ? args.slice(2) : undefined);

	if ((buildArgs !== undefined) && (buildArgs.length === 7) && (buildArgs[1] === '--package') && (buildArgs[3] === '--src') && (buildArgs[5] === '--out'))
	{
		return buildFolder(buildArgs[0] ?? '', buildArgs[2] ?? '', buildArgs[4] ?? '', buildArgs[6] ?? '', args[0] === 'build', io);
	}

	/*vgt extract <folder> --ecu </Path/To/Ecu> --out <file.txt|file.arxml>*/
	if ((args[0] === 'extract') && (args.length === 6) && (args[2] === '--ecu') && (args[4] === '--out'))
	{
		return extract(args[1] ?? '', args[3] ?? '', args[5] ?? '', io);
	}

	/*vgt export bus <folder> --out <bus.json>*/
	if ((args[0] === 'export') && (args[1] === 'bus') && (args.length === 5) && (args[3] === '--out'))
	{
		return exportBus(args[2] ?? '', args[4] ?? '', io);
	}

	/*vgt tree <folder>*/
	if ((args[0] === 'tree') && (args.length === 2))
	{
		return tree(args[1] ?? '', io);
	}

	/*vgt rte apis <folder> --swc <Swc>*/
	if ((args[0] === 'rte') && (args[1] === 'apis') && (args.length === 5) && (args[3] === '--swc'))
	{
		return rteApis(args[2] ?? '', args[4] ?? '', io);
	}

	/*vgt swc new, vgt port add, ... (undefined means it isn't one of them)*/
	return runAuthor(args, io) ?? { exitCode: 1, output: USAGE };
}


/**************************************************************************************************************
 * 	Description:                This Function is used to fetch, verify and cache the official schema
 * 	Parameters:                 - io: where to cache and how to fetch
 * 								- fromZip: a zip the user downloaded by hand, or undefined to download
 * 	Returns:                    - Promise of CliResult: where the files are, or why it failed (exit code 1)
 * 	Preconditions:              - None
 * 	Side effects:               Network access and writing the cache, through io.fetchSchema
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch.
 *************************************************************************************************************/
async function schemaFetch(io: CliIo, fromZip: string | undefined): Promise<CliResult>
{
	try
	{
		const result = await io.fetchSchema((fromZip === undefined) ? { dir: io.schemaDir } : { dir: io.schemaDir, fromZip });
		const how = (fromZip === undefined) ? 'downloaded' : `imported from ${fromZip}`;
		const what = result.alreadyCached ? 'Schema already cached and verified' : `Schema ${how} and verified`;

		/*these files are AUTOSAR's, make that clear every time*/
		return {
			exitCode: 0,
			output: `${what}: ${result.xsdPath}\nThese files belong to AUTOSAR and aren't part of VanGoghTools, their terms are in ${result.dir}/_disclaimer.txt`,
		};
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${(error instanceof Error) ? error.message : String(error)}` };
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to load ARXML files together and report every problem
 * 	Parameters:                 - paths: the files to check, loaded as one model so cross-file references resolve
 * 								- io: file reading and schema access
 * 								- withSchema: also validate against the cached R22-11 XSD
 * 	Returns:                    - Promise of CliResult: one "file:line:col: severity: message" line per issue, sorted
 * 								  per file by position, plus a summary. Exit code 1 if there's at least one error
 * 	Preconditions:              - paths is not empty
 * 	Side effects:               Only what io does
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch.
 *************************************************************************************************************/
async function check(paths: readonly string[], io: CliIo, withSchema: boolean): Promise<CliResult>
{
	const xsdPath = withSchema ? io.findSchema(io.schemaDir) : undefined;

	if (withSchema && (xsdPath === undefined))
	{
		return { exitCode: 1, output: 'error: the R22-11 schema isn\'t cached yet. Run "vgt schema fetch" first (once, about 9 MB from autosar.org).' };
	}

	const inputs: { name: string; text: string }[] = [];
	const lines: string[] = [];
	let errors = 0;

	/*a file we can't read is an error too, but the others still get checked*/
	for (const path of paths)
	{
		try
		{
			inputs.push({ name: path, text: io.readFile(path) });
		}

		catch (error)
		{
			lines.push(`${path}: error: can't read the file (${messageOf(error)})`);
			errors++;
		}
	}

	/*schema first, then our model: xmllint's memory is released before the tree is built, so the two never add up*/
	let schemaIssues: ModelIssue[] = [];

	if (xsdPath !== undefined)
	{
		try
		{
			schemaIssues = await io.validateSchema(inputs, { xsdPath, preload: [join(dirname(xsdPath), 'xml.xsd')] });
		}

		catch (error)
		{
			lines.push(`error: ${messageOf(error)}`);
			errors++;
		}
	}

	let subtypes: ReadonlyMap<string, ReadonlySet<string>> | undefined;

	if (xsdPath !== undefined)
	{
		try
		{
			subtypes = io.loadSubtypes(xsdPath);
		}

		catch (error)
		{
			lines.push(`error: ${messageOf(error)}`);
			errors++;
		}
	}

	const { issues: allIssues, cleanFiles } = checkModel(inputs, subtypes);

	/*a file our parser rejected was already reported, xmllint's view of the same broken XML would just repeat it*/
	const clean = new Set(cleanFiles);
	allIssues.push(...schemaIssues.filter((issue) => clean.has(issue.file)));

	/*file order as given on the command line, then top to bottom inside each file*/
	const order = new Map(paths.map((path, index) => [path, index]));
	allIssues.sort((a, b) => ((order.get(a.file) ?? -1) - (order.get(b.file) ?? -1)) || (a.line - b.line) || (a.column - b.column));

	for (const issue of allIssues)
	{
		lines.push(`${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);
	}

	errors += allIssues.filter((issue) => issue.severity === 'error').length;
	const warnings = allIssues.filter((issue) => issue.severity === 'warning').length;
	const files = `${paths.length} file${(paths.length === 1) ? '' : 's'}`;

	if (lines.length === 0)
	{
		return { exitCode: 0, output: `OK: ${files} checked, no problems found.` };
	}

	lines.push(`${errors} error${(errors === 1) ? '' : 's'}, ${warnings} warning${(warnings === 1) ? '' : 's'} in ${files}.`);

	return { exitCode: (errors > 0) ? 1 : 0, output: lines.join('\n') };
}


/**************************************************************************************************************
 * 	Description:                This Function is used to generate the RTE contract-phase headers of a folder's model
 * 	Parameters:                 - folder: the project folder, every .arxml in it is loaded
 * 								- out: where the files go (created if missing)
 * 								- io: file access
 * 	Returns:                    - CliResult: the written files, or why nothing was written (exit code 1)
 * 	Preconditions:              - None
 * 	Side effects:               Writes the files through io.writeFile, only when there's no issue at all
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
function contract(folder: string, out: string, io: CliIo): CliResult
{
	try
	{
		const inputs = io.listArxml(folder).map((path) => ({ name: path, text: io.readFile(path) }));

		if (inputs.length === 0)
		{
			return { exitCode: 1, output: `error: ${folder} has no .arxml files, there's no model to generate from.` };
		}

		const result = generateContract(inputs, VERSION);

		if (result.issues.length > 0)
		{
			const lines = result.issues.map((issue) => `${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);

			return { exitCode: 1, output: ['error: nothing was generated, fix these first:', ...lines].join('\n') };
		}

		for (const file of result.files)
		{
			io.writeFile(join(out, file.name), file.text);
		}

		return { exitCode: 0, output: `Generated ${result.files.length} contract-phase headers in ${out}: ${result.files.map((file) => file.name).join(', ')}` };
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${messageOf(error)}` };
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to generate from one package's module configurations: the
 * 								<Module>_Cfg.h headers (config) or the ECU's RTE (rte)
 * 	Parameters:                 - what: config or rte
 * 								- folder: the project folder, every .arxml in it is loaded
 * 								- packagePath: the package with the ECU's module configurations, e.g. /SensorEcu_Bsw
 * 								- out: where the headers go (created if missing)
 * 								- io: file access
 * 	Returns:                    - CliResult: the written files, or why nothing was written (exit code 1)
 * 	Preconditions:              - None
 * 	Side effects:               Writes the headers through io.writeFile, only when there's no issue at all
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
function generateForPackage(what: 'config' | 'rte', folder: string, packagePath: string, out: string, io: CliIo): CliResult
{
	try
	{
		const inputs = io.listArxml(folder).map((path) => ({ name: path, text: io.readFile(path) }));

		if (inputs.length === 0)
		{
			return { exitCode: 1, output: `error: ${folder} has no .arxml files, there's no model to generate from.` };
		}

		const result = ((what === 'config') ? generateConfig : generateRte)(inputs, packagePath, VERSION);

		if (result.issues.length > 0)
		{
			const lines = result.issues.map((issue) => `${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);

			return { exitCode: 1, output: ['error: nothing was generated, fix these first:', ...lines].join('\n') };
		}

		for (const file of result.files)
		{
			io.writeFile(join(out, file.name), file.text);
		}

		const kind = (what === 'config') ? 'configuration files' : 'RTE files';

		return { exitCode: 0, output: `Generated ${result.files.length} ${kind} of ${packagePath} in ${out}: ${result.files.map((file) => file.name).join(', ')}` };
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${messageOf(error)}` };
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to write one ECU's build folder (generated files, the runtime and a
 * 								Makefile), and with make also to build it into the ECU's executable
 * 	Parameters:                 - folder: the project folder, every .arxml in it is loaded
 * 								- packagePath: the package with the ECU's module configurations, e.g. /SensorEcu_Bsw
 * 								- src: the application folder, one <Swc>.c per SWC type on the ECU
 * 								- out: the build folder (created if missing)
 * 								- make: run make in out afterwards (vgt build) or not (vgt generate build)
 * 								- io: file access and running make
 * 	Returns:                    - CliResult: what was written and built, or why not (exit code 1)
 * 	Preconditions:              - None
 * 	Side effects:               Writes the files through io.writeFile, only when there's no issue at all; runs make
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
function buildFolder(folder: string, packagePath: string, src: string, out: string, make: boolean, io: CliIo): CliResult
{
	try
	{
		const inputs = io.listArxml(folder).map((path) => ({ name: path, text: io.readFile(path) }));

		if (inputs.length === 0)
		{
			return { exitCode: 1, output: `error: ${folder} has no .arxml files, there's no model to generate from.` };
		}

		/*the Makefile reaches the application from its own folder, with the slashes make and gcc take on every OS*/
		const result = generateBuild(inputs, packagePath, relative(out, src).split(sep).join('/') || '.', VERSION);

		if (result.issues.length > 0)
		{
			const lines = result.issues.map((issue) => `${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);

			return { exitCode: 1, output: ['error: nothing was generated, fix these first:', ...lines].join('\n') };
		}

		/*the RTE calls each SWC's runnables by name, so each SWC on the ECU needs its source file*/
		const missing = result.applications.filter((swc) => !canRead(io, join(src, `${swc}.c`)));

		if (missing.length > 0)
		{
			return { exitCode: 1, output: `error: ${result.ecu} runs ${missing.join(', ')}, so its runnables are expected in ${missing.map((swc) => join(src, `${swc}.c`)).join(', ')}, and that's missing. Write them against the contract headers ("vgt generate contract"), one <Swc>.c per SWC type in --src.` };
		}

		for (const file of result.files)
		{
			io.writeFile(join(out, file.name), file.text);
		}

		const generated = `Generated the build folder of ${result.ecu} in ${out}: ${result.files.length} files (gen/, bsw/, rte/, runtime/, Makefile)`;

		if (!make)
		{
			return { exitCode: 0, output: `${generated}. Build it with "make -C ${out}", or with "vgt build" and the same arguments.` };
		}

		return runMake(out, result.ecu, generated, io);
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${messageOf(error)}` };
	}
}


/*runs GNU make in the build folder: "make", or "mingw32-make" as a plain MinGW install calls it*/
function runMake(out: string, ecu: string, generated: string, io: CliIo): CliResult
{
	const first = io.runProgram('make', ['-C', out]);
	const made = first.missing ? io.runProgram('mingw32-make', ['-C', out]) : first;

	if (made.missing)
	{
		return { exitCode: 1, output: `${generated}\nerror: there's no "make" (or "mingw32-make") on the PATH to build it with. Install GNU make next to gcc (on Windows it comes with MSYS2 or WinLibs MinGW, elsewhere e.g. "apt install make"), then run vgt build again.` };
	}

	if (made.status !== 0)
	{
		return { exitCode: 1, output: [generated, made.output.trimEnd(), `error: make failed in ${out}, see its output above.`].filter((line) => line !== '').join('\n') };
	}

	return { exitCode: 0, output: [generated, made.output.trimEnd(), `Built ${join(out, ecu)}.`].filter((line) => line !== '').join('\n') };
}


/*true when io can read the file*/
function canRead(io: CliIo, path: string): boolean
{
	try
	{
		io.readFile(path);
		return true;
	}

	catch
	{
		return false;
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to write one ECU's extract: the ECU_EXTRACT (.arxml) or the readable view (.txt)
 * 	Parameters:                 - folder: the project folder, every .arxml in it is loaded
 * 								- ecuPath: the ECU-INSTANCE, out: the file, its extension picks what's written
 * 								- io: file access
 * 	Returns:                    - CliResult: the written file, or why nothing was written (exit code 1)
 * 	Preconditions:              - None
 * 	Side effects:               Writes the file through io.writeFile, only when there's no issue at all
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
function extract(folder: string, ecuPath: string, out: string, io: CliIo): CliResult
{
	const arxml = out.toLowerCase().endsWith('.arxml');

	if (!arxml && !out.toLowerCase().endsWith('.txt'))
	{
		return { exitCode: 1, output: `error: ${out} has to end in .arxml (the ECU_EXTRACT, TPS_SystemTemplate chapter 14) or .txt (a readable view of the same content).` };
	}

	const xsdPath = arxml ? io.findSchema(io.schemaDir) : undefined;

	if (arxml && (xsdPath === undefined))
	{
		return { exitCode: 1, output: 'error: the R22-11 schema isn\'t cached yet. Run "vgt schema fetch" first (once, about 9 MB from autosar.org). Writing ARXML needs it to put elements in the order AUTOSAR requires.' };
	}

	try
	{
		const inputs = io.listArxml(folder).map((path) => ({ name: path, text: io.readFile(path) }));

		if (inputs.length === 0)
		{
			return { exitCode: 1, output: `error: ${folder} has no .arxml files, there's no model to extract from.` };
		}

		const result = (xsdPath === undefined)
			? generateEcuView(inputs, ecuPath, VERSION)
			: generateEcuExtract(inputs, ecuPath, io.loadSchemaIndex(xsdPath), io.loadSubtypes(xsdPath), VERSION);

		if (result.issues.length > 0)
		{
			const lines = result.issues.map((issue) => `${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);

			return { exitCode: 1, output: ['error: nothing was written, fix these first:', ...lines].join('\n') };
		}

		io.writeFile(out, result.text);
		return { exitCode: 0, output: `Wrote the ${arxml ? 'ECU_EXTRACT' : 'view'} of ${ecuPath} to ${out}` };
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${messageOf(error)}` };
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to write the bus description the simulator reads (vgt-sim)
 * 	Parameters:                 - folder: the project folder, every .arxml in it is loaded
 * 								- out: the .json file
 * 								- io: file access
 * 	Returns:                    - CliResult: the written file, or why nothing was written (exit code 1)
 * 	Preconditions:              - None
 * 	Side effects:               Writes the file through io.writeFile, only when there's no issue at all
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
function exportBus(folder: string, out: string, io: CliIo): CliResult
{
	if (!out.toLowerCase().endsWith('.json'))
	{
		return { exitCode: 1, output: `error: ${out} has to end in .json, the bus description is JSON so the Python simulator can read it without parsing ARXML.` };
	}

	try
	{
		const inputs = io.listArxml(folder).map((path) => ({ name: path, text: io.readFile(path) }));

		if (inputs.length === 0)
		{
			return { exitCode: 1, output: `error: ${folder} has no .arxml files, there's no system to describe.` };
		}

		const result = generateBusDescription(inputs, VERSION);

		if (result.issues.length > 0)
		{
			const lines = result.issues.map((issue) => `${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);

			return { exitCode: 1, output: ['error: nothing was written, fix these first:', ...lines].join('\n') };
		}

		io.writeFile(out, result.text);
		return { exitCode: 0, output: `Wrote the bus description to ${out}; run it with "vgt-sim run ${out}"` };
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${messageOf(error)}` };
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to print a folder's model as a tree, the same one the app shows
 * 	Parameters:                 - folder: the project folder, every .arxml in it is loaded
 * 								- io: file access
 * 	Returns:                    - CliResult: one "name  [TAG]" line per element, indented by depth, or why not (exit code 1)
 * 	Preconditions:              - None
 * 	Side effects:               Only what io does
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
function tree(folder: string, io: CliIo): CliResult
{
	try
	{
		const inputs = io.listArxml(folder).map((path) => ({ name: path, text: io.readFile(path) }));

		if (inputs.length === 0)
		{
			return { exitCode: 1, output: `error: ${folder} has no .arxml files, there's no model to show.` };
		}

		const { model } = loadModel(inputs);
		const lines: string[] = [];

		/*depth first, so every element sits right under the one that contains it*/
		const print = (nodes: readonly ModelTreeNode[], depth: number): void =>
		{
			for (const node of nodes)
			{
				lines.push(`${'  '.repeat(depth)}${node.name}  [${node.kind}]`);
				print(node.children, depth + 1);
			}
		};

		print(readModelTree(model), 0);

		/*a file that didn't load isn't in the tree, say so instead of leaving it out quietly*/
		const missing = inputs.length - model.files.length;

		if (missing > 0)
		{
			lines.push(`note: ${missing} file${(missing === 1) ? '' : 's'} couldn't be loaded and ${(missing === 1) ? 'isn\'t' : 'aren\'t'} shown, "vgt check" tells you why.`);
		}

		return { exitCode: 0, output: lines.join('\n') };
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${messageOf(error)}` };
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to print the RTE APIs one SWC's code may call, the same list the
 * 								VS Code extension completes
 * 	Parameters:                 - folder: the project folder, every .arxml in it is loaded
 * 								- swc: the SWC type's short name
 * 								- io: file access
 * 	Returns:                    - CliResult: one prototype per line, or why not (exit code 1)
 * 	Preconditions:              - None
 * 	Side effects:               Only what io does
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
function rteApis(folder: string, swc: string, io: CliIo): CliResult
{
	try
	{
		const inputs = io.listArxml(folder).map((path) => ({ name: path, text: io.readFile(path) }));

		if (inputs.length === 0)
		{
			return { exitCode: 1, output: `error: ${folder} has no .arxml files, there's no model to read the APIs from.` };
		}

		const result = readRteApis(inputs, swc);

		if (result.issues.length > 0)
		{
			const lines = result.issues.map((issue) => `${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);

			return { exitCode: 1, output: ['error: the APIs can\'t be read, fix these first:', ...lines].join('\n') };
		}

		if (result.apis.length === 0)
		{
			return { exitCode: 0, output: `${swc} has no RTE API: none of its runnables sends or receives data ("vgt runnable add ... --sends/--receives").` };
		}

		return { exitCode: 0, output: result.apis.map((api) => api.prototype).join('\n') };
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${messageOf(error)}` };
	}
}


/*the text of whatever was thrown*/
function messageOf(error: unknown): string
{
	return (error instanceof Error) ? error.message : String(error);
}
