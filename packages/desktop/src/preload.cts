/***************************************************************************************************
 * @file:           preload.cts
 * @brief:          Gives the window its only calls into the app (CommonJS, a sandboxed preload can't be ESM)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     09:13 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

/*a sandboxed preload has to be CommonJS, and with verbatimModuleSyntax a .cts file can only import this way*/
// eslint-disable-next-line @typescript-eslint/no-require-imports
import electron = require('electron');


/******************* Bridge *******************/

/*window.vgt in the page, typed in renderer/vgt.d.ts*/
electron.contextBridge.exposeInMainWorld('vgt', {
	currentProject: () => electron.ipcRenderer.invoke('project:current'),
	openFolder: () => electron.ipcRenderer.invoke('project:open'),
	editProject: (file: string, action: unknown) => electron.ipcRenderer.invoke('project:edit', file, action),
	checkEdit: (file: string, action: unknown) => electron.ipcRenderer.invoke('project:check', file, action),
	generate: (packagePath: string, make: boolean) => electron.ipcRenderer.invoke('project:generate', packagePath, make),
	generateContract: () => electron.ipcRenderer.invoke('project:generateContract'),
	exportBus: () => electron.ipcRenderer.invoke('project:exportBus'),
	simSetup: () => electron.ipcRenderer.invoke('sim:setup'),
	simPanel: () => electron.ipcRenderer.invoke('sim:panel'),
	startSimulation: (roles: unknown) => electron.ipcRenderer.invoke('sim:start', roles),
	stopSimulation: () => electron.ipcRenderer.invoke('sim:stop'),
	setSignal: (signal: string, value: number) => electron.ipcRenderer.invoke('sim:set', signal, value),
	record: () => electron.ipcRenderer.invoke('sim:record'),
	stopRecording: () => electron.ipcRenderer.invoke('sim:stopRecording'),
	replay: () => electron.ipcRenderer.invoke('sim:replay'),

	/*the page gets the messages only, never the IPC event (it would reach the sender object)*/
	onSimMessages: (callback: (messages: unknown[]) => void) =>
	{
		const listener = (_event: unknown, messages: unknown[]): void => callback(messages);
		electron.ipcRenderer.on('sim:messages', listener);
		return () => { electron.ipcRenderer.removeListener('sim:messages', listener); };
	},
});
