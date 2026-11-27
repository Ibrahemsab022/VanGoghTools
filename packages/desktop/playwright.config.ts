/***************************************************************************************************
 * @file:           playwright.config.ts
 * @brief:          UI tests of the desktop app: they start the real Electron app on the examples
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:27 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { defineConfig } from '@playwright/test';


/******************* Config *******************/

/*named *.e2e.ts so vitest leaves them alone, they need a built app and a display*/
export default defineConfig({
	testDir: 'e2e',
	testMatch: '*.e2e.ts',
	timeout: 60_000,
	reporter: [['list'], ['html', { open: 'never' }]],
});
