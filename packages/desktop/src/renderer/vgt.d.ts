/***************************************************************************************************
 * @file:           vgt.d.ts
 * @brief:          Types of window.vgt, the calls preload.cts gives the page
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     09:13 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Types *******************/

import type { AuthorAction, BusEcus } from '@vangoghtools/core';

import type { GenerateResult } from '../config.js';
import type { EditResult } from '../design.js';
import type { PanelSetup } from '../panel.js';
import type { Project } from '../project.js';
import type { EcuRole, SimMessage } from '../simulation.js';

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

			/*one edit in a file of the open project, like the matching vgt command; the project comes back reloaded*/
			editProject: (file: string, action: AuthorAction) => Promise<{ result: EditResult; project: Project | null }>;

			/*the same edit checked without writing, for the live check while typing*/
			checkEdit: (file: string, action: AuthorAction) => Promise<EditResult>;

			/*vgt generate contract/config/rte/build for one ECU package (gen/, bsw/<Ecu>, rte/<Ecu>, build/<Ecu>),
			  make = true builds it afterwards like vgt build*/
			generate: (packagePath: string, make: boolean) => Promise<{ result: GenerateResult; project: Project | null }>;

			/*vgt generate contract . --out gen*/
			generateContract: () => Promise<GenerateResult>;

			/*vgt export bus . --out sim/bus.json*/
			exportBus: () => Promise<GenerateResult>;

			/*the ECUs of the project's sim/bus.json, null without a project*/
			simSetup: () => Promise<BusEcus | null>;

			/*the widgets of the project's sim/panel.json, null without a project*/
			simPanel: () => Promise<PanelSetup | null>;

			/*starts serve and the ECUs that run, stopping a simulation that runs already; message says why it didn't start*/
			startSimulation: (roles: Record<string, EcuRole>) => Promise<{ ok: boolean; message: string }>;

			stopSimulation: () => Promise<void>;

			/*a raw value a simulated ECU sends from now on, serve answers with an ok or error message*/
			setSignal: (signal: string, value: number) => Promise<void>;

			/*asks where to record, the path or null when cancelled*/
			record: () => Promise<string | null>;

			stopRecording: () => Promise<void>;

			/*asks for a log and plays the frames of the ECUs that are off, the path or null when cancelled*/
			replay: () => Promise<string | null>;

			/*serve's messages in batches; returns the call that stops listening*/
			onSimMessages: (callback: (messages: SimMessage[]) => void) => () => void;
		};
	}
}
