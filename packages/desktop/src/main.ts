/***************************************************************************************************
 * @file:           main.ts
 * @brief:          The app's main process: the window, the --project argument and opening a folder
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:36 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { join, resolve } from 'node:path';

import { app, BrowserWindow, dialog, ipcMain } from 'electron';

import { loadProject } from './project.js';
import type { Project } from './project.js';


/******************* Globals *******************/

/*the project the window shows, null until one is opened*/
let current: Project | null = null;


/******************* Functions *******************/

/**
 * 	Description:                This Function is used to open the folder given as "--project <folder>", if there is one
 * 	Parameters:                 - argv: the process arguments
 * 	Returns:                    - Project | null: the loaded project, or null without the argument
 * 	Preconditions:              - None
 * 	Side effects:               Reads the folder
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function projectFromArgs(argv: readonly string[]): Project | null
{
	const at = argv.indexOf('--project');
	const folder = (at >= 0) ? argv[at + 1] : undefined;

	return (folder === undefined) ? null : loadProject(resolve(folder));
}


/**
 * 	Description:                This Function is used to create the main window, locked down: no Node in the page
 * 	Parameters:                 None
 * 	Returns:                    - Promise<void>: resolves when the page has loaded
 * 	Preconditions:              - The app is ready
 * 	Side effects:               Opens a window
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch.
 */
async function createWindow(): Promise<void>
{
	const window = new BrowserWindow({
		width: 1200,
		height: 800,
		title: 'VanGoghTools',
		webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
	});

	await window.loadFile(join(import.meta.dirname, 'renderer', 'index.html'));
}


/******************* Main *******************/

/*the page only gets these two calls (preload.cts), everything else stays in this process*/
ipcMain.handle('project:current', () => current);

ipcMain.handle('project:open', async (event) =>
{
	const window = BrowserWindow.fromWebContents(event.sender);
	const options = { title: 'Open a project folder', properties: ['openDirectory' as const] };
	const result = (window === null) ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
	const folder = result.filePaths[0];

	if (result.canceled || (folder === undefined))
	{
		return null;
	}

	current = loadProject(folder);
	return current;
});

current = projectFromArgs(process.argv);

/*no top-level await here: Playwright's test loader holds the ready event back until it's attached, and an awaited
  whenReady() keeps the ESM main from ever finishing loading, so the test would wait forever*/
void app.whenReady().then(createWindow);

/*closing the last window ends the app, except on macOS where apps stay open in the dock*/
app.on('window-all-closed', () =>
{
	if (process.platform !== 'darwin')
	{
		app.quit();
	}
});

app.on('activate', () =>
{
	if (BrowserWindow.getAllWindows().length === 0)
	{
		void createWindow();
	}
});
