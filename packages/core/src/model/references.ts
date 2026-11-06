/***************************************************************************************************
 * @file:           references.ts
 * @brief:          Checks that every reference (any element with a DEST attribute) points at something real
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:34 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { childElements, textOf } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import { issueAt } from './load.js';
import type { ArModel, ModelFile, ModelIssue } from './types.js';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to check every reference in the loaded files
 * 	Parameters:                 - model: a model from loadModel()
 * 								- subtypes: optional table from the schema (loadSubtypes()), makes the DEST check exact
 * 	Returns:                    - ModelIssue[]: dangling, wrong-case, relative and wrong-DEST references
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function checkReferences(model: ArModel, subtypes?: ReadonlyMap<string, ReadonlySet<string>>): ModelIssue[]
{
	const issues: ModelIssue[] = [];

	/*for the "did you mean" hint when a reference only gets the case wrong*/
	const pathByLower = new Map<string, string>();

	for (const path of model.byPath.keys())
	{
		pathByLower.set(path.toLowerCase(), path);
	}

	for (const file of model.files)
	{
		const fileIssues: ModelIssue[] = [];
		const pending = [file.doc.root];

		for (let element = pending.pop(); element !== undefined; element = pending.pop())
		{
			checkOne(element, file, { model, pathByLower, subtypes }, fileIssues);
			pending.push(...childElements(element));
		}

		/*the walk isn't in document order, sort so each file's issues read top to bottom*/
		fileIssues.sort((a, b) => (a.line - b.line) || (a.column - b.column));
		issues.push(...fileIssues);
	}

	return issues;
}


/******************* Helpers *******************/

/*what checkOne needs to look things up, bundled so the signature stays short*/
interface Lookup
{
	model: ArModel;
	pathByLower: ReadonlyMap<string, string>;
	subtypes: ReadonlyMap<string, ReadonlySet<string>> | undefined;
}



/**
 * 	Description:                This Function is used to check a single element, if it's a reference
 * 	Parameters:                 - element: any element of the file
 * 								- file: the file it's in
 * 								- lookup: the model (targets), lower-cased paths (case hint), the optional subtype table
 * 								- issues: where problems go
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               May add to issues
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkOne(element: XmlElement, file: ModelFile, lookup: Lookup, issues: ModelIssue[]): void
{
	const dest = element.attributes.find((attribute) => attribute.name === 'DEST')?.value;

	/*DEFINITION-REF points into the standardized ECUC definitions (/AUTOSAR/EcucDefs/...), we don't ship those yet*/
	if ((dest === undefined) || (element.name === 'DEFINITION-REF'))
	{
		return;
	}

	const path = textOf(element).trim();
	const hasBase = element.attributes.some((attribute) => attribute.name === 'BASE');

	/*[TPS_GST_00170] no leading '/' means relative to a reference base, [TPS_GST_00436] BASE is ignored on absolute paths*/
	if (!path.startsWith('/'))
	{
		issues.push(issueAt(file, element, 'warning', `"${path}" is a relative reference${hasBase ? ' (with a BASE)' : ''}. Relative references are resolved through the package's reference bases [TPS_GST_00170], which VanGoghTools doesn't support yet, so this one isn't checked. Absolute paths like "/Package/Element" work everywhere.`));
		return;
	}

	const { model, pathByLower, subtypes } = lookup;
	const target = model.byPath.get(path)?.[0];

	if (target === undefined)
	{
		const sameButCase = pathByLower.get(path.toLowerCase());

		if (sameButCase !== undefined)
		{
			issues.push(issueAt(file, element, 'error', `<${element.name}> points to "${path}", which doesn't exist - did you mean "${sameButCase}"? References are case-sensitive and must spell every short name exactly as it's defined [TPS_GST_00167].`));
		}

		else
		{
			issues.push(issueAt(file, element, 'error', `<${element.name}> points to "${path}", but nothing in the loaded files has that absolute short-name path. A path is every SHORT-NAME from the top package down to the target, each with a "/" in front [TPS_GST_00169]. Is the target in a file that wasn't loaded?`));
		}

		return;
	}

	/*[TPS_GST_00173] DEST is the target's type or one of its base classes, the schema's lists say which classes count as DEST*/
	const tag = target.element.name;
	const allowed = subtypes?.get(dest);

	if (allowed !== undefined)
	{
		if (!allowed.has(tag))
		{
			issues.push(issueAt(file, element, 'error', `DEST="${dest}" but "${path}" is a <${tag}>, which isn't a ${dest}. DEST must be the target's type or one of its base classes [TPS_GST_00173]. Did you mean DEST="${tag}"?`));
		}
	}

	/*no schema (or a free-text DEST it has no list for), so only the exact case can be told apart*/
	else if (tag !== dest)
	{
		issues.push(issueAt(file, element, 'warning', `DEST="${dest}" but "${path}" is a <${tag}>. That's only valid if ${dest} is an abstract base class of ${tag} [TPS_GST_00173]. Run "vgt check --schema" for the exact check.`));
	}
}
