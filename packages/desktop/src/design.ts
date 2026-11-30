/***************************************************************************************************
 * @file:           design.ts
 * @brief:          The Design tab's side of the main process: the model as plain lists, and edits through the core's author()
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           29-11-2026
 * Last Update:     08:06 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { author, findSchema, loadSchemaIndex, loadSubtypes, readCompositions, readImplementationDataTypes, readInternalBehaviors, readSenderReceiverInterfaces, readSwComponentTypes, schemaCacheDir } from '@vangoghtools/core';
import type { AccessRole, ArModel, AuthorAction, ModelIssue, VariableAccess } from '@vangoghtools/core';


/******************* Types *******************/

/** What every listed element has: its path, its short name and the file it's in */
export interface DesignElement
{
	path: string;
	name: string;
	file: string;
}

/** A component's port, runnable or event, by name like the vgt flags take them */
export interface DesignPort
{
	name: string;
	path: string;
	direction: 'provided' | 'required' | 'providedRequired';
	interfacePath: string | null;
}

export interface DesignRunnable
{
	name: string;
	path: string;
	symbol: string | null;
	accesses: { role: AccessRole; port: string; data: string }[];
}

export interface DesignEvent
{
	name: string;
	path: string;
	kind: 'init' | 'timing' | 'dataReceived' | 'other';
	starts: string | null;
	period: number | null;
}

/** One side of a connector: component and port names inside the composition */
export interface DesignEnd
{
	component: string;
	port: string;
}

/** The model the Design tab shows, plain data (no XML elements) so it can cross to the page */
export interface Design
{
	files: string[];
	dataTypes: (DesignElement & { typeOf: string | null })[];
	interfaces: (DesignElement & { data: { name: string; path: string; typePath: string | null }[] })[];
	components: (DesignElement & { ports: DesignPort[]; runnables: DesignRunnable[]; events: DesignEvent[] })[];
	compositions: (DesignElement & {
		components: { name: string; path: string; typePath: string | null }[];
		connectors: { name: string; path: string; provider: DesignEnd | null; requester: DesignEnd | null }[];
	})[];
}

/** What an edit did, in the CLI's words, or why it was refused (the files are unchanged then) */
export interface EditResult
{
	ok: boolean;
	message: string;
	issues: ModelIssue[];
}


/******************* Constants *******************/

const COMPOSITION_TAG = 'COMPOSITION-SW-COMPONENT-TYPE';

/*a file the page may name: a bare .arxml name, so an edit never leaves the project folder*/
const FILE_NAME = /^[A-Za-z0-9_.-]+\.arxml$/;

/*access lists of a runnable -> the vgt role flag they come from [TPS_SWCT_01323, TPS_SWCT_01330]*/
const ROLES: readonly [AccessRole, 'dataSendPoints' | 'dataReceivePointsByArgument' | 'dataReadAccesses' | 'dataWriteAccesses'][] = [
	['sends', 'dataSendPoints'],
	['receives', 'dataReceivePointsByArgument'],
	['reads', 'dataReadAccesses'],
	['writes', 'dataWriteAccesses'],
];


/******************* Globals *******************/

/*the schema tables take a moment to build from the 9 MB XSD, so they're kept after the first edit*/
let schemaTables: { xsdPath: string; schema: ReturnType<typeof loadSchemaIndex>; subtypes: ReturnType<typeof loadSubtypes> } | null = null;


/******************* Helpers *******************/

/*the last short name of a path, "" for none*/
function lastName(path: string | undefined): string
{
	return path?.split('/').pop() ?? '';
}


/*port and data element names of one variable access*/
function accessOf(role: AccessRole, access: VariableAccess): DesignRunnable['accesses'][number]
{
	return { role, port: lastName(access.portPath), data: lastName(access.dataElementPath) };
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to turn a loaded model into the lists the Design tab shows
 * 	Parameters:                 - model: from checkModel()/loadModel()
 * 	Returns:                    - Design: files, data types, interfaces, components (with ports, runnables, events)
 * 								  and compositions (with components and connectors), each in document order
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function readDesign(model: ArModel): Design
{
	const fileOf = (path: string): string => model.byPath.get(path)?.[0]?.file.name ?? '';
	const element = (path: string, name: string): DesignElement => ({ path, name, file: fileOf(path) });
	const behaviors = readInternalBehaviors(model);

	return {
		files: model.files.map((file) => file.name),
		dataTypes: readImplementationDataTypes(model).map((type) => ({ ...element(type.path, type.shortName), typeOf: type.typeReferencePath ?? null })),
		interfaces: readSenderReceiverInterfaces(model).map((item) => ({
			...element(item.path, item.shortName),
			data: item.dataElements.map((data) => ({ name: data.shortName, path: data.path, typePath: data.typePath ?? null })),
		})),
		components: readSwComponentTypes(model).filter((swc) => swc.kind !== COMPOSITION_TAG).map((swc) =>
		{
			const own = behaviors.filter((behavior) => behavior.swcPath === swc.path);

			return {
				...element(swc.path, swc.shortName),
				ports: swc.ports.map((port) => ({ name: port.shortName, path: port.path, direction: port.direction, interfacePath: port.interfacePath ?? null })),
				runnables: own.flatMap((behavior) => behavior.runnables).map((runnable) => ({
					name: runnable.shortName,
					path: runnable.path,
					symbol: runnable.symbol ?? null,
					accesses: ROLES.flatMap(([role, list]) => runnable[list].map((access) => accessOf(role, access))),
				})),
				events: own.flatMap((behavior) => behavior.events).map((event) => ({
					name: event.shortName,
					path: event.path,
					kind: event.kind,
					starts: (event.startOnEventPath === undefined) ? null : lastName(event.startOnEventPath),
					period: event.periodSeconds ?? null,
				})),
			};
		}),
		compositions: readCompositions(model).map((composition) => ({
			...element(composition.path, composition.shortName),
			components: composition.components.map((component) => ({ name: component.shortName, path: component.path, typePath: component.typePath ?? null })),
			connectors: composition.connectors.map((connector) =>
			{
				const end = (side: typeof connector.provider): DesignEnd | null =>
					((side === undefined) ? null : { component: lastName(side.contextPath), port: lastName(side.portPath) });

				return { name: connector.shortName, path: connector.path, provider: end(connector.provider), requester: end(connector.requester) };
			}),
		})),
	};
}


/**
 * 	Description:                This Function is used to make one edit in a project folder, the same as the matching vgt command
 * 	Parameters:                 - folder: the project folder
 * 								- file: the bare name of the .arxml that gets the edit, created when it isn't there
 * 								- action: what to add or remove
 * 								- write: false for a dry run, the edit is checked the same way but nothing is written
 * 								  (the Configuration tab's live check while typing)
 * 	Returns:                    - EditResult: the CLI's line for what was done (or would be), or why nothing was written
 * 	Preconditions:              - The R22-11 schema is cached ("vgt schema fetch"), editing needs its child order
 * 	Side effects:               Writes the file, but only when the edit breaks nothing
 * 	Post Conditions:            On any error the files stay as they were
 * 	Synch/Asynch:               Synch.
 */
export function editProject(folder: string, file: string, action: AuthorAction, write = true): EditResult
{
	if (!FILE_NAME.test(file))
	{
		return { ok: false, message: `"${file}" isn't a file name the app can edit. Give a plain name ending in .arxml, like Swcs.arxml; it goes into the project folder.`, issues: [] };
	}

	const xsdPath = findSchema(schemaCacheDir(process.env, process.platform, homedir()));

	if (xsdPath === undefined)
	{
		return { ok: false, message: 'The R22-11 schema isn\'t cached yet. Run "vgt schema fetch" first (once, about 9 MB from autosar.org). Editing needs it to put elements in the order AUTOSAR requires.', issues: [] };
	}

	try
	{
		if (schemaTables?.xsdPath !== xsdPath)
		{
			schemaTables = { xsdPath, schema: loadSchemaIndex(xsdPath), subtypes: loadSubtypes(xsdPath) };
		}

		/*the same files the CLI loads for a target in this folder: every .arxml next to it*/
		const files = readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.arxml')).sort()
			.map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }));
		const result = author({ files, target: file, schema: schemaTables.schema, subtypes: schemaTables.subtypes }, action);

		if (result.issues.length > 0)
		{
			return { ok: false, message: `${file} was not changed, this edit would break the model:`, issues: result.issues };
		}

		if (write)
		{
			writeFileSync(join(folder, file), result.text, 'utf8');
		}

		const where = { Added: 'to', Set: 'in', Removed: 'from', Derived: 'into' }[result.verb];
		return { ok: true, message: `${result.verb} ${result.added.tag} ${result.added.path} ${where} ${file}`, issues: [] };
	}

	catch (error)
	{
		return { ok: false, message: (error instanceof Error) ? error.message : String(error), issues: [] };
	}
}
