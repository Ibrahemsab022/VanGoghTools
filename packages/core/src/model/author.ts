/***************************************************************************************************
 * @file:           author.ts
 * @brief:          Builds new model elements (data types, interfaces, SWCs, ports, ..., ECUC values) into a file
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     10:36 PM, Sunday, November 29, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { ancestorsOf, type SchemaIndex } from '../schema/order.js';
import { insertElement, removeElement, type ElementSpec } from '../xml/edit.js';
import { childElements, findChild, serializeXml } from '../xml/serialize.js';
import type { XmlDocument, XmlElement } from '../xml/types.js';
import { checkBehaviors, readInternalBehaviors } from './behavior.js';
import { checkCompositions, readCompositions } from './composition.js';
import { configAdd, configRemove, configSet } from './config.js';
import { deriveConfig } from './derive.js';
import { checkEcucValues, loadBundledDefinitions } from './ecuc.js';
import { checkRteConfig } from './rte.js';
import { checkSystem, readCanClusters, readEcuInstances, readISignalIPdus, readSystems } from './system.js';
import { AUTOSAR_NAMESPACE, loadModel } from './load.js';
import { checkMappings } from './mapping.js';
import { checkReferences } from './references.js';
import type { ArModel, ComponentPrototype, ModelFile, ModelIssue, PortPrototype, SwComponentType } from './types.js';
import { childrenOf, childText, lastName, readSenderReceiverInterfaces, readSwComponentTypes, shortNameOf } from './views.js';


/******************* Types *******************/

/** Everything an authoring step needs: the folder's files, which one gets the edit, and the schema tables */
export interface AuthorContext
{
	/*every .arxml of the folder, so references into other files resolve*/
	files: readonly { name: string; text: string }[];

	/*name of the file that gets the new element, created from a skeleton if it isn't in files*/
	target: string;
	schema: SchemaIndex;
	subtypes: ReadonlyMap<string, ReadonlySet<string>>;
}


/** Port + data element, as a student writes it: --sends SpeedOut/Speed */
export interface PortData
{
	port: string;
	data: string;
}


/** What to add or remove, one kind per vgt command */
export type AuthorAction =
	| { kind: 'datatype'; path: string; typeOf?: string }
	| { kind: 'interface'; path: string; data: readonly { name: string; typePath: string }[] }
	| { kind: 'swc'; path: string }
	| { kind: 'port'; swcPath: string; name: string; direction: 'provided' | 'required'; interfacePath: string }
	| { kind: 'runnable'; swcPath: string; name: string; symbol?: string; accesses: readonly (PortData & { role: AccessRole })[] }
	| { kind: 'event'; swcPath: string; name: string; trigger: EventTrigger; starts: string }
	| { kind: 'composition'; path: string }
	| { kind: 'component'; compositionPath: string; name: string; typePath: string }
	| { kind: 'connector'; compositionPath: string; name: string; provider: ComponentPort; requester: ComponentPort }
	| { kind: 'system'; path: string; rootPath: string }
	| { kind: 'ecu'; path: string }
	| { kind: 'can'; path: string; baudrate: number; ecuPaths: readonly string[] }
	| { kind: 'signal'; path: string; length: number }
	| { kind: 'pdu'; path: string; length: number; signals: readonly { path: string; startBit: number }[] }
	| { kind: 'frame'; path: string; canPath: string; id: number; pduPath: string; senderPath: string; receiverPaths: readonly string[] }
	| { kind: 'mapSwc'; systemPath: string; component: string; ecuPath: string }
	| ({ kind: 'mapData'; systemPath: string; component: string; signalPath: string } & PortData)
	| { kind: 'configAdd'; path: string; definition: string; index?: number }
	| { kind: 'configSet'; containerPath: string; name: string; value: string; append: boolean }
	| { kind: 'configRemove'; path: string; value?: string }
	| { kind: 'configDerive'; ecuPath: string }
	| { kind: 'remove'; path: string };

/** Component + port inside a composition, as a student writes it: --provider Sensor/SpeedOut */
export interface ComponentPort
{
	component: string;
	port: string;
}


export type AccessRole = 'sends' | 'receives' | 'reads' | 'writes';
export type EventTrigger = { kind: 'init' } | { kind: 'timing'; period: string } | ({ kind: 'dataReceived' } & PortData);


/** What one action did: the element it's about, and how (added unless it says otherwise) */
export interface Applied
{
	tag: string;
	path: string;
	verb?: 'Set' | 'Removed' | 'Derived';

	/*the value of a set ECUC parameter or reference*/
	value?: string;
}


/** One element or ECUC value an action wrote */
export interface Written
{
	tag: string;
	path: string;
	value?: string;
	note?: string;
}


/** The edited file and what the edit would break */
export interface AuthorResult
{
	text: string;
	added: { tag: string; path: string };
	verb: 'Added' | 'Set' | 'Removed' | 'Derived';
	value?: string;

	/*every identifiable element written, the added one first (a frame also writes triggerings and ports);
	  ECUC values have no short name, they're listed under their container's path with their value, and
	  a note when it's a choice rather than something derived (config derive's profile values)*/
	written: Written[];

	/*errors the edit introduces (ones already there before don't count), empty = safe to write*/
	issues: ModelIssue[];
}


/******************* Constants *******************/

/*the GST primitive type Identifier (xml.xsd.pattern, maxLength 128), what every SHORT-NAME must be*/
const IDENTIFIER = /^[a-zA-Z][a-zA-Z0-9_]{0,127}$/;

/*CIdentifier from the schema, what a SYMBOL must be (the C function name)*/
const C_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/*which wrapper and name prefix each access role gets [TPS_SWCT_01323, TPS_SWCT_01330]*/
const ACCESS_ROLES: Readonly<Record<AccessRole, { wrapper: string; prefix: string }>> = {
	sends: { wrapper: 'DATA-SEND-POINTS', prefix: 'Send_' },
	receives: { wrapper: 'DATA-RECEIVE-POINT-BY-ARGUMENTS', prefix: 'Receive_' },
	reads: { wrapper: 'DATA-READ-ACCESSS', prefix: 'Read_' },
	writes: { wrapper: 'DATA-WRITE-ACCESSS', prefix: 'Write_' },
};

/** Our own skeleton for a new file, attributes one per line [TPS_ASR_00019] */
export const SKELETON = [
	'<?xml version="1.0" encoding="UTF-8"?>',
	'<AUTOSAR',
	`  xmlns="${AUTOSAR_NAMESPACE}"`,
	'  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
	`  xsi:schemaLocation="${AUTOSAR_NAMESPACE} AUTOSAR_00051.xsd"></AUTOSAR>`,
	'',
].join('\n');


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to add one new element to a file of a folder's model, or remove one
 * 	Parameters:                 - context: the folder's files, the target file, the schema tables
 * 								- action: what to add or remove
 * 	Returns:                    - AuthorResult: the target file's new text, what was added, and the errors it would cause
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, nothing is written (the caller writes text when issues is empty)
 * 	Post Conditions:            The rest of the target file stays byte-identical (see insertElement)
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation when the action can't be built (bad name, missing or wrong reference)
 */
export function author(context: AuthorContext, action: AuthorAction): AuthorResult
{
	const inputs = context.files.some((file) => file.name === context.target)
		? [...context.files]
		: [...context.files, { name: context.target, text: SKELETON }];

	/*D1's checks before and after: only errors the edit adds count, problems already there aren't ours to block on*/
	const before = errorsOf(inputs, context.subtypes);
	const { model } = loadModel(inputs);
	const file = model.files.find((item) => item.name === context.target);

	if (file === undefined)
	{
		throw new Error(`${context.target} can't be edited because it doesn't load. Run "vgt check ${context.target}" and fix it first.`);
	}

	const builder = new Builder(model, file, context);
	const done = apply(builder, action);
	const added = { tag: done.tag, path: done.path };
	const text = serializeXml(file.doc);
	const after = errorsOf(inputs.map((input) => ((input.name === context.target) ? { name: input.name, text } : input)), context.subtypes);

	/*compared by file and message, line numbers move when lines get inserted*/
	const seen = before.map((issue) => `${issue.file}\n${issue.message}`);
	const issues = after.filter((issue) =>
	{
		const index = seen.indexOf(`${issue.file}\n${issue.message}`);

		if (index !== -1)
		{
			seen.splice(index, 1);
		}

		return index === -1;
	});

	return { text, added, verb: done.verb ?? 'Added', ...((done.value === undefined) ? {} : { value: done.value }), written: builder.written, issues };
}


/******************* Helpers *******************/

/*every error loading and checking reports (warnings never block an edit)*/
function errorsOf(inputs: readonly { name: string; text: string }[], subtypes: ReadonlyMap<string, ReadonlySet<string>>): ModelIssue[]
{
	const { model, issues } = loadModel(inputs);

	return [...issues, ...checkReferences(model, subtypes), ...checkBehaviors(model), ...checkCompositions(model), ...checkSystem(model), ...checkMappings(model), ...checkEcucValues(model, loadBundledDefinitions()), ...checkRteConfig(model)].filter((issue) => issue.severity === 'error');
}


/*takes out one identifiable element of the target file, with everything inside it; whatever still refers to it
  shows up as a broken reference in author()'s check, so the edit is refused and nothing dangles*/
function removeEntry(builder: Builder, path: string): Applied
{
	const entries = builder.model.byPath.get(path) ?? [];
	const entry = entries.find((item) => item.file === builder.file) ?? entries[0];

	if (entry === undefined)
	{
		throw new Error(`"${path}" doesn't exist in any .arxml file of this folder, so there's nothing to remove. Give the element's absolute short-name path, like /Package/Element [TPS_GST_00169].`);
	}

	/*ECUC values have their own command, it knows about their parameters and references*/
	if (entry.element.name.startsWith('ECUC-'))
	{
		throw new Error(`"${path}" is ${article(entry.element.name)} ${entry.element.name}. Configuration values are removed with "vgt config remove".`);
	}

	if (entry.file !== builder.file)
	{
		throw new Error(`"${path}" is in ${entry.file.name}, not in ${builder.file.name}. Give the file it's in.`);
	}

	builder.remove(entry.element);
	return { tag: entry.element.name, path, verb: 'Removed' };
}


/**
 * 	Description:                This Function is used to turn one action into new elements in the target file
 * 	Parameters:                 - builder: lookups and insertion for this model and file
 * 								- action: what to add
 * 	Returns:                    - the added element's tag and absolute path
 * 	Preconditions:              - None
 * 	Side effects:               Changes the target file's tree
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error with an explanation when something referenced doesn't fit
 */
function apply(builder: Builder, action: AuthorAction): Applied
{
	switch (action.kind)
	{
		case 'datatype':
		{
			/*CATEGORY VALUE (no base type yet), or TYPE_REFERENCE redefining another IDT [TPS_SWCT_01251, TPS_SWCT_01442]*/
			if (action.typeOf === undefined)
			{
				return builder.packageElement(action.path, 'IMPLEMENTATION-DATA-TYPE', [{ name: 'CATEGORY', text: 'VALUE' }]);
			}

			const ref = builder.ref('IMPLEMENTATION-DATA-TYPE-REF', action.typeOf, 'IMPLEMENTATION-DATA-TYPE', 'the referred type of a TYPE_REFERENCE data type', 'TPS_SWCT_01442, TPS_GST_00173');

			return builder.packageElement(action.path, 'IMPLEMENTATION-DATA-TYPE', [
				{ name: 'CATEGORY', text: 'TYPE_REFERENCE' },
				{ name: 'SW-DATA-DEF-PROPS', children: [{ name: 'SW-DATA-DEF-PROPS-VARIANTS', children: [{ name: 'SW-DATA-DEF-PROPS-CONDITIONAL', children: [ref] }] }] },
			]);
		}

		case 'interface':
		{
			/*[TPS_SWCT_01114] the data elements say what gets sent and received*/
			const data = action.data.map((item) => ({
				name: 'VARIABLE-DATA-PROTOTYPE',
				children: [
					{ name: 'SHORT-NAME', text: identifier(item.name) },
					builder.ref('TYPE-TREF', item.typePath, 'AUTOSAR-DATA-TYPE', 'a data element\'s type', 'TPS_GST_00173'),
				],
			}));

			return builder.packageElement(action.path, 'SENDER-RECEIVER-INTERFACE', (data.length === 0) ? [] : [{ name: 'DATA-ELEMENTS', children: data }]);
		}

		case 'swc':
		{
			return builder.packageElement(action.path, 'APPLICATION-SW-COMPONENT-TYPE', []);
		}

		case 'port':
		{
			const swc = builder.swc(action.swcPath);
			const [tag, refTag] = (action.direction === 'provided') ? ['P-PORT-PROTOTYPE', 'PROVIDED-INTERFACE-TREF'] : ['R-PORT-PROTOTYPE', 'REQUIRED-INTERFACE-TREF'];

			/*[TPS_SWCT_01070] the interface acts as the port's type*/
			builder.insertInto(swc.element, 'PORTS', {
				name: tag,
				children: [
					{ name: 'SHORT-NAME', text: identifier(action.name) },
					builder.ref(refTag, action.interfacePath, 'PORT-INTERFACE', 'a port\'s interface', 'TPS_SWCT_01070, TPS_GST_00173'),
				],
			});

			return { tag, path: `${swc.path}/${action.name}` };
		}

		case 'runnable':
		{
			const swc = builder.swc(action.swcPath);
			const symbol = action.symbol ?? action.name;

			/*[constr_1936] the symbol is the C function the RTE calls [TPS_SWCT_01303]*/
			if (!C_IDENTIFIER.test(symbol))
			{
				throw new Error(`"${symbol}" isn't a valid C symbol. The SYMBOL is the name of the runnable's C function, so it must start with a letter or underscore and contain only letters, digits and underscores [TPS_SWCT_01303].`);
			}

			/*one wrapper per role, the accesses in the order they were given*/
			const roles = new Map<AccessRole, ElementSpec[]>();

			for (const access of action.accesses)
			{
				const list = roles.get(access.role) ?? [];
				list.push(builder.variableAccess(swc, access, ACCESS_ROLES[access.role].prefix));
				roles.set(access.role, list);
			}

			const behavior = builder.behavior(swc);
			builder.insertInto(behavior.element, 'RUNNABLES', {
				name: 'RUNNABLE-ENTITY',
				children: [
					{ name: 'SHORT-NAME', text: identifier(action.name) },

					/*defaults: 0 is what an init runnable needs anyway [constr_1258], and not concurrent so the
					  RTE keeps it from running twice at once [TPS_SWCT_01305]*/
					{ name: 'MINIMUM-START-INTERVAL', text: '0' },
					{ name: 'CAN-BE-INVOKED-CONCURRENTLY', text: 'false' },
					...[...roles].map(([role, accesses]) => ({ name: ACCESS_ROLES[role].wrapper, children: accesses })),
					{ name: 'SYMBOL', text: symbol },
				],
			});

			return { tag: 'RUNNABLE-ENTITY', path: `${behavior.path}/${action.name}` };
		}

		case 'event':
		{
			const swc = builder.swc(action.swcPath);
			const behavior = builder.behavior(swc);
			const runnables = readInternalBehaviors(builder.model).find((item) => item.path === behavior.path)?.runnables ?? [];
			const started = runnables.find((runnable) => runnable.shortName === action.starts);

			if (started === undefined)
			{
				const known = (runnables.length === 0) ? 'it has no runnables yet, add one with "vgt runnable add" first' : `its runnables: ${runnables.map((runnable) => runnable.shortName).join(', ')}`;

				throw new Error(`"${behavior.path}" has no runnable "${action.starts}"; ${known}. An event starts a runnable of its own SWC [TPS_SWCT_01314].`);
			}

			const [tag, extra] = eventParts(builder, swc, action.trigger);
			builder.insertInto(behavior.element, 'EVENTS', {
				name: tag,
				children: [
					{ name: 'SHORT-NAME', text: identifier(action.name) },
					{ name: 'START-ON-EVENT-REF', attributes: { DEST: 'RUNNABLE-ENTITY' }, text: started.path },
					...extra,
				],
			});

			return { tag, path: `${behavior.path}/${action.name}` };
		}

		case 'composition':
		{
			return builder.packageElement(action.path, 'COMPOSITION-SW-COMPONENT-TYPE', []);
		}

		case 'component':
		{
			const composition = builder.composition(action.compositionPath);

			/*[TPS_SWCT_01035, TPS_SWCT_01036] a prototype is one use of a SWC type in this composition*/
			builder.insertInto(composition.element, 'COMPONENTS', {
				name: 'SW-COMPONENT-PROTOTYPE',
				children: [
					{ name: 'SHORT-NAME', text: identifier(action.name) },
					builder.ref('TYPE-TREF', action.typePath, 'SW-COMPONENT-TYPE', 'a component\'s type', 'TPS_SWCT_01035, TPS_GST_00173'),
				],
			});

			return { tag: 'SW-COMPONENT-PROTOTYPE', path: `${composition.path}/${action.name}` };
		}

		case 'connector':
		{
			const composition = builder.composition(action.compositionPath);

			/*[TPS_SWCT_01082] provider side first, then the requester side, both instance refs into this composition*/
			builder.insertInto(composition.element, 'CONNECTORS', {
				name: 'ASSEMBLY-SW-CONNECTOR',
				children: [
					{ name: 'SHORT-NAME', text: identifier(action.name) },
					builder.componentPort(composition.path, action.provider, 'PROVIDER-IREF', 'TARGET-P-PORT-REF', 'ABSTRACT-PROVIDED-PORT-PROTOTYPE', 'the provider side of an assembly connector'),
					builder.componentPort(composition.path, action.requester, 'REQUESTER-IREF', 'TARGET-R-PORT-REF', 'ABSTRACT-REQUIRED-PORT-PROTOTYPE', 'the requester side of an assembly connector'),
				],
			});

			return { tag: 'ASSEMBLY-SW-CONNECTOR', path: `${composition.path}/${action.name}` };
		}

		case 'system':
		{
			/*[TPS_SYST_01017] the root prototype designates the top-level composition; every communication
			  element that already exists is referenced right away [constr_3028]*/
			const root = { name: 'ROOT-SW-COMPOSITION-PROTOTYPE', children: [
				{ name: 'SHORT-NAME', text: `${lastName(action.path)}_Root` },
				builder.ref('SOFTWARE-COMPOSITION-TREF', action.rootPath, 'COMPOSITION-SW-COMPONENT-TYPE', 'the root of a system', 'TPS_SYST_01017, TPS_GST_00173'),
			] };
			const fibex = builder.fibexElementsSoFar().map((element) => fibexRef(element.tag, element.path));

			return builder.packageElement(action.path, 'SYSTEM', [
				{ name: 'CATEGORY', text: 'SYSTEM_DESCRIPTION' },
				...((fibex.length === 0) ? [] : [{ name: 'FIBEX-ELEMENTS', children: fibex }]),
				{ name: 'ROOT-SOFTWARE-COMPOSITIONS', children: [root] },
			]);
		}

		case 'ecu':
		{
			/*[TPS_SYST_01005] an ECU of the system, its CAN connection comes with "vgt can new"*/
			return builder.fibex(builder.packageElement(action.path, 'ECU-INSTANCE', []));
		}

		case 'can':
		{
			const name = lastName(action.path);
			const connectors: ElementSpec[] = [];

			/*[TPS_SYST_01009] per ECU a controller and the connector that attaches it to this cluster*/
			for (const ecuPath of action.ecuPaths)
			{
				const ecu = builder.own(ecuPath, 'ECU-INSTANCE', 'an ECU on the CAN cluster');

				builder.insertInto(ecu, 'COMM-CONTROLLERS', { name: 'CAN-COMMUNICATION-CONTROLLER', children: [{ name: 'SHORT-NAME', text: `${name}_Ctrl` }] });
				builder.insertInto(ecu, 'CONNECTORS', {
					name: 'CAN-COMMUNICATION-CONNECTOR',
					children: [
						{ name: 'SHORT-NAME', text: name },
						{ name: 'COMM-CONTROLLER-REF', attributes: { DEST: 'CAN-COMMUNICATION-CONTROLLER' }, text: `${ecuPath}/${name}_Ctrl` },
					],
				});
				connectors.push({
					name: 'COMMUNICATION-CONNECTOR-REF-CONDITIONAL',
					children: [{ name: 'COMMUNICATION-CONNECTOR-REF', attributes: { DEST: 'CAN-COMMUNICATION-CONNECTOR' }, text: `${ecuPath}/${name}` }],
				});
			}

			const channel = { name: 'CAN-PHYSICAL-CHANNEL', children: [{ name: 'SHORT-NAME', text: `${name}_Channel` }, { name: 'COMM-CONNECTORS', children: connectors }] };

			return builder.fibex(builder.packageElement(action.path, 'CAN-CLUSTER', [{
				name: 'CAN-CLUSTER-VARIANTS',
				children: [{ name: 'CAN-CLUSTER-CONDITIONAL', children: [{ name: 'BAUDRATE', text: String(action.baudrate) }, { name: 'PHYSICAL-CHANNELS', children: [channel] }] }],
			}]));
		}

		case 'signal':
		{
			/*[TPS_SYST_01032] the system signal stands for the data independent of any bus, the ISignal is its
			  appearance on the network, LENGTH in bits*/
			const systemSignal = `${action.path}_System`;
			builder.packageElement(systemSignal, 'SYSTEM-SIGNAL', []);

			return builder.fibex(builder.packageElement(action.path, 'I-SIGNAL', [
				{ name: 'LENGTH', text: String(action.length) },
				{ name: 'SYSTEM-SIGNAL-REF', attributes: { DEST: 'SYSTEM-SIGNAL' }, text: systemSignal },
			]));
		}

		case 'pdu':
		{
			/*LENGTH in bytes, each signal at its start bit, little endian (checked by constr_3009/3010 afterwards)*/
			const mappings = action.signals.map((item) => ({
				name: 'I-SIGNAL-TO-I-PDU-MAPPING',
				children: [
					{ name: 'SHORT-NAME', text: lastName(item.path) },
					builder.ref('I-SIGNAL-REF', item.path, 'I-SIGNAL', 'a signal mapped into a PDU', 'TPS_GST_00173'),
					{ name: 'PACKING-BYTE-ORDER', text: 'MOST-SIGNIFICANT-BYTE-LAST' },
					{ name: 'START-POSITION', text: String(item.startBit) },
				],
			}));

			return builder.fibex(builder.packageElement(action.path, 'I-SIGNAL-I-PDU', [
				{ name: 'LENGTH', text: String(action.length) },
				...((mappings.length === 0) ? [] : [{ name: 'I-SIGNAL-TO-PDU-MAPPINGS', children: mappings }]),
			]));
		}

		case 'frame':
		{
			return frame(builder, action);
		}

		case 'mapSwc':
		{
			const target = builder.systemMapping(action.systemPath, action.component);
			const name = identifier(`${action.component}_To_${lastName(action.ecuPath)}`);

			/*[TPS_SYST_01001] the component runs on this ECU, found through the system's root (TPS_SystemTemplate Table B.1)*/
			builder.insertInto(target.mapping, 'SW-MAPPINGS', {
				name: 'SWC-TO-ECU-MAPPING',
				children: [
					{ name: 'SHORT-NAME', text: name },
					{ name: 'COMPONENT-IREFS', children: [{ name: 'COMPONENT-IREF', children: [
						{ name: 'CONTEXT-COMPOSITION-REF', attributes: { DEST: 'ROOT-SW-COMPOSITION-PROTOTYPE' }, text: target.rootPath },
						{ name: 'TARGET-COMPONENT-REF', attributes: { DEST: 'SW-COMPONENT-PROTOTYPE' }, text: target.component.path },
					] }] },
					builder.ref('ECU-INSTANCE-REF', action.ecuPath, 'ECU-INSTANCE', 'the ECU of a SWC to ECU mapping', 'TPS_SYST_01001, TPS_GST_00173'),
				],
			});

			return { tag: 'SWC-TO-ECU-MAPPING', path: `${target.path}/${name}` };
		}

		case 'mapData':
		{
			const target = builder.systemMapping(action.systemPath, action.component);
			const swc = readSwComponentTypes(builder.model).find((item) => item.path === target.component.typePath);

			if (swc === undefined)
			{
				throw new Error(`"${target.component.typePath ?? '?'}" (the type of component "${action.component}") isn't a SWC type of this folder.`);
			}

			const { port, data } = builder.portData(swc, action);

			/*the sending side is enough in a system description, the connectors tell who receives it (TPS_SystemTemplate §5.2.1)*/
			if (port.direction === 'providedRequired')
			{
				throw new Error(`"${port.path}" is a PR-port. Data of a PR-port can't be mapped to a system signal, AUTOSAR doesn't support PR-ports between ECUs [constr_5055].`);
			}

			if (port.direction === 'required')
			{
				throw new Error(`"${port.path}" is a required port. vgt maps data on the sending side, which is enough in a system description: the connectors tell which receivers get it. Map the P-port of the sender instead [TPS_SystemTemplate §5.2.1].`);
			}

			/*[TPS_SYST_01030] the system signal is the data's bus-independent identity, the I-SIGNAL only its appearance on one bus*/
			const signal = builder.model.byPath.get(action.signalPath)?.[0]?.element;

			if (signal?.name === 'I-SIGNAL')
			{
				const systemSignal = childText(signal, 'SYSTEM-SIGNAL-REF');

				throw new Error(`"${action.signalPath}" is an I-SIGNAL, the signal on one bus. A data mapping points at the SYSTEM-SIGNAL it stands for${(systemSignal === undefined) ? '' : `, here "${systemSignal}"`} [TPS_SYST_01030].`);
			}

			builder.insertInto(target.mapping, 'DATA-MAPPINGS', {
				name: 'SENDER-RECEIVER-TO-SIGNAL-MAPPING',
				children: [
					{ name: 'DATA-ELEMENT-IREF', children: [
						{ name: 'CONTEXT-COMPONENT-REF', attributes: { DEST: 'SW-COMPONENT-PROTOTYPE' }, text: target.component.path },
						{ name: 'CONTEXT-COMPOSITION-REF', attributes: { DEST: 'ROOT-SW-COMPOSITION-PROTOTYPE' }, text: target.rootPath },
						{ name: 'CONTEXT-PORT-REF', attributes: { DEST: port.element.name }, text: port.path },
						{ name: 'TARGET-DATA-PROTOTYPE-REF', attributes: { DEST: 'VARIABLE-DATA-PROTOTYPE' }, text: data },
					] },
					builder.ref('SYSTEM-SIGNAL-REF', action.signalPath, 'SYSTEM-SIGNAL', 'the signal of a data mapping', 'TPS_SYST_01030, TPS_GST_00173'),
				],
			});

			/*a data mapping has no short name of its own, so it's shown under its SYSTEM-MAPPING*/
			return { tag: 'SENDER-RECEIVER-TO-SIGNAL-MAPPING', path: target.path };
		}

		case 'configAdd':
		{
			return configAdd(builder, action);
		}

		case 'configSet':
		{
			return configSet(builder, action);
		}

		case 'configRemove':
		{
			return configRemove(builder, action);
		}

		case 'configDerive':
		{
			return deriveConfig(builder, action);
		}

		case 'remove':
		{
			return removeEntry(builder, action.path);
		}

		default:
		{
			return action;
		}
	}
}


/**
 * 	Description:                This Function is used to add a CAN frame and everything that sends it on the bus
 * 	Parameters:                 - builder: lookups and insertion
 * 								- action: the frame command's values
 * 	Returns:                    - the CAN-FRAME's tag and path
 * 	Preconditions:              - None
 * 	Side effects:               Writes the frame, three kinds of triggerings on the channel and ports on every ECU
 * 	Post Conditions:            The chain is complete [constr_3243, constr_3250], the ports point OUT on the sender
 * 								and IN on the receivers [TPS_SYST_01142, TPS_SYST_02106]
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error when the cluster, PDU or an ECU doesn't fit
 */
function frame(builder: Builder, action: Extract<AuthorAction, { kind: 'frame' }>): { tag: string; path: string }
{
	const name = lastName(action.path);
	const pdu = readISignalIPdus(builder.model).find((item) => item.path === action.pduPath);
	const cluster = readCanClusters(builder.model).find((item) => item.path === action.canPath);
	const channel = cluster?.channels[0];

	if (pdu === undefined)
	{
		throw new Error(`"${action.pduPath}" isn't an I-SIGNAL-I-PDU of this folder. Create it with "vgt pdu new" first.`);
	}

	if ((cluster === undefined) || (channel === undefined))
	{
		throw new Error(`"${action.canPath}" isn't a CAN cluster with a channel in this folder. Create it with "vgt can new" first.`);
	}

	builder.own(cluster.path, 'CAN-CLUSTER', 'the CAN cluster of a frame');

	const pduName = lastName(pdu.path);
	const signals = pdu.signals.map((item) => item.signalPath).filter((path) => path !== undefined);
	const ecus = [{ path: action.senderPath, direction: 'OUT' }, ...action.receiverPaths.map((path) => ({ path, direction: 'IN' }))];
	const ports = { frame: [] as string[], pdu: [] as string[], signal: new Map<string, string[]>() };

	/*one port per triggering per ECU [TPS_SYST_01059], on the ECU's connector of this channel [constr_3252-3254]*/
	for (const { path, direction } of ecus)
	{
		const connector = readEcuInstances(builder.model).find((ecu) => ecu.path === path)?.connectors.find((item) => channel.connectorPaths.includes(item.path));

		if (connector === undefined)
		{
			throw new Error(`ECU "${path}" isn't connected to "${cluster.path}". Add it to the cluster with "vgt can new ... --ecus" first.`);
		}

		builder.own(path, 'ECU-INSTANCE', 'an ECU sending or receiving a frame');

		const suffix = (direction === 'OUT') ? 'Out' : 'In';
		const port = (tag: string, portName: string): ElementSpec => ({ name: tag, children: [{ name: 'SHORT-NAME', text: portName }, { name: 'COMMUNICATION-DIRECTION', text: direction }] });

		builder.insertInto(connector.element, 'ECU-COMM-PORT-INSTANCES', port('FRAME-PORT', `${name}_${suffix}`));
		builder.insertInto(connector.element, 'ECU-COMM-PORT-INSTANCES', port('I-PDU-PORT', `${pduName}_${suffix}`));
		ports.frame.push(`${connector.path}/${name}_${suffix}`);
		ports.pdu.push(`${connector.path}/${pduName}_${suffix}`);

		for (const signal of signals)
		{
			builder.insertInto(connector.element, 'ECU-COMM-PORT-INSTANCES', port('I-SIGNAL-PORT', `${lastName(signal)}_${suffix}`));
			ports.signal.set(signal, [...(ports.signal.get(signal) ?? []), `${connector.path}/${lastName(signal)}_${suffix}`]);
		}
	}

	const refs = (wrapper: string, tag: string, dest: string, paths: readonly string[]): ElementSpec =>
		({ name: wrapper, children: paths.map((path) => ({ name: tag, attributes: { DEST: dest }, text: path })) });
	const conditional = (wrapper: string, holder: string, tag: string, dest: string, paths: readonly string[]): ElementSpec =>
		({ name: wrapper, children: paths.map((path) => ({ name: holder, children: [{ name: tag, attributes: { DEST: dest }, text: path }] })) });

	for (const signal of signals)
	{
		builder.insertInto(channel.element, 'I-SIGNAL-TRIGGERINGS', {
			name: 'I-SIGNAL-TRIGGERING',
			children: [
				{ name: 'SHORT-NAME', text: lastName(signal) },
				refs('I-SIGNAL-PORT-REFS', 'I-SIGNAL-PORT-REF', 'I-SIGNAL-PORT', ports.signal.get(signal) ?? []),
				{ name: 'I-SIGNAL-REF', attributes: { DEST: 'I-SIGNAL' }, text: signal },
			],
		});
	}

	builder.insertInto(channel.element, 'PDU-TRIGGERINGS', {
		name: 'PDU-TRIGGERING',
		children: [
			{ name: 'SHORT-NAME', text: pduName },
			refs('I-PDU-PORT-REFS', 'I-PDU-PORT-REF', 'I-PDU-PORT', ports.pdu),
			{ name: 'I-PDU-REF', attributes: { DEST: 'I-SIGNAL-I-PDU' }, text: pdu.path },
			...((signals.length === 0) ? [] : [conditional('I-SIGNAL-TRIGGERINGS', 'I-SIGNAL-TRIGGERING-REF-CONDITIONAL', 'I-SIGNAL-TRIGGERING-REF', 'I-SIGNAL-TRIGGERING', signals.map((signal) => `${channel.path}/${lastName(signal)}`))]),
		],
	});

	builder.insertInto(channel.element, 'FRAME-TRIGGERINGS', {
		name: 'CAN-FRAME-TRIGGERING',
		children: [
			{ name: 'SHORT-NAME', text: name },
			refs('FRAME-PORT-REFS', 'FRAME-PORT-REF', 'FRAME-PORT', ports.frame),
			{ name: 'FRAME-REF', attributes: { DEST: 'CAN-FRAME' }, text: action.path },
			conditional('PDU-TRIGGERINGS', 'PDU-TRIGGERING-REF-CONDITIONAL', 'PDU-TRIGGERING-REF', 'PDU-TRIGGERING', [`${channel.path}/${pduName}`]),
			{ name: 'CAN-ADDRESSING-MODE', text: 'STANDARD' },
			{ name: 'IDENTIFIER', text: String(action.id) },
		],
	});

	/*the frame is as long as its one PDU, which starts at bit 0*/
	return builder.fibex(builder.packageElement(action.path, 'CAN-FRAME', [
		{ name: 'FRAME-LENGTH', text: String(pdu.length ?? 0) },
		{ name: 'PDU-TO-FRAME-MAPPINGS', children: [{
			name: 'PDU-TO-FRAME-MAPPING',
			children: [
				{ name: 'SHORT-NAME', text: pduName },
				{ name: 'PACKING-BYTE-ORDER', text: 'MOST-SIGNIFICANT-BYTE-LAST' },
				{ name: 'PDU-REF', attributes: { DEST: 'I-SIGNAL-I-PDU' }, text: pdu.path },
				{ name: 'START-POSITION', text: '0' },
			],
		}] },
	]));
}


/*a FIBEX-ELEMENT-REF-CONDITIONAL for the SYSTEM [constr_3028]*/
function fibexRef(tag: string, path: string): ElementSpec
{
	return { name: 'FIBEX-ELEMENT-REF-CONDITIONAL', children: [{ name: 'FIBEX-ELEMENT-REF', attributes: { DEST: tag }, text: path }] };
}



/*tag and trigger-specific children of an event*/
function eventParts(builder: Builder, swc: SwComponentType, trigger: EventTrigger): [string, ElementSpec[]]
{
	switch (trigger.kind)
	{
		case 'init':
		{
			/*[TPS_SWCT_01525] runs the runnable once at startup*/
			return ['INIT-EVENT', []];
		}

		case 'timing':
		{
			/*[TPS_SWCT_01519] period in seconds, constr_2031 (checked afterwards) wants it > 0*/
			return ['TIMING-EVENT', [{ name: 'PERIOD', text: trigger.period }]];
		}

		default:
		{
			const { port, data } = builder.portData(swc, trigger);

			/*[constr_1943] the event says which port and data element it waits for, only receiving ports fit*/
			return ['DATA-RECEIVED-EVENT', [{
				name: 'DATA-IREF',
				children: [
					builder.ref('CONTEXT-R-PORT-REF', port.path, 'ABSTRACT-REQUIRED-PORT-PROTOTYPE', 'the port of a data-received event', 'TPS_GST_00173'),
					{ name: 'TARGET-DATA-ELEMENT-REF', attributes: { DEST: 'VARIABLE-DATA-PROTOTYPE' }, text: data },
				],
			}]];
		}
	}
}


/*'an' before a vowel, so messages read like English*/
export function article(word: string): string
{
	return /^[AEIOU]/.test(word) ? 'an' : 'a';
}


/*a short name, checked against the GST Identifier type*/
export function identifier(name: string): string
{
	if (!IDENTIFIER.test(name))
	{
		throw new Error(`"${name}" isn't a valid short name: it must start with a letter and contain only letters, digits and underscores (at most 128), like a C identifier. AUTOSAR short names are of type Identifier (Generic Structure Template, primitive types).`);
	}

	return name;
}


/******************* Builder *******************/

/*lookups in the folder's model and insertion into the target file, kept together because they share the model*/
export class Builder
{
	readonly model: ArModel;
	readonly file: ModelFile;
	private readonly context: AuthorContext;

	/*every identifiable element this builder wrote, for the command's output*/
	readonly written: Written[] = [];

	constructor(model: ArModel, file: ModelFile, context: AuthorContext)
	{
		this.model = model;
		this.file = file;
		this.context = context;
	}


	/*a reference to an existing element, DEST taken from what it really is [TPS_GST_00173]*/
	ref(refTag: string, path: string, base: string, what: string, rule: string): ElementSpec
	{
		const target = this.model.byPath.get(path)?.[0];

		if (target === undefined)
		{
			throw new Error(`"${path}" doesn't exist in any .arxml file of this folder. References use absolute short-name paths like /Package/Element [TPS_GST_00169].`);
		}

		const tag = target.element.name;

		if (this.context.subtypes.get(base)?.has(tag) !== true)
		{
			throw new Error(`"${path}" is ${article(tag)} <${tag}>, but ${what} must be ${article(base)} ${base} (or one of its subclasses) [${rule}].`);
		}

		return { name: refTag, attributes: { DEST: tag }, text: path };
	}


	/*a SWC type that lives in the target file*/
	swc(path: string): SwComponentType
	{
		const swc = readSwComponentTypes(this.model).find((item) => item.path === path);

		if (swc === undefined)
		{
			throw new Error(`"${path}" isn't a SWC type in any .arxml file of this folder. Create it with "vgt swc new" first.`);
		}

		const where = this.model.byPath.get(path)?.[0]?.file.name;

		if (where !== this.file.name)
		{
			throw new Error(`"${path}" is in ${where ?? '?'}, not in ${this.file.name}. Give the file the SWC is defined in.`);
		}

		return swc;
	}


	/*a composition that lives in the target file*/
	composition(path: string): SwComponentType
	{
		const found = readSwComponentTypes(this.model).find((candidate) => candidate.path === path);

		/*the kind first, a SWC in another file that isn't a composition wouldn't help either way*/
		if ((found !== undefined) && (found.kind !== 'COMPOSITION-SW-COMPONENT-TYPE'))
		{
			throw new Error(`"${path}" is ${article(found.kind)} ${found.kind}, not a composition. Components can only be added to a composition, create one with "vgt composition new" [TPS_SWCT_01035].`);
		}

		return this.swc(path);
	}


	/*one connector side: component of this composition + a port of its type, DESTs from the real tags [constr_1202, TPS_GST_00173]*/
	componentPort(compositionPath: string, item: ComponentPort, irefTag: string, targetTag: string, base: string, what: string): ElementSpec
	{
		const components = readCompositions(this.model).find((candidate) => candidate.path === compositionPath)?.components ?? [];
		const component = components.find((candidate) => candidate.shortName === item.component);

		if (component === undefined)
		{
			const known = (components.length === 0) ? 'it has no components yet, add them with "vgt component add"' : `its components: ${components.map((candidate) => candidate.shortName).join(', ')}`;

			throw new Error(`"${compositionPath}" has no component "${item.component}"; ${known}.`);
		}

		const type = readSwComponentTypes(this.model).find((candidate) => candidate.path === component.typePath);
		const port = type?.ports.find((candidate) => candidate.shortName === item.port);

		if ((type === undefined) || (port === undefined))
		{
			const known = (type === undefined) ? 'that type isn\'t a SWC of this folder' : `its ports: ${type.ports.map((candidate) => candidate.shortName).join(', ') || 'none'}`;

			throw new Error(`"${component.typePath ?? '?'}" (the type of component "${component.shortName}") has no port "${item.port}"; ${known}.`);
		}

		return {
			name: irefTag,
			children: [
				{ name: 'CONTEXT-COMPONENT-REF', attributes: { DEST: 'SW-COMPONENT-PROTOTYPE' }, text: component.path },
				this.ref(targetTag, port.path, base, what, 'constr_1202, TPS_GST_00173'),
			],
		};
	}


	/*the SWC's behavior, created as <Swc>_Behavior the first time it's needed*/
	behavior(swc: SwComponentType): { element: XmlElement; path: string }
	{
		const wrapper = findChild(swc.element, 'INTERNAL-BEHAVIORS');
		const existing = (wrapper === undefined) ? undefined : childElements(wrapper).find((element) => element.name === 'SWC-INTERNAL-BEHAVIOR');

		if (existing !== undefined)
		{
			return { element: existing, path: `${swc.path}/${shortNameOf(existing)}` };
		}

		const name = `${swc.shortName}_Behavior`;
		const element = this.insertInto(swc.element, 'INTERNAL-BEHAVIORS', { name: 'SWC-INTERNAL-BEHAVIOR', children: [{ name: 'SHORT-NAME', text: name }] });

		return { element, path: `${swc.path}/${name}` };
	}


	/*Port/Data of this SWC: the port by name, the data element inside the port's interface*/
	portData(swc: SwComponentType, item: PortData): { port: PortPrototype; data: string }
	{
		const port = swc.ports.find((candidate) => candidate.shortName === item.port);

		if (port === undefined)
		{
			const known = (swc.ports.length === 0) ? 'it has no ports yet, add one with "vgt port add"' : `its ports: ${swc.ports.map((candidate) => candidate.shortName).join(', ')}`;

			throw new Error(`"${swc.path}" has no port "${item.port}"; ${known}.`);
		}

		const portInterface = readSenderReceiverInterfaces(this.model).find((candidate) => candidate.path === port.interfacePath);
		const data = portInterface?.dataElements.find((candidate) => candidate.shortName === item.data);

		if (data === undefined)
		{
			const known = (portInterface === undefined)
				? 'it isn\'t a sender/receiver interface of this folder'
				: `it has: ${portInterface.dataElements.map((candidate) => candidate.shortName).join(', ') || 'no data elements'}`;

			throw new Error(`"${port.interfacePath ?? '?'}" (the interface of port "${port.shortName}") has no data element "${item.data}"; ${known}.`);
		}

		return { port, data: data.path };
	}


	/*one VARIABLE-ACCESS named <Prefix><Data>, the port direction is checked afterwards by checkBehaviors [constr_2002-2005]*/
	variableAccess(swc: SwComponentType, item: PortData, prefix: string): ElementSpec
	{
		const { port, data } = this.portData(swc, item);

		return {
			name: 'VARIABLE-ACCESS',
			children: [
				{ name: 'SHORT-NAME', text: identifier(prefix + item.data) },
				{
					name: 'ACCESSED-VARIABLE',
					children: [{
						name: 'AUTOSAR-VARIABLE-IREF',
						children: [
							{ name: 'PORT-PROTOTYPE-REF', attributes: { DEST: port.element.name }, text: port.path },
							{ name: 'TARGET-DATA-PROTOTYPE-REF', attributes: { DEST: 'VARIABLE-DATA-PROTOTYPE' }, text: data },
						],
					}],
				},
			],
		};
	}


	/*a package element (data type, interface, SWC) at /Pkg/.../Name, packages made as needed [TPS_GST_00092]*/
	packageElement(path: string, tag: string, children: ElementSpec[]): { tag: string; path: string }
	{
		const segments = path.split('/');

		if ((segments[0] !== '') || (segments.length < 3))
		{
			throw new Error(`"${path}" isn't an absolute path with a package, write it like /Package/${tag === 'APPLICATION-SW-COMPONENT-TYPE' ? 'MySwc' : 'Name'} [TPS_GST_00169].`);
		}

		const names = segments.slice(1).map(identifier);
		const name = names.pop() as string;
		const pkg = this.ensurePackage(names);

		this.insertInto(pkg, 'ELEMENTS', { name: tag, children: [{ name: 'SHORT-NAME', text: name }, ...children] });
		return { tag, path };
	}


	/*walks AR-PACKAGES down the given names, adding whatever is missing*/
	private ensurePackage(names: readonly string[]): XmlElement
	{
		let container = this.file.doc.root;

		for (const name of names)
		{
			const wrapper = findChild(container, 'AR-PACKAGES');
			const found = (wrapper === undefined) ? undefined : childElements(wrapper).find((element) => (element.name === 'AR-PACKAGE') && (shortNameOf(element) === name));

			container = found ?? this.insertInto(container, 'AR-PACKAGES', { name: 'AR-PACKAGE', children: [{ name: 'SHORT-NAME', text: name }] });
		}

		return container;
	}


	/*inserts spec into parent's wrapper (PORTS, RUNNABLES...), creating the wrapper first if it's missing;
	  before (a child of the wrapper) puts it in front of that sibling instead of last among its kind*/
	insertInto(parent: XmlElement, wrapperName: string, spec: ElementSpec, before?: XmlElement): XmlElement
	{
		const doc: XmlDocument = this.file.doc;
		const wrapper = findChild(parent, wrapperName) ?? insertElement(doc, parent, { name: wrapperName }, this.context.schema);
		const element = insertElement(doc, wrapper, spec, this.context.schema, before);

		/*the parent's short-name path, then every identifiable element of the new subtree*/
		const base = ancestorsOf(doc, parent).map((ancestor) => shortNameOf(ancestor)).filter((name) => name !== '').map((name) => `/${name}`).join('');
		const record = (node: XmlElement, path: string): void =>
		{
			const name = shortNameOf(node);
			const own = (name === '') ? path : `${path}/${name}`;

			if (name !== '')
			{
				this.written.push({ tag: node.name, path: own });

				/*indexed right away, so a later step of the same command (config derive) finds it*/
				this.model.byPath.set(own, [...(this.model.byPath.get(own) ?? []), { path: own, element: node, file: this.file }]);
			}

			childElements(node).forEach((child) => record(child, own));
		};

		record(element, base);
		return element;
	}


	/*takes an element out of the target file, and a wrapper it leaves empty [TPS_ASR_00016]*/
	remove(element: XmlElement): void
	{
		removeElement(this.file.doc, element, this.context.schema);
	}


	/*an element of a given tag that has to live in the target file, because the command adds to it*/
	own(path: string, tag: string, what: string): XmlElement
	{
		const entry = this.model.byPath.get(path)?.[0];

		if ((entry === undefined) || (entry.element.name !== tag))
		{
			throw new Error(`"${path}" isn't ${article(tag)} ${tag} in any .arxml file of this folder, but ${what} must be one.`);
		}

		if (entry.file !== this.file)
		{
			throw new Error(`"${path}" is in ${entry.file.name}, not in ${this.file.name}. Keep the system description in one file and give that one.`);
		}

		return entry.element;
	}


	/*[constr_3028] a new communication element goes into the FIBEX-ELEMENTS of the SYSTEM in this file*/
	fibex(added: { tag: string; path: string }): { tag: string; path: string }
	{
		const systems = readSystems(this.model);
		const here = systems.find((system) => this.model.byPath.get(system.path)?.[0]?.file === this.file);

		if (here !== undefined)
		{
			this.insertInto(here.element, 'FIBEX-ELEMENTS', fibexRef(added.tag, added.path));
		}

		else if (systems[0] !== undefined)
		{
			throw new Error(`the SYSTEM "${systems[0].path}" is in another file, but every communication element has to be listed in its FIBEX-ELEMENTS [constr_3028]. Keep the system description in one file and give that one.`);
		}

		return added;
	}


	/*the system's SYSTEM-MAPPING (created as <System>_Mapping on first use) and a component of its root composition*/
	systemMapping(systemPath: string, componentName: string): { mapping: XmlElement; path: string; rootPath: string; component: ComponentPrototype }
	{
		const system = this.own(systemPath, 'SYSTEM', 'the system a mapping goes into');
		const root = childrenOf(findChild(system, 'ROOT-SOFTWARE-COMPOSITIONS'))[0];
		const compositionPath = (root === undefined) ? undefined : childText(root, 'SOFTWARE-COMPOSITION-TREF');
		const composition = readCompositions(this.model).find((candidate) => candidate.path === compositionPath);

		if ((root === undefined) || (composition === undefined))
		{
			throw new Error(`"${systemPath}" has no root composition, so there's nothing to map. A system gets one with "vgt system new ... --root </Path/To/Composition>" [TPS_SYST_01017].`);
		}

		const component = composition.components.find((candidate) => candidate.shortName === componentName);

		if (component === undefined)
		{
			const known = (composition.components.length === 0) ? 'it has no components yet, add them with "vgt component add"' : `its components: ${composition.components.map((candidate) => candidate.shortName).join(', ')}`;

			throw new Error(`"${composition.path}", the root composition of "${systemPath}", has no component "${componentName}"; ${known}.`);
		}

		const existing = childrenOf(findChild(system, 'MAPPINGS')).find((element) => element.name === 'SYSTEM-MAPPING');
		const name = (existing === undefined) ? `${shortNameOf(system)}_Mapping` : shortNameOf(existing);
		const mapping = existing ?? this.insertInto(system, 'MAPPINGS', { name: 'SYSTEM-MAPPING', children: [{ name: 'SHORT-NAME', text: name }] });

		return { mapping, path: `${systemPath}/${name}`, rootPath: `${systemPath}/${shortNameOf(root)}`, component };
	}


	/*the communication elements of the folder, for a new SYSTEM's FIBEX-ELEMENTS*/
	fibexElementsSoFar(): { tag: string; path: string }[]
	{
		const tags = new Set(['ECU-INSTANCE', 'CAN-CLUSTER', 'CAN-FRAME', 'I-SIGNAL-I-PDU', 'I-SIGNAL']);

		return [...this.model.byPath.values()].map((list) => list[0]).filter((entry) => (entry !== undefined) && tags.has(entry.element.name))
			.map((entry) => ({ tag: entry?.element.name ?? '', path: entry?.path ?? '' }));
	}
}
