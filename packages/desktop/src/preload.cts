/***************************************************************************************************
 * @file:           preload.cts
 * @brief:          Gives the window its only two calls into the app (CommonJS, a sandboxed preload can't be ESM)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     06:08 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

/*CommonJS, a sandboxed preload can't be an ES module*/
import electron = require('electron');


/******************* Bridge *******************/

/*window.vgt in the page, typed in renderer/vgt.d.ts*/
electron.contextBridge.exposeInMainWorld('vgt', {
	currentProject: () => electron.ipcRenderer.invoke('project:current'),
	openFolder: () => electron.ipcRenderer.invoke('project:open'),
});
