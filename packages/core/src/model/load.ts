/***************************************************************************************************
 * @file:           load.ts
 * @brief:          Loads ARXML files into the model: checks the root, builds the short-name path index
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:11 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { lineColumnOf, parseXml, XmlParseError } from '../xml/parse.js';
import { childElements, findChild, textOf } from '../xml/serialize.js';
import type { XmlDocument, XmlElement } from '../xml/types.js';
import type { ArModel, ModelEntry, ModelFile, ModelIssue } from './types.js';


/******************* Constants *******************/

/*R22-11 still uses the r4.0 namespace, it only changes when the schema breaks backwards compatibility [TPS_ASR_00011]*/
export const AUTOSAR_NAMESPACE = 'http://autosar.org/schema/r4.0';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to load one or more ARXML files into one model
 * 	Parameters:                 - inputs: the files as { name, text }, name is only used in issues
 * 	Returns:                    - model: the loaded files and the short-name path index
 * 								- issues: every problem found, loading never stops at the first one
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Files that don't parse or have a wrong root are reported and left out
 * 	Synch/Asynch:               Synch.
 */
export function loadModel(inputs: readonly { name: string; text: string }[]): { model: ArModel; issues: ModelIssue[] }
{
	const model: ArModel = { files: [], byPath: new Map() };
	const issues: ModelIssue[] = [];

	/*uniqueness ignores case [constr_2508, TPS_GST_00021], so the first entry per lower-cased path is kept here*/
	const firstByLowerPath = new Map<string, ModelEntry>();

	for (const input of inputs)
	{
		let doc: XmlDocument;

		try
		{
			doc = parseXml(input.text);
		}

		catch (error)
		{
			if (error instanceof XmlParseError)
			{
				issues.push({ severity: 'error', file: input.name, line: error.line, column: error.column, message: error.reason });
				continue;
			}

			throw error;
		}

		const file: ModelFile = { name: input.name, text: input.text, doc };
		const rootProblem = checkRoot(doc.root);

		if (rootProblem !== undefined)
		{
			issues.push(issueAt(file, doc.root, 'error', rootProblem));
			continue;
		}

		model.files.push(file);
		indexFile(file, model, firstByLowerPath, issues);
	}

	return { model, issues };
}


/**
 * 	Description:                This Function is used to build an issue that points at an element
 * 	Parameters:                 - file: the file the element is in
 * 								- element: the element to point at (its start tag)
 * 								- severity: 'error' or 'warning'
 * 								- message: the explanation
 * 	Returns:                    - ModelIssue
 * 	Preconditions:              - element belongs to file
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function issueAt(file: ModelFile, element: XmlElement, severity: ModelIssue['severity'], message: string): ModelIssue
{
	const { line, column } = lineColumnOf(file.text, element.offset);

	return { severity, file: file.name, line, column, message };
}


/******************* Root *******************/

/*returns what's wrong with the root, or undefined when it's a proper R22-11 <AUTOSAR>*/
function checkRoot(root: XmlElement): string | undefined
{
	if (root.name.endsWith(':AUTOSAR'))
	{
		return `the root element <${root.name}> uses a namespace prefix. AUTOSAR elements must be in the default namespace, without a prefix: <AUTOSAR xmlns="${AUTOSAR_NAMESPACE}"> [TPS_ASR_00017].`;
	}

	if (root.name !== 'AUTOSAR')
	{
		return `the root element is <${root.name}>, but an ARXML file's root must be <AUTOSAR>, the only top-level element of the AUTOSAR schema.`;
	}

	const xmlns = root.attributes.find((attribute) => attribute.name === 'xmlns');

	if (xmlns === undefined)
	{
		return `<AUTOSAR> has no xmlns attribute. The AUTOSAR namespace must be the default namespace: <AUTOSAR xmlns="${AUTOSAR_NAMESPACE}"> [TPS_ASR_00017].`;
	}

	if (xmlns.value !== AUTOSAR_NAMESPACE)
	{
		return `the namespace "${xmlns.value}" isn't the one AUTOSAR Classic R22-11 uses, which is "${AUTOSAR_NAMESPACE}" [TPS_ASR_00011].`;
	}

	return undefined;
}


/******************* Path index *******************/

/**
 * 	Description:                This Function is used to add every element with a SHORT-NAME to the path index
 * 	Parameters:                 - file: the loaded file
 * 								- model: the model whose byPath gets filled
 * 								- firstByLowerPath: first entry per lower-cased path, shared across files
 * 								- issues: where uniqueness problems go
 * 	Returns:                    - void
 * 	Preconditions:              - The file's root passed checkRoot()
 * 	Side effects:               Adds to model.byPath, firstByLowerPath and issues
 * 	Post Conditions:            Every identifiable element of the file is reachable by its absolute path
 * 	Synch/Asynch:               Synch.
 */
function indexFile(file: ModelFile, model: ArModel, firstByLowerPath: Map<string, ModelEntry>, issues: ModelIssue[]): void
{
	/*document order matters (first definition wins), so children go on the stack reversed*/
	const pending: { element: XmlElement; parentPath: string }[] = [{ element: file.doc.root, parentPath: '' }];

	for (let item = pending.pop(); item !== undefined; item = pending.pop())
	{
		const shortNameElement = findChild(item.element, 'SHORT-NAME');
		let path = item.parentPath;

		/*[TPS_GST_00169] the absolute path is every short name from the root down, each with a '/' in front*/
		if (shortNameElement !== undefined)
		{
			path = `${item.parentPath}/${textOf(shortNameElement)}`;

			const entry: ModelEntry = { path, element: item.element, file };
			checkUnique(entry, item.parentPath, firstByLowerPath, issues);

			const list = model.byPath.get(path);

			if (list === undefined)
			{
				model.byPath.set(path, [entry]);
			}

			else
			{
				list.push(entry);
			}
		}

		const children = childElements(item.element);

		for (let i = children.length - 1; i >= 0; i--)
		{
			const child = children[i];

			if (child !== undefined)
			{
				pending.push({ element: child, parentPath: path });
			}
		}
	}
}


/**
 * 	Description:                This Function is used to check one new entry against what's already indexed
 * 	Parameters:                 - entry: the element just found
 * 								- parentPath: the namespace it lives in, for messages
 * 								- firstByLowerPath: first entry per lower-cased path
 * 								- issues: where problems go
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               May add to firstByLowerPath and issues
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function checkUnique(entry: ModelEntry, parentPath: string, firstByLowerPath: Map<string, ModelEntry>, issues: ModelIssue[]): void
{
	const key = entry.path.toLowerCase();
	const first = firstByLowerPath.get(key);

	if (first === undefined)
	{
		firstByLowerPath.set(key, entry);
		return;
	}

	const shortName = entry.path.slice(parentPath.length + 1);
	const firstLine = lineColumnOf(first.file.text, first.element.offset).line;
	const firstWhere = (first.file === entry.file) ? `line ${firstLine}` : `${first.file.name} line ${firstLine}`;
	const namespace = (parentPath === '') ? 'the top level' : parentPath;

	if (first.path !== entry.path)
	{
		issues.push(issueAt(entry.file, entry.element, 'error', `"${shortName}" differs from "${first.path.slice(parentPath.length + 1)}" (${firstWhere}) only in upper/lower case. Short names are compared case-insensitively when checking uniqueness [constr_2508, TPS_GST_00021].`));
	}

	/*[TPS_GST_00417, TPS_GST_00420] the same package in several files is one package, nothing to report*/
	else if ((entry.element.name === 'AR-PACKAGE') && (first.element.name === 'AR-PACKAGE'))
	{
		return;
	}

	else if (first.file === entry.file)
	{
		issues.push(issueAt(entry.file, entry.element, 'error', `"${shortName}" is used twice in ${namespace} (first at ${firstWhere}). Short names must be unique within their namespace [constr_2508].`));
	}

	else
	{
		issues.push(issueAt(entry.file, entry.element, 'warning', `"${entry.path}" is also defined in ${firstWhere}. Only AR-PACKAGEs are merged across files for now. Other elements may only be split across files where the metamodel allows it, and repeated non-splitable elements must be identical [constr_2525, TPS_GST_00417]. VanGoghTools can't check that yet.`));
	}
}
