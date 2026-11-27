/***************************************************************************************************
 * @file:           vite.config.ts
 * @brief:          Builds the app's window (React) into dist/renderer, loaded from a file, no dev server
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:27 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { defineConfig } from 'vite';


/******************* Config *******************/

/*relative asset paths, the window loads index.html straight from disk*/
export default defineConfig({
	root: 'src/renderer',
	base: './',
	build: { outDir: '../../dist/renderer', emptyOutDir: true },
});
