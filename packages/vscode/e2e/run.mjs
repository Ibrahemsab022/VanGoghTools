/***************************************************************************************************
 * @file:           run.mjs
 * @brief:          Starts a real VS Code with the extension on examples/interior-light and runs smoke.cjs in it
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     01:02 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { fileURLToPath } from 'node:url';

import { runTests } from '@vscode/test-electron';


/******************* Constants *******************/

const EXTENSION = fileURLToPath(new URL('..', import.meta.url));
const SMOKE = fileURLToPath(new URL('smoke.cjs', import.meta.url));
const EXAMPLE = fileURLToPath(new URL('../../../examples/interior-light', import.meta.url));

/*the oldest VS Code the extension says it runs on (package.json engines), so that claim is what gets tested*/
const VERSION = '1.100.0';

/*CI keeps the download in its own cache folder, a local run in packages/vscode/.vscode-test (gitignored)*/
const CACHE = process.env.VGT_VSCODE_CACHE ?? fileURLToPath(new URL('../.vscode-test', import.meta.url));


/******************* Main *******************/

try
{
	/*no other extensions, so only ours provides completion and hover*/
	await runTests({ version: VERSION, cachePath: CACHE, extensionDevelopmentPath: EXTENSION, extensionTestsPath: SMOKE, launchArgs: [EXAMPLE, '--disable-extensions', '--skip-welcome', '--skip-release-notes'] });
}

catch (error)
{
	console.error(`The VS Code smoke test failed: ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}
