/***************************************************************************************************
 * @file:           extension.cts
 * @brief:          The VS Code extension: Rte_ completion, hover and signature help, and Generate/Build/Run/Test
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     12:59 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

/*VS Code loads extensions as CommonJS, and with verbatimModuleSyntax a .cts file can only import this way*/
// eslint-disable-next-line @typescript-eslint/no-require-imports
import vscode = require('vscode');
// eslint-disable-next-line @typescript-eslint/no-require-imports
import fs = require('node:fs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
import path = require('node:path');

import type { RteApiInfo } from '@vangoghtools/core';


/******************* Types *******************/

/*the ESM modules, loaded once on activation (the core is ESM, so they can't be required)*/
type Apis = typeof import('./apis.js');
type Commands = typeof import('./commands.js');


/******************* Globals *******************/

/*each warning once per session, so typing doesn't repeat it on every key*/
const warned = new Set<string>();


/******************* Helpers *******************/

/*the APIs of the SWC a document implements, [] for any other file; a model problem is shown once*/
function apisOf(apis: Apis, document: vscode.TextDocument): RteApiInfo[]
{
	const file = apis.swcOfFile(document.uri.fsPath);

	if (file === null)
	{
		return [];
	}

	let message: string | undefined;
	let found: RteApiInfo[] = [];

	try
	{
		const result = apis.apisFor(file.folder, file.swc);
		const issue = result.issues[0];
		found = result.apis;
		message = (issue === undefined) ? undefined : `VanGoghTools can't list the Rte APIs of ${file.swc} until the model is fixed: ${issue.file}:${issue.line}:${issue.column}: ${issue.message}`;
	}

	catch (error)
	{
		message = `VanGoghTools: ${(error as Error).message}`;
	}

	if ((message !== undefined) && !warned.has(message))
	{
		warned.add(message);
		void vscode.window.showWarningMessage(message);
	}

	return found;
}

/*the doc block of one API as Markdown: the prototype, then one line per field*/
function docOf(api: RteApiInfo): vscode.MarkdownString
{
	return new vscode.MarkdownString().appendCodeblock(api.prototype + ';', 'c').appendMarkdown(api.doc.map((line) => line.replace(/^([^:]+):\s+/, '**$1:** ')).join('  \n'));
}

/*the project folder to work in: the one with .arxml files around the open file, else a workspace folder with them*/
async function projectFolder(): Promise<string | undefined>
{
	const open = vscode.window.activeTextEditor?.document.uri;
	const near = (open?.scheme === 'file') ? [path.dirname(open.fsPath), path.dirname(path.dirname(open.fsPath))] : [];
	const roots = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
	const hasModel = (folder: string): boolean => fs.existsSync(folder) && fs.readdirSync(folder).some((name) => name.toLowerCase().endsWith('.arxml'));
	const nearby = near.find(hasModel);

	if (nearby !== undefined)
	{
		return nearby;
	}

	const candidates = roots.filter(hasModel);

	if (candidates.length === 0)
	{
		void vscode.window.showErrorMessage('VanGoghTools: no project folder found. Open a folder with the .arxml files of your model (e.g. examples/interior-light), or a file inside it.');
		return undefined;
	}

	return (candidates.length === 1) ? candidates[0] : vscode.window.showQuickPick(candidates, { placeHolder: 'Which project?' });
}

/*runs lines one after the other in a terminal opened in the project folder, so the student sees each vgt command*/
function runInTerminal(name: string, folder: string, lines: readonly string[]): void
{
	const terminal = vscode.window.createTerminal({ name, cwd: folder });
	terminal.show();

	for (const line of lines)
	{
		terminal.sendText(line);
	}
}

/*the ECU packages to generate or build: all of them, or the one picked*/
async function pickPackages(commands: Commands, folder: string): Promise<{ path: string; ecu: string }[] | undefined>
{
	const found = commands.ecuPackages(folder);

	if (!Array.isArray(found))
	{
		void vscode.window.showErrorMessage(`VanGoghTools: ${found.message}`);
		return undefined;
	}

	if (found.length === 1)
	{
		return found;
	}

	const all = 'All ECUs';
	const picked = await vscode.window.showQuickPick([all, ...found.map((pkg) => pkg.path)], { placeHolder: 'Which ECU package?' });

	return (picked === undefined) ? undefined : found.filter((pkg) => (picked === all) || (pkg.path === picked));
}

/*how to start vgt, from the setting (vgt isn't on npm, in the repo it's "node packages/cli/dist/main.js")*/
function vgtCommand(): string
{
	return vscode.workspace.getConfiguration('vangoghtools').get<string>('vgt', 'vgt');
}

/*a command that explains any failure instead of failing quietly*/
function command(id: string, body: () => Promise<void>): vscode.Disposable
{
	return vscode.commands.registerCommand(id, async () =>
	{
		try
		{
			await body();
		}

		catch (error)
		{
			void vscode.window.showErrorMessage(`VanGoghTools: ${(error as Error).message}`);
		}
	});
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to start the extension: the Rte_ providers for C files and the commands
 * 	Parameters:                 - context: what VS Code gives an extension, the registrations go into its subscriptions
 * 	Returns:                    - Promise of void
 * 	Preconditions:              - None
 * 	Side effects:               Registers providers and commands
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch.
 */
async function activate(context: vscode.ExtensionContext): Promise<void>
{
	const apis: Apis = await import('./apis.js');
	const commands: Commands = await import('./commands.js');
	const selector: vscode.DocumentSelector = { language: 'c', scheme: 'file' };

	context.subscriptions.push(
		/*[SWS_Rte_01274] the names this SWC's code calls, the same ones its Rte_<Swc>.h maps*/
		vscode.languages.registerCompletionItemProvider(selector, {
			provideCompletionItems: (document) => apisOf(apis, document).map((api) =>
			{
				const item = new vscode.CompletionItem(api.name, vscode.CompletionItemKind.Function);
				item.detail = api.prototype;
				item.documentation = docOf(api);
				item.insertText = new vscode.SnippetString(`${api.name}($1)`);
				return item;
			}),
		}, '_'),

		vscode.languages.registerHoverProvider(selector, {
			provideHover: (document, position) =>
			{
				const range = document.getWordRangeAtPosition(position, /Rte_\w+/);
				const api = (range === undefined) ? undefined : apisOf(apis, document).find((item) => item.name === document.getText(range));

				return (api === undefined) ? undefined : new vscode.Hover(docOf(api), range);
			},
		}),

		vscode.languages.registerSignatureHelpProvider(selector, {
			provideSignatureHelp: (document, position) =>
			{
				/*the call the cursor is in, on this line: Rte_Read_DoorsIn_FrontLeft(|*/
				const name = /(Rte_\w+)\s*\([^()]*$/.exec(document.lineAt(position.line).text.slice(0, position.character))?.[1];
				const api = apisOf(apis, document).find((item) => item.name === name);

				if (api === undefined)
				{
					return undefined;
				}

				const signature = new vscode.SignatureInformation(api.prototype, docOf(api));
				signature.parameters = [new vscode.ParameterInformation(/\(([^)]*)\)/.exec(api.prototype)?.[1] ?? '')];

				const help = new vscode.SignatureHelp();
				help.signatures = [signature];
				return help;
			},
		}, '('),

		command('vangoghtools.generate', async () =>
		{
			const folder = await projectFolder();
			const packages = (folder === undefined) ? undefined : await pickPackages(commands, folder);

			if ((folder !== undefined) && (packages !== undefined))
			{
				runInTerminal('VanGoghTools: Generate', folder, commands.generateLines(vgtCommand(), packages));
			}
		}),

		command('vangoghtools.build', async () =>
		{
			const folder = await projectFolder();
			const packages = (folder === undefined) ? undefined : await pickPackages(commands, folder);

			if ((folder !== undefined) && (packages !== undefined))
			{
				runInTerminal('VanGoghTools: Build', folder, commands.buildLines(vgtCommand(), packages));
			}
		}),

		command('vangoghtools.run', async () =>
		{
			const folder = await projectFolder();
			const plan = (folder === undefined) ? undefined : commands.runPlan(folder);

			if ((plan !== undefined) && !Array.isArray(plan))
			{
				void vscode.window.showErrorMessage(`VanGoghTools: ${plan.message}`);
				return;
			}

			for (const run of plan ?? [])
			{
				runInTerminal(run.name, folder ?? '', [run.line]);
			}
		}),

		command('vangoghtools.test', async () =>
		{
			const folder = await projectFolder();

			if (folder !== undefined)
			{
				runInTerminal('VanGoghTools: Test', folder, [commands.testLine(folder)]);
			}
		}),
	);
}


/**
 * 	Description:                This Function is used to stop the extension; the subscriptions are disposed by VS Code
 * 	Parameters:                 - None
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function deactivate(): void
{
	warned.clear();
}


/*VS Code finds these two on the module, CommonJS style*/
export = { activate, deactivate };
