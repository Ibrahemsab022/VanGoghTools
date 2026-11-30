/***************************************************************************************************
 * @file:           smoke.cjs
 * @brief:          Runs inside VS Code: Rte_ completion and hover on InteriorLight.c, and the four commands
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     01:06 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vscode = require('vscode');


/******************* Tests *******************/

/*VS Code calls run() once the window is up; a throw fails the run*/
exports.run = async () =>
{
	const folder = vscode.workspace.workspaceFolders[0].uri.fsPath;
	const document = await vscode.workspace.openTextDocument(join(folder, 'src', 'InteriorLight.c'));
	await vscode.window.showTextDocument(document);
	await vscode.extensions.getExtension('vangoghtools.vangoghtools-vscode').activate();

	/*[SWS_Rte_01274] right after "Rte_" of the first call: exactly the APIs gen/Rte_InteriorLight.h maps*/
	const at = document.getText().indexOf('Rte_Read_DoorsIn_FrontLeft(');
	const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', document.uri, document.positionAt(at + 4));
	const offered = list.items.filter((item) => item.kind === vscode.CompletionItemKind.Function).map((item) => ((typeof item.label === 'string') ? item.label : item.label.label));
	const header = readFileSync(join(folder, 'gen', 'Rte_InteriorLight.h'), 'utf8');
	const defined = [...header.matchAll(/^#define (Rte_(?:Read|Write)_\w+) /gm)].map((match) => match[1]);

	assert.deepEqual(offered.sort(), defined.sort());

	/*the hover is the header's doc block, with the spec ID of the by-reference parameter*/
	const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', document.uri, document.positionAt(at + 8));
	const text = hovers.flatMap((hover) => hover.contents.map((content) => ((typeof content === 'string') ? content : content.value))).join('\n');

	assert.match(text, /read the last received FrontLeft from port DoorsIn/);
	assert.match(text, /\[SWS_Rte_01019\]/);

	/*the signature right after the opening parenthesis*/
	const help = await vscode.commands.executeCommand('vscode.executeSignatureHelpProvider', document.uri, document.positionAt(at + 'Rte_Read_DoorsIn_FrontLeft('.length), '(');

	assert.equal(help?.signatures[0]?.label, 'Std_ReturnType Rte_Read_DoorsIn_FrontLeft(DoorState_T *Copy_pData)');

	const commands = await vscode.commands.getCommands(true);

	for (const id of ['vangoghtools.generate', 'vangoghtools.build', 'vangoghtools.run', 'vangoghtools.test'])
	{
		assert.ok(commands.includes(id), `${id} isn't registered`);
	}

	/*a command that needs no pick: Test opens its terminal in the project folder*/
	await vscode.commands.executeCommand('vangoghtools.test');
	const terminal = vscode.window.terminals.find((item) => item.name === 'VanGoghTools: Test');

	assert.ok(terminal !== undefined, 'VanGoghTools: Test opened no terminal');
	assert.equal(terminal.creationOptions.cwd, folder);
	terminal.dispose();

	console.log('VS Code smoke test: completion, hover, signature help, the four commands and a Test terminal OK');
};
