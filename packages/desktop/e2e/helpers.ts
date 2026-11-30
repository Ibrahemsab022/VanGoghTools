/***************************************************************************************************
 * @file:           helpers.ts
 * @brief:          UI test helpers: fill and run the app's forms, read a committed example file as vgt writes it
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     09:21 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to read a committed example file without the hand-added comment lines
 * 								before <AUTOSAR> (SPDX + description), like example.real.test
 * 	Parameters:                 - example: the example's folder
 * 								- name: the .arxml file in it
 * 	Returns:                    - string: the file as the vgt commands write it
 * 	Synch/Asynch:               Synch.
 */
export function committedWithoutComments(example: string, name: string): string
{
	const text = readFileSync(join(example, name), 'utf8');
	const root = text.indexOf('<AUTOSAR');

	return text.slice(0, root).replace(/<!--[\s\S]*?-->\n/g, '') + text.slice(root);
}


/**
 * 	Description:                This Function is used to open a form folded to its name (a closed form's fields are hidden,
 * 								so it's found by its label in the markup)
 * 	Parameters:                 - window: the app's page
 * 								- form: the form's label
 * 	Returns:                    - void
 * 	Synch/Asynch:               Asynch (returns a Promise).
 */
export async function unfold(window: Page, form: string): Promise<void>
{
	const card = window.locator('details.form-card').filter({ has: window.locator(`form[aria-label="${form}"]`) });

	if (await card.getAttribute('open') === null)
	{
		await card.locator('summary').click();
	}
}


/**
 * 	Description:                This Function is used to fill and run one form, then wait for the edit's line: the main
 * 								process wrote the file by then
 * 	Parameters:                 - window: the app's page
 * 								- form: the form's label
 * 								- fields: label -> value, a select gets the option, a text field the text
 * 								- expected: the whole result line, or a part of it for a refused edit
 * 								- exact: false when expected is only a part
 * 	Returns:                    - void
 * 	Synch/Asynch:               Asynch (returns a Promise).
 */
export async function submit(window: Page, form: string, fields: Record<string, string>, expected: string, exact = true): Promise<void>
{
	const locator = window.getByRole('form', { name: form });

	await unfold(window, form);

	for (const [label, value] of Object.entries(fields))
	{
		const field = locator.getByLabel(label, { exact: true });

		if (await field.evaluate((element) => element.tagName === 'SELECT'))
		{
			await field.selectOption(value);
		}

		else
		{
			await field.fill(value);
		}
	}

	await locator.getByRole('button', { name: 'Add', exact: true }).click();

	if (exact)
	{
		await expect(window.getByTestId('edit-result')).toHaveText(expected);
	}

	else
	{
		await expect(window.getByTestId('edit-result')).toContainText(expected);
	}
}


/**
 * 	Description:                This Function is used to add the rows a form needs before its fields can be filled (data
 * 								accesses, data elements, ECUs, signals)
 * 	Parameters:                 - window: the app's page
 * 								- form: the form's label
 * 								- button: the text of the button that adds a row
 * 								- count: how many rows to add
 * 	Returns:                    - void
 * 	Synch/Asynch:               Asynch (returns a Promise).
 */
export async function addRows(window: Page, form: string, button: string, count: number): Promise<void>
{
	await unfold(window, form);

	for (let i = 0; i < count; i++)
	{
		await window.getByRole('form', { name: form }).getByRole('button', { name: button }).click();
	}
}
