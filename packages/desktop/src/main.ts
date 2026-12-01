/***************************************************************************************************
 * @file:           main.ts
 * @brief:          The app's main process: the window, the --project argument, opening a folder, design edits and the simulation
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     06:51 PM, Tuesday, December 1, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';

import { app, BrowserWindow, dialog, ipcMain, nativeTheme } from 'electron';
import type { WebContents } from 'electron';

import { listBusEcus } from '@vangoghtools/core';
import type { AuthorAction, ProgramResult } from '@vangoghtools/core';

import { exportBus, generateContractHeaders, generateProject } from './config.js';
import type { GenerateResult } from './config.js';
import { editProject } from './design.js';
import type { EditResult } from './design.js';
import { loadPanel } from './panel.js';
import { loadProject } from './project.js';
import type { Project } from './project.js';
import { Simulation, simulatorCommand } from './simulation.js';
import type { EcuRole, SimMessage } from './simulation.js';


/******************* Globals *******************/

/*the project the window shows, null until one is opened*/
let current: Project | null = null;

/*the running simulation, and the page its messages go to*/
let simulation: Simulation | null = null;
let page: WebContents | null = null;

/*serve's lines go to the page in batches: at 100+ frames a second one IPC message each would be wasteful*/
const BATCH_MS = 50;
let pending: SimMessage[] = [];
let flush: ReturnType<typeof setTimeout> | null = null;

/*the ECUs that were off when the simulation started, a replay plays their frames*/
let replaySources: string[] = [];


/******************* Functions *******************/

/**
 * 	Description:                This Function is used to run a program (make) without blocking the window, like the CLI's runProgram
 * 	Parameters:                 - command: the program, found on the PATH
 * 								- args: its arguments
 * 	Returns:                    - ProgramResult: exit status and stdout + stderr, or missing when it isn't on the PATH
 * 	Preconditions:              - None
 * 	Side effects:               Starts the program
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch (returns a Promise).
 */
function runProgram(command: string, args: readonly string[]): Promise<ProgramResult>
{
	return new Promise((done) =>
	{
		const child = spawn(command, args);
		let output = '';

		child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });
		child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });
		child.on('error', (error: NodeJS.ErrnoException) => done({ status: null, output: error.message, missing: error.code === 'ENOENT' }));
		child.on('close', (status) => done({ status, output, missing: false }));
	});
}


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
 * 	Description:                This Function is used to pass one of serve's lines on to the page, with the others of the next 50 ms
 * 	Parameters:                 - message: the line
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Sends 'sim:messages' to the page that started the simulation
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function queueMessage(message: SimMessage): void
{
	pending.push(message);

	flush ??= setTimeout(() =>
	{
		flush = null;

		if ((page !== null) && !page.isDestroyed())
		{
			page.send('sim:messages', pending);
		}

		pending = [];
	}, BATCH_MS);
}


/**
 * 	Description:                This Function is used to stop the simulation, if one runs
 * 	Parameters:                 - None
 * 	Returns:                    - Promise<void>: once its processes have ended
 * 	Preconditions:              - None
 * 	Side effects:               Kills serve and the ECUs it started
 * 	Post Conditions:            No simulation runs
 * 	Synch/Asynch:               Asynch.
 */
async function stopSimulation(): Promise<void>
{
	const running = simulation;
	simulation = null;

	if (running !== null)
	{
		await running.stop();
	}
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
	/*no OS title bar on Windows and macOS: the page's own bar (logo, tabs) takes its place, the OS keeps drawing minimize/maximize/close
	  over its end; the colours match the bar's in app.css, light or dark like the OS. Linux keeps its own title bar: with it hidden,
	  maximize misbehaves under some window managers (WSLg snaps the window to the side and it stops responding)*/
	const overlay = (): Electron.TitleBarOverlay => (nativeTheme.shouldUseDarkColors ? { color: '#0f1115', symbolColor: '#e5e7eb', height: 44 } : { color: '#e9ecf1', symbolColor: '#1a1d23', height: 44 });

	const window = new BrowserWindow({
		width: 1200,
		height: 800,
		title: 'VanGoghTools',
		icon: join(import.meta.dirname, '..', 'assets', 'logo.png'),
		...((process.platform === 'linux') ? {} : { titleBarStyle: 'hidden' }),
		...((process.platform === 'win32') ? { titleBarOverlay: overlay() } : {}),
		webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
	});

	/*the OS switched between light and dark while the app runs*/
	const follow = (): void =>
	{
		if (process.platform === 'win32')
		{
			window.setTitleBarOverlay(overlay());
		}
	};

	nativeTheme.on('updated', follow);
	window.on('closed', () => nativeTheme.off('updated', follow));

	await window.loadFile(join(import.meta.dirname, 'renderer', 'index.html'));
}


/******************* Main *******************/

/*the page only gets these calls (preload.cts), everything else stays in this process: paths and executables never come from the page*/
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

	/*the simulation belongs to the project it was started for*/
	await stopSimulation();
	current = loadProject(folder);
	return current;
});

/*one Design-tab edit, like the matching vgt command; the page names a bare file name only, editProject checks it,
  and the project comes back reloaded so the tree, problems and lists show the change*/
ipcMain.handle('project:edit', (_event, file: string, action: AuthorAction): { result: EditResult; project: Project | null } =>
{
	if ((current === null) || (current.kind !== 'loaded'))
	{
		return { result: { ok: false, message: 'Open a project folder first.', issues: [] }, project: current };
	}

	const result = editProject(current.folder, file, action);

	if (result.ok)
	{
		current = loadProject(current.folder);
	}

	return { result, project: current };
});

/*the Configuration tab's live check: the same edit as project:edit, run without writing, so the core's message shows while typing*/
ipcMain.handle('project:check', (_event, file: string, action: AuthorAction): EditResult =>
	(((current === null) || (current.kind !== 'loaded')) ? { ok: false, message: 'Open a project folder first.', issues: [] } : editProject(current.folder, file, action, false)));

/*vgt generate contract/config/rte/build for one ECU package in the example layout, with make afterwards when asked
  (vgt build); the project comes back reloaded*/
ipcMain.handle('project:generate', async (_event, packagePath: string, make: boolean): Promise<{ result: GenerateResult; project: Project | null }> =>
{
	if ((current === null) || (current.kind !== 'loaded'))
	{
		return { result: { ok: false, lines: ['Open a project folder first.'], issues: [] }, project: current };
	}

	const { folder } = current;
	const result = await generateProject(folder, packagePath, make ? runProgram : undefined);

	current = loadProject(folder);
	return { result, project: current };
});

/*vgt generate contract . --out gen, from the Design tab: the headers the application code compiles against*/
ipcMain.handle('project:generateContract', (): GenerateResult =>
	(((current === null) || (current.kind !== 'loaded')) ? { ok: false, lines: ['Open a project folder first.'], issues: [] } : generateContractHeaders(current.folder)));

/*vgt export bus . --out sim/bus.json, what the Simulation tab runs on*/
ipcMain.handle('project:exportBus', (): GenerateResult =>
	(((current === null) || (current.kind !== 'loaded')) ? { ok: false, lines: ['Open a project folder first.'], issues: [] } : exportBus(current.folder)));

ipcMain.handle('sim:setup', () => ((current === null) ? null : listBusEcus(current.folder)));

ipcMain.handle('sim:panel', () => ((current === null) ? null : loadPanel(current.folder)));

/*ECUs the page names but the bus doesn't have are left out, the executables come from listBusEcus*/
ipcMain.handle('sim:start', async (event, roles: Record<string, EcuRole>) =>
{
	await stopSimulation();
	const setup = (current === null) ? null : listBusEcus(current.folder);

	if ((current === null) || (setup?.kind !== 'ready'))
	{
		return { ok: false, message: (setup?.kind === 'missing') ? setup.message : 'Open a project first.' };
	}

	const ecus = setup.ecus.map((ecu) => ({ ...ecu, role: roles[ecu.name] ?? 'off' }));
	page = event.sender;
	pending = [];

	try
	{
		/*dist/ is in packages/desktop, the repo is two folders up from the package*/
		simulation = await Simulation.start(current.folder, ecus, queueMessage, simulatorCommand(resolve(import.meta.dirname, '..', '..', '..'), process.platform));
		replaySources = ecus.filter((ecu) => ecu.role === 'off').map((ecu) => ecu.name);
		return { ok: true, message: '' };
	}

	catch (error)
	{
		return { ok: false, message: (error as Error).message };
	}
});

ipcMain.handle('sim:stop', () => stopSimulation());

ipcMain.handle('sim:set', (_event, signal: string, value: number) => simulation?.request({ cmd: 'set', signal, value }));

ipcMain.handle('sim:record', async (event) =>
{
	const window = BrowserWindow.fromWebContents(event.sender);
	const options = { title: 'Record the bus to a log', defaultPath: join(current?.folder ?? '', 'sim', 'drive.log'), filters: [{ name: 'candump log', extensions: ['log'] }] };
	const result = (window === null) ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(window, options);

	if (result.canceled || (result.filePath === '') || (simulation === null))
	{
		return null;
	}

	simulation.request({ cmd: 'record', file: result.filePath });
	return result.filePath;
});

ipcMain.handle('sim:stopRecording', () => simulation?.request({ cmd: 'stop' }));

/*only the frames of the ECUs that are off are played back, the running and simulated ones send their own*/
ipcMain.handle('sim:replay', async (event) =>
{
	const window = BrowserWindow.fromWebContents(event.sender);
	const options = { title: 'Replay a log', defaultPath: join(current?.folder ?? '', 'sim'), properties: ['openFile' as const], filters: [{ name: 'candump log', extensions: ['log'] }] };
	const result = (window === null) ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
	const file = result.filePaths[0];

	if (result.canceled || (file === undefined) || (simulation === null))
	{
		return null;
	}

	simulation.request({ cmd: 'replay', file, from: replaySources });
	return file;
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

/*every way of quitting comes here; stop() kills the processes right away, quitting doesn't have to wait for them*/
app.on('before-quit', () =>
{
	void stopSimulation();
});

app.on('activate', () =>
{
	if (BrowserWindow.getAllWindows().length === 0)
	{
		void createWindow();
	}
});
