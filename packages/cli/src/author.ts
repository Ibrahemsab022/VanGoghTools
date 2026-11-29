/***************************************************************************************************
 * @file:           author.ts
 * @brief:          The authoring commands (model, composition, network, mapping, config: ... new / ... add / map / config ... / element remove): parse, run, write
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     10:36 PM, Sunday, November 29, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { basename, dirname, join } from 'node:path';

import { author, parseInteger } from '@vangoghtools/core';
import type { AccessRole, AuthorAction, EventTrigger, PortData } from '@vangoghtools/core';

import type { CliIo, CliResult } from './cli.js';


/******************* Types *******************/

/*one authoring command: how many positional arguments, which flags, and how to turn them into an action*/
interface Command
{
	usage: string;
	positional: number;

	/*flag -> true if it takes a value*/
	flags: Readonly<Record<string, boolean>>;
	build: (positional: readonly string[], flags: ReadonlyMap<string, string[]>) => AuthorAction | undefined;
}


/******************* Constants *******************/

const ROLE_FLAGS: Readonly<Record<string, AccessRole>> = { '--sends': 'sends', '--receives': 'receives', '--reads': 'reads', '--writes': 'writes' };

/*keyed by "<noun> <verb>", e.g. "port add"*/
const COMMANDS: Readonly<Record<string, Command>> = {
	'datatype new': {
		usage: 'vgt datatype new <file.arxml> </Package/Name> [--type-of </Path/To/Type>]',
		positional: 2,
		flags: { '--type-of': true },
		build: ([, path = ''], flags) =>
		{
			const typeOf = flags.get('--type-of') ?? [];

			if (typeOf.length > 1)
			{
				return undefined;
			}

			return (typeOf[0] === undefined) ? { kind: 'datatype', path } : { kind: 'datatype', path, typeOf: typeOf[0] };
		},
	},

	'interface new': {
		usage: 'vgt interface new <file.arxml> </Package/Name> --data <Name>:</Path/To/Type> [--data ...]',
		positional: 2,
		flags: { '--data': true },
		build: ([, path = ''], flags) =>
		{
			const data = (flags.get('--data') ?? []).map((value) => /^([^:]+):(\/.+)$/.exec(value));

			if ((data.length === 0) || data.some((match) => match === null))
			{
				return undefined;
			}

			return { kind: 'interface', path, data: data.map((match) => ({ name: match?.[1] ?? '', typePath: match?.[2] ?? '' })) };
		},
	},

	'swc new': {
		usage: 'vgt swc new <file.arxml> </Package/Name>',
		positional: 2,
		flags: {},
		build: ([, path = '']) => ({ kind: 'swc', path }),
	},

	'port add': {
		usage: 'vgt port add <file.arxml> </Path/To/Swc> <Name> (--provides | --requires) </Path/To/Interface>',
		positional: 3,
		flags: { '--provides': true, '--requires': true },
		build: ([, swcPath = '', name = ''], flags) =>
		{
			const provides = flags.get('--provides') ?? [];
			const requires = flags.get('--requires') ?? [];

			/*exactly one of the two, once*/
			if ((provides.length + requires.length) !== 1)
			{
				return undefined;
			}

			const [interfacePath = ''] = [...provides, ...requires];
			return { kind: 'port', swcPath, name, direction: (provides.length === 1) ? 'provided' : 'required', interfacePath };
		},
	},

	'runnable add': {
		usage: 'vgt runnable add <file.arxml> </Path/To/Swc> <Name> [--symbol <CName>] [(--sends | --receives | --reads | --writes) <Port>/<Data> ...]',
		positional: 3,
		flags: { '--symbol': true, '--sends': true, '--receives': true, '--reads': true, '--writes': true },
		build: ([, swcPath = '', name = ''], flags) =>
		{
			const symbols = flags.get('--symbol') ?? [];
			const accesses: (PortData & { role: AccessRole })[] = [];

			for (const [flag, role] of Object.entries(ROLE_FLAGS))
			{
				for (const value of flags.get(flag) ?? [])
				{
					const portData = parsePortData(value);

					if (portData === undefined)
					{
						return undefined;
					}

					accesses.push({ role, ...portData });
				}
			}

			if (symbols.length > 1)
			{
				return undefined;
			}

			return (symbols[0] === undefined) ? { kind: 'runnable', swcPath, name, accesses } : { kind: 'runnable', swcPath, name, symbol: symbols[0], accesses };
		},
	},

	'event add': {
		usage: 'vgt event add <file.arxml> </Path/To/Swc> <Name> (--init | --timing <seconds> | --data-received <Port>/<Data>) --starts <Runnable>',
		positional: 3,
		flags: { '--init': false, '--timing': true, '--data-received': true, '--starts': true },
		build: ([, swcPath = '', name = ''], flags) =>
		{
			const init = flags.get('--init') ?? [];
			const timing = flags.get('--timing') ?? [];
			const received = flags.get('--data-received') ?? [];
			const starts = flags.get('--starts') ?? [];

			/*exactly one trigger and one runnable to start*/
			if (((init.length + timing.length + received.length) !== 1) || (starts.length !== 1))
			{
				return undefined;
			}

			let trigger: EventTrigger | undefined;

			if (init.length === 1)
			{
				trigger = { kind: 'init' };
			}

			else if (timing[0] !== undefined)
			{
				trigger = { kind: 'timing', period: timing[0] };
			}

			else
			{
				const portData = parsePortData(received[0] ?? '');
				trigger = (portData === undefined) ? undefined : { kind: 'dataReceived', ...portData };
			}

			return (trigger === undefined) ? undefined : { kind: 'event', swcPath, name, trigger, starts: starts[0] ?? '' };
		},
	},

	'composition new': {
		usage: 'vgt composition new <file.arxml> </Package/Name>',
		positional: 2,
		flags: {},
		build: ([, path = '']) => ({ kind: 'composition', path }),
	},

	'component add': {
		usage: 'vgt component add <file.arxml> </Path/To/Composition> <Name> --type </Path/To/Swc>',
		positional: 3,
		flags: { '--type': true },
		build: ([, compositionPath = '', name = ''], flags) =>
		{
			const types = flags.get('--type') ?? [];
			return ((types.length !== 1) || (types[0] === undefined)) ? undefined : { kind: 'component', compositionPath, name, typePath: types[0] };
		},
	},

	'connector add': {
		usage: 'vgt connector add <file.arxml> </Path/To/Composition> <Name> --provider <Component>/<Port> --requester <Component>/<Port>',
		positional: 3,
		flags: { '--provider': true, '--requester': true },
		build: ([, compositionPath = '', name = ''], flags) =>
		{
			const providers = flags.get('--provider') ?? [];
			const requesters = flags.get('--requester') ?? [];
			const provider = (providers.length === 1) ? parsePortData(providers[0] ?? '') : undefined;
			const requester = (requesters.length === 1) ? parsePortData(requesters[0] ?? '') : undefined;

			/*both sides, once each: Component/Port uses the same "a/b" shape as Port/Data*/
			if ((provider === undefined) || (requester === undefined))
			{
				return undefined;
			}

			return {
				kind: 'connector', compositionPath, name,
				provider: { component: provider.port, port: provider.data },
				requester: { component: requester.port, port: requester.data },
			};
		},
	},

	'system new': {
		usage: 'vgt system new <file.arxml> </Package/Name> --root </Path/To/Composition>',
		positional: 2,
		flags: { '--root': true },
		build: ([, path = ''], flags) =>
		{
			const root = single(flags, '--root');
			return (root === undefined) ? undefined : { kind: 'system', path, rootPath: root };
		},
	},

	'ecu new': {
		usage: 'vgt ecu new <file.arxml> </Package/Name>',
		positional: 2,
		flags: {},
		build: ([, path = '']) => ({ kind: 'ecu', path }),
	},

	'can new': {
		usage: 'vgt can new <file.arxml> </Package/Name> --baudrate <bit/s> --ecus </Path/To/Ecu>[,...]',
		positional: 2,
		flags: { '--baudrate': true, '--ecus': true },
		build: ([, path = ''], flags) =>
		{
			const baudrate = positive(single(flags, '--baudrate'));
			const ecus = list(single(flags, '--ecus'));
			return ((baudrate === undefined) || (ecus === undefined)) ? undefined : { kind: 'can', path, baudrate, ecuPaths: ecus };
		},
	},

	'signal new': {
		usage: 'vgt signal new <file.arxml> </Package/Name> --length <bits>',
		positional: 2,
		flags: { '--length': true },
		build: ([, path = ''], flags) =>
		{
			const length = positive(single(flags, '--length'));
			return (length === undefined) ? undefined : { kind: 'signal', path, length };
		},
	},

	'pdu new': {
		usage: 'vgt pdu new <file.arxml> </Package/Name> --length <bytes> [--signal </Path/To/Signal>@<startBit> ...]',
		positional: 2,
		flags: { '--length': true, '--signal': true },
		build: ([, path = ''], flags) =>
		{
			const length = positive(single(flags, '--length'));
			const signals = (flags.get('--signal') ?? []).map((value) =>
			{
				const match = /^(\/[^@]+)@(.+)$/.exec(value);
				const startBit = parseInteger(match?.[2]);
				return ((match === null) || (startBit === undefined) || (startBit < 0)) ? undefined : { path: match[1] ?? '', startBit };
			});

			if ((length === undefined) || signals.some((signal) => signal === undefined))
			{
				return undefined;
			}

			return { kind: 'pdu', path, length, signals: signals.filter((signal) => signal !== undefined) };
		},
	},

	'frame new': {
		usage: 'vgt frame new <file.arxml> </Package/Name> --can </Path/To/Cluster> --id <identifier> --pdu </Path/To/Pdu> --sender </Path/To/Ecu> --receivers </Path/To/Ecu>[,...]',
		positional: 2,
		flags: { '--can': true, '--id': true, '--pdu': true, '--sender': true, '--receivers': true },
		build: ([, path = ''], flags) =>
		{
			const canPath = single(flags, '--can');
			const id = parseInteger(single(flags, '--id'));
			const pduPath = single(flags, '--pdu');
			const senderPath = single(flags, '--sender');
			const receiverPaths = list(single(flags, '--receivers'));

			if ((canPath === undefined) || (id === undefined) || (id < 0) || (pduPath === undefined) || (senderPath === undefined) || (receiverPaths === undefined))
			{
				return undefined;
			}

			return { kind: 'frame', path, canPath, id, pduPath, senderPath, receiverPaths };
		},
	},

	'map swc': {
		usage: 'vgt map swc <file.arxml> </Path/To/System> <Component> --ecu </Path/To/Ecu>',
		positional: 3,
		flags: { '--ecu': true },
		build: ([, systemPath = '', component = ''], flags) =>
		{
			const ecuPath = single(flags, '--ecu');
			return (ecuPath === undefined) ? undefined : { kind: 'mapSwc', systemPath, component, ecuPath };
		},
	},

	'map data': {
		usage: 'vgt map data <file.arxml> </Path/To/System> <Component>/<Port>/<Data> --signal </Path/To/SystemSignal>',
		positional: 3,
		flags: { '--signal': true },
		build: ([, systemPath = '', item = ''], flags) =>
		{
			const signalPath = single(flags, '--signal');
			const match = /^([^/]+)\/([^/]+)\/([^/]+)$/.exec(item);

			if ((signalPath === undefined) || (match === null))
			{
				return undefined;
			}

			return { kind: 'mapData', systemPath, component: match[1] ?? '', port: match[2] ?? '', data: match[3] ?? '', signalPath };
		},
	},

	'element remove': {
		usage: 'vgt element remove <file.arxml> </Path/To/Element>',
		positional: 2,
		flags: {},
		build: ([, path = '']) => ({ kind: 'remove', path }),
	},

	'config add': {
		usage: 'vgt config add <file.arxml> </Path/To/New> --def <Definition> [--index <n>]',
		positional: 2,
		flags: { '--def': true, '--index': true },
		build: ([, path = ''], flags) =>
		{
			const definition = single(flags, '--def');
			const indexes = flags.get('--index') ?? [];

			/*[TPS_ECUC_06072] the position of a value whose definition requires an index, a whole number from 0*/
			const index = (indexes.length === 1) ? parseInteger(indexes[0]) : undefined;

			if ((definition === undefined) || (indexes.length > 1) || ((indexes.length === 1) && ((index === undefined) || (index < 0))))
			{
				return undefined;
			}

			return (index === undefined) ? { kind: 'configAdd', path, definition } : { kind: 'configAdd', path, definition, index };
		},
	},

	'config set': {
		usage: 'vgt config set <file.arxml> </Path/To/Container> <Parameter>=<value> [--append]',
		positional: 3,
		flags: { '--append': false },
		build: ([, containerPath = '', item = ''], flags) =>
		{
			const match = /^([^=]+)=(.*)$/.exec(item);
			const append = flags.get('--append') ?? [];

			return ((match === null) || (append.length > 1)) ? undefined : { kind: 'configSet', containerPath, name: match[1] ?? '', value: match[2] ?? '', append: append.length === 1 };
		},
	},

	'config remove': {
		usage: 'vgt config remove <file.arxml> </Path/To/Module-or-Container> [--value <Parameter>]',
		positional: 2,
		flags: { '--value': true },
		build: ([, path = ''], flags) =>
		{
			const values = flags.get('--value') ?? [];

			if (values.length > 1)
			{
				return undefined;
			}

			return (values[0] === undefined) ? { kind: 'configRemove', path } : { kind: 'configRemove', path, value: values[0] };
		},
	},

	'config derive': {
		usage: 'vgt config derive <file.arxml> --ecu </Path/To/Ecu>',
		positional: 1,
		flags: { '--ecu': true },
		build: (_positional, flags) =>
		{
			const ecuPath = single(flags, '--ecu');
			return (ecuPath === undefined) ? undefined : { kind: 'configDerive', ecuPath };
		},
	},
};


/** Usage lines of every authoring command, for vgt's overall usage text */
export const AUTHOR_USAGE: readonly string[] = Object.values(COMMANDS).map((command) => command.usage);


/******************* Functions *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to run one authoring command, e.g. vgt port add ...
 * 	Parameters:                 - args: all arguments, args[0] and args[1] name the command ("port", "add")
 * 								- io: file access and the schema (fakes in tests)
 * 	Returns:                    - CliResult, or undefined when args isn't an authoring command at all
 * 	Preconditions:              - None
 * 	Side effects:               Writes the target file through io.writeFile, but only when the edit breaks nothing
 * 	Post Conditions:            On any error the files stay as they were
 * 	Synch/Asynch:               Synch.
 *************************************************************************************************************/
export function runAuthor(args: readonly string[], io: CliIo): CliResult | undefined
{
	const command = COMMANDS[`${args[0] ?? ''} ${args[1] ?? ''}`];

	if (command === undefined)
	{
		return undefined;
	}

	const parsed = parseArgs(args.slice(2), command);
	const action = (parsed === undefined) ? undefined : command.build(parsed.positional, parsed.flags);

	if ((parsed === undefined) || (action === undefined))
	{
		return { exitCode: 1, output: `Usage: ${command.usage}` };
	}

	const xsdPath = io.findSchema(io.schemaDir);

	if (xsdPath === undefined)
	{
		return { exitCode: 1, output: 'error: the R22-11 schema isn\'t cached yet. Run "vgt schema fetch" first (once, about 9 MB from autosar.org). Editing needs it to put elements in the order AUTOSAR requires.' };
	}

	/*the folder is the project: every .arxml next to the target file is loaded so references resolve*/
	const target = join(dirname(parsed.positional[0] ?? ''), basename(parsed.positional[0] ?? ''));

	try
	{
		const files = io.listArxml(dirname(target)).map((path) => ({ name: path, text: io.readFile(path) }));
		const result = author({ files, target, schema: io.loadSchemaIndex(xsdPath), subtypes: io.loadSubtypes(xsdPath) }, action);

		if (result.issues.length > 0)
		{
			const lines = result.issues.map((issue) => `${issue.file}:${issue.line}:${issue.column}: ${issue.severity}: ${issue.message}`);

			return { exitCode: 1, output: [`error: ${target} was not changed, this edit would break the model:`, ...lines].join('\n') };
		}

		io.writeFile(target, result.text);

		/*derive writes hundreds of values: say what it covers, and list only the choices it made for the user*/
		if (action.kind === 'configDerive')
		{
			const containers = result.written.filter((item) => item.tag === 'ECUC-CONTAINER-VALUE').length;
			const profile = result.written.filter((item) => item.note !== undefined).map((item) => `  ${item.path} = ${item.value ?? ''}  (${item.note ?? ''})`);

			return {
				exitCode: 0,
				output: [
					`Derived the BSW configuration of ${action.ecuPath} into ${target}: EcuC, Com, PduR, CanIf, Can, Det, Os, Rte, EcuM (${containers} containers)`,
					'Virtual-ECU profile values, the extract doesn\'t say these (change them with "vgt config set"):',
					...profile,
				].join('\n'),
			};
		}

		/*a network command writes a lot more than its one element, show all of it so the structure stays visible;
		  ECUC defaults come with their value*/
		const also = result.written.filter((item) => item.path !== result.added.path)
			.map((item) => ((item.value === undefined) ? `  also ${item.tag} ${item.path}` : `  default ${item.path} = ${item.value}`));
		const what = `${result.added.tag} ${result.added.path}${(result.value === undefined) ? '' : ` = ${result.value}`}`;
		const where = { Added: 'to', Set: 'in', Removed: 'from', Derived: 'into' }[result.verb];

		return { exitCode: 0, output: [`${result.verb} ${what} ${where} ${target}`, ...also].join('\n') };
	}

	catch (error)
	{
		return { exitCode: 1, output: `error: ${(error instanceof Error) ? error.message : String(error)}` };
	}
}


/*positional arguments first, then flags; undefined when the count is wrong or a flag is unknown or misses its value*/
function parseArgs(args: readonly string[], command: Command): { positional: string[]; flags: Map<string, string[]> } | undefined
{
	const positional = args.slice(0, command.positional);
	const flags = new Map<string, string[]>();

	if ((positional.length !== command.positional) || positional.some((arg) => arg.startsWith('--')))
	{
		return undefined;
	}

	for (let i = command.positional; i < args.length; i++)
	{
		const flag = args[i] ?? '';
		const takesValue = command.flags[flag];

		if (takesValue === undefined)
		{
			return undefined;
		}

		const value = takesValue ? args[++i] : '';

		if ((value === undefined) || (takesValue && value.startsWith('--')))
		{
			return undefined;
		}

		flags.set(flag, [...(flags.get(flag) ?? []), value]);
	}

	return { positional, flags };
}


/*the one value of a flag given exactly once, else undefined*/
function single(flags: ReadonlyMap<string, string[]>, flag: string): string | undefined
{
	const values = flags.get(flag) ?? [];
	return (values.length === 1) ? values[0] : undefined;
}


/*an integer > 0 (decimal or 0x hex), else undefined*/
function positive(value: string | undefined): number | undefined
{
	const number = parseInteger(value);
	return ((number === undefined) || (number <= 0)) ? undefined : number;
}


/*"a,b,c" -> ['a', 'b', 'c'], undefined if empty or with an empty item*/
function list(value: string | undefined): string[] | undefined
{
	const items = (value === undefined) ? [] : value.split(',');
	return ((items.length === 0) || items.some((item) => item === '')) ? undefined : items;
}


/*"SpeedOut/Speed" -> { port, data }*/
function parsePortData(value: string): PortData | undefined
{
	const match = /^([^/]+)\/([^/]+)$/.exec(value);

	return (match === null) ? undefined : { port: match[1] ?? '', data: match[2] ?? '' };
}
