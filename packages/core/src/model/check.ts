/***************************************************************************************************
 * @file:           check.ts
 * @brief:          Runs every model check vgt check does, so the CLI and the app report the same problems
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:27 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { checkBehaviors } from './behavior.js';
import { checkCompositions } from './composition.js';
import { checkEcucValues, loadBundledDefinitions } from './ecuc.js';
import { loadModel } from './load.js';
import { checkMappings } from './mapping.js';
import { checkReferences } from './references.js';
import { checkRteConfig } from './rte.js';
import { checkSystem } from './system.js';
import type { ArModel, ModelIssue } from './types.js';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to load files as one model and run every model check on it
 * 	Parameters:                 - inputs: the files as { name, text }
 * 								- subtypes: which classes count as which (from the cached schema), makes the DEST check exact
 * 	Returns:                    - issues: loading problems, then references, internal behavior, compositions,
 * 								  the system description, data mappings, ECUC values and the Rte config
 * 								- cleanFiles: the files that loaded, so schema issues of a broken file can be skipped
 * 								- model: the loaded model, so a caller that also shows it doesn't parse everything twice
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function checkModel(inputs: readonly { name: string; text: string }[], subtypes?: ReadonlyMap<string, ReadonlySet<string>>): { issues: ModelIssue[]; cleanFiles: string[]; model: ArModel }
{
	const { model, issues } = loadModel(inputs);

	return { issues: [...issues, ...checkReferences(model, subtypes), ...checkBehaviors(model), ...checkCompositions(model), ...checkSystem(model), ...checkMappings(model), ...checkEcucValues(model, loadBundledDefinitions()), ...checkRteConfig(model)], cleanFiles: model.files.map((file) => file.name), model };
}
