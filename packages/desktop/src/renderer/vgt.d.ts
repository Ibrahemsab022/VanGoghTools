/***************************************************************************************************
 * @file:           vgt.d.ts
 * @brief:          Types of window.vgt, the two calls preload.cts gives the page
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:28 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Types *******************/

import type { Project } from '../project.js';

declare global
{
	interface Window
	{
		vgt:
		{
			/*the project opened with --project, or null*/
			currentProject: () => Promise<Project | null>;

			/*asks for a folder and loads it, null when the dialog was cancelled*/
			openFolder: () => Promise<Project | null>;
		};
	}
}
