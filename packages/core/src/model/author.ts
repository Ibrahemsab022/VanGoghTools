/***************************************************************************************************
 * @file:           author.ts
 * @brief:          Builds new model elements (data types, interfaces, SWCs, ports, runnables, events, compositions) into a file
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     07:29 PM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import type { SchemaIndex } from '../schema/order.js';
import { insertElement, type ElementSpec } from '../xml/edit.js';
import { childElements, findChild, serializeXml } from '../xml/serialize.js';
import type { XmlDocument, XmlElement } from '../xml/types.js';
import { checkBehaviors, readInternalBehaviors } from './behavior.js';
import { checkCompositions, readCompositions } from './composition.js';
import { checkSystem } from './system.js';
import { AUTOSAR_NAMESPACE, loadModel } from './load.js';
import { checkReferences } from './references.js';
import type { ArModel, ModelFile, ModelIssue, PortPrototype, SwComponentType } from './types.js';
import { readSenderReceiverInterfaces, readSwComponentTypes, shortNameOf } from './views.js';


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


/** What to add, one kind per vgt command */
export type AuthorAction =
	| { kind: 'datatype'; path: string; typeOf?: string }
	| { kind: 'interface'; path: string; data: readonly { name: string; typePath: string }[] }
	| { kind: 'swc'; path: string }
	| { kind: 'port'; swcPath: string; name: string; direction: 'provided' | 'required'; interfacePath: string }
	| { kind: 'runnable'; swcPath: string; name: string; symbol?: string; accesses: readonly (PortData & { role: AccessRole })[] }
	| { kind: 'event'; swcPath: string; name: string; trigger: EventTrigger; starts: string }
	| { kind: 'composition'; path: string }
	| { kind: 'component'; compositionPath: string; name: string; typePath: string }
	| { kind: 'connector'; compositionPath: string; name: string; provider: ComponentPort; requester: ComponentPort };

/** Component + port inside a composition, as a student writes it: --provider Sensor/SpeedOut */
export interface ComponentPort
{
	component: string;
	port: string;
}


export type AccessRole = 'sends' | 'receives' | 'reads' | 'writes';
export type EventTrigger = { kind: 'init' } | { kind: 'timing'; period: string } | ({ kind: 'dataReceived' } & PortData);


/** The edited file and what the edit would break */
export interface AuthorResult
{
	text: string;
	added: { tag: string; path: string };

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

/*our own skeleton for a new file, attributes one per line [TPS_ASR_00019]*/
const SKELETON = [
	'<?xml version="1.0" encoding="UTF-8"?>',
	'<AUTOSAR',
	`  xmlns="${AUTOSAR_NAMESPACE}"`,
	'  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
	`  xsi:schemaLocation="${AUTOSAR_NAMESPACE} AUTOSAR_00051.xsd"></AUTOSAR>`,
	'',
].join('\n');


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to add one new element to a file of a folder's model
 * 	Parameters:                 - context: the folder's files, the target file, the schema tables
 * 								- action: what to add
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

	const added = apply(new Builder(model, file, context), action);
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

	return { text, added, issues };
}


/******************* Helpers *******************/

/*every error loading and checking reports (warnings never block an edit)*/
function errorsOf(inputs: readonly { name: string; text: string }[], subtypes: ReadonlyMap<string, ReadonlySet<string>>): ModelIssue[]
{
	const { model, issues } = loadModel(inputs);

	return [...issues, ...checkReferences(model, subtypes), ...checkBehaviors(model), ...checkCompositions(model), ...checkSystem(model)].filter((issue) => issue.severity === 'error');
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
function apply(builder: Builder, action: AuthorAction): { tag: string; path: string }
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

		default:
		{
			return action;
		}
	}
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
function article(word: string): string
{
	return /^[AEIOU]/.test(word) ? 'an' : 'a';
}


/*a short name, checked against the GST Identifier type*/
function identifier(name: string): string
{
	if (!IDENTIFIER.test(name))
	{
		throw new Error(`"${name}" isn't a valid short name: it must start with a letter and contain only letters, digits and underscores (at most 128), like a C identifier. AUTOSAR short names are of type Identifier (Generic Structure Template, primitive types).`);
	}

	return name;
}


/******************* Builder *******************/

/*lookups in the folder's model and insertion into the target file, kept together because they share the model*/
class Builder
{
	readonly model: ArModel;
	private readonly file: ModelFile;
	private readonly context: AuthorContext;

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


	/*inserts spec into parent's wrapper (PORTS, RUNNABLES...), creating the wrapper first if it's missing*/
	insertInto(parent: XmlElement, wrapperName: string, spec: ElementSpec): XmlElement
	{
		const doc: XmlDocument = this.file.doc;
		const wrapper = findChild(parent, wrapperName) ?? insertElement(doc, parent, { name: wrapperName }, this.context.schema);

		return insertElement(doc, wrapper, spec, this.context.schema);
	}
}
