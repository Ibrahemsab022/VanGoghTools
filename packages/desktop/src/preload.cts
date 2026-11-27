/***************************************************************************************************
 * @file:           preload.cts
 * @brief:          Gives the window its only two calls into the app (CommonJS, a sandboxed preload can't be ESM)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:36 PM, Friday, November 27, 2026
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
});
