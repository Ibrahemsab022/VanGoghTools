/***************************************************************************************************
 * @file:           smoke.e2e.ts
 * @brief:          Smoke test: the real app opens the interior-light example, shows its tree and zero problems
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     06:13 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron as electron, expect, test } from '@playwright/test';


/******************* Constants *******************/

/*resolve() drops the trailing separator: on Windows a path ending in "\" escapes the quote Playwright puts around it,
  and the app's path, --project and the folder then reach Electron as one argument (CI run 46031180800)*/
const APP = resolve(fileURLToPath(new URL('..', import.meta.url)));
const EXAMPLE = fileURLToPath(new URL('../../../examples/interior-light', import.meta.url));


/******************* Tests *******************/

test('opens the interior-light example: its tree and zero problems', async () =>
{
	/*Playwright adds --no-sandbox to the launch on its own, the app itself keeps the sandbox;
	  with its own timeout a stuck start fails with the app's output instead of just the test's timeout*/
	const app = await electron.launch({ args: [APP, '--project', EXAMPLE], timeout: 30_000 });

	try
	{
		const window = await app.firstWindow();

		await expect(window.locator('.toolbar .folder')).toHaveText('interior-light');
		await expect(window.getByTestId('problem-count')).toHaveText('0');
		await expect(window.getByText('No problems found.')).toBeVisible();

		/*the top-level packages start unfolded, so the lamp's SWC is right there under Swcs*/
		const swc = window.locator('[data-path="/Swcs/InteriorLight"] > details > summary');
		await expect(swc).toBeVisible();

		/*unfolding it shows its ports*/
		await swc.click();
		await expect(window.locator('[data-path^="/Swcs/InteriorLight/"]').first()).toBeVisible();
	}

	finally
	{
		await app.close();
	}
});
