/***************************************************************************************************
 * @file:           DesignForms.tsx
 * @brief:          The Design tab's forms, one per vgt command (datatype new, interface new, swc new, port add, ...)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           29-11-2026
 * Last Update:     03:25 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useState } from 'react';

import { Plus } from 'lucide-react';

import type { AccessRole, AuthorAction } from '@vangoghtools/core';
import type { Design } from '../design.js';


/******************* Types *******************/

/** Runs one edit in a file of the project, resolves to true when it was written */
export type Edit = (file: string, action: AuthorAction) => Promise<boolean>;

type DesignComponent = Design['components'][number];
type DesignComposition = Design['compositions'][number];


/******************* Constants *******************/

const ROLES: readonly AccessRole[] = ['sends', 'receives', 'reads', 'writes'];


/******************* Helpers *******************/

/*the last short name of a path, what a new element is called*/
function lastName(path: string): string
{
	return path.split('/').pop() ?? '';
}


/*"Port/Data" for every data element behind a component's ports, what --sends and friends take*/
function portDataOf(swc: DesignComponent, design: Design): string[]
{
	return swc.ports.flatMap((port) =>
		(design.interfaces.find((item) => item.path === port.interfacePath)?.data ?? []).map((data) => `${port.name}/${data.name}`));
}


/*"Component/Port" for each port of a composition's components that goes one way, what --provider/--requester take*/
function endsOf(composition: DesignComposition, design: Design, direction: 'provided' | 'required'): string[]
{
	return composition.components.flatMap((component) =>
		(design.components.find((swc) => swc.path === component.typePath)?.ports ?? [])
			.filter((port) => port.direction === direction).map((port) => `${component.name}/${port.name}`));
}


/*"A/B" -> two names; the form only offers values of that shape*/
function split(value: string): [string, string]
{
	const [first = '', second = ''] = value.split('/');
	return [first, second];
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to show one form with its fields and a button that runs it, folded to its name until it's opened
 * 	Parameters:                 - label: the form's name, also how tests find it
 * 								- open: starts unfolded (forms you use every time, or one already filled in)
 * 								- button: the button's text
 * 								- submit: builds and runs the edit, resolves to true when it was written (the form then clears)
 * 								- reset: clears the fields
 * 								- children: the fields
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function EditForm({ label, button, submit, reset, open = false, children }: { label: string; button: string; submit: () => Promise<boolean>; reset: () => void; open?: boolean; children: React.ReactNode }): React.JSX.Element
{
	return (
		<details className="form-card" open={open}>
			{/*a plus on the ones that add something and start folded*/}
			<summary>{open ? null : <Plus size={14} aria-hidden="true" />}{label}</summary>
			<form
				aria-label={label}
				className="edit-form"
				onSubmit={(event) =>
				{
					event.preventDefault();
					void submit().then((ok) => { if (ok) { reset(); } });
				}}
			>
				{children}
				<button type="submit">{button}</button>
			</form>
		</details>
	);
}


/**
 * 	Description:                This Function is used to show a select of paths or names, with a "choose" entry first
 * 	Parameters:                 - label, value, onChange: the field
 * 								- options: what can be chosen
 * 	Returns:                    - React.JSX.Element: the labelled select
 * 	Synch/Asynch:               Synch.
 */
export function Choice({ label, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (value: string) => void }): React.JSX.Element
{
	/*the select gets its own name too: the wrapping label's would also take in the text of every option*/
	return (
		<label>
			{label}{' '}
			<select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
				<option value="">(choose)</option>
				{options.map((option) => <option key={option} value={option}>{option}</option>)}
			</select>
		</label>
	);
}


/**
 * 	Description:                This Function is used to show a labelled text field
 * 	Parameters:                 - label, value, onChange: the field
 * 								- placeholder: an example of what goes in
 * 	Returns:                    - React.JSX.Element: the labelled input
 * 	Synch/Asynch:               Synch.
 */
export function Text({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (value: string) => void }): React.JSX.Element
{
	return <label>{label} <input type="text" aria-label={label} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>;
}


/**
 * 	Description:                This Function is used to add a data type, like vgt datatype new
 * 	Parameters:                 - design: the model, for the types it can redefine and the file it goes into
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function NewDataType({ design, edit }: { design: Design; edit: Edit }): React.JSX.Element
{
	const [path, setPath] = useState('');
	const [typeOf, setTypeOf] = useState('');
	const [file, setFile] = useState('');
	const fallback = design.dataTypes[0]?.file ?? 'DataTypes.arxml';

	return (
		<EditForm
			label="New data type"
			button="Add"
			submit={() => edit(file || fallback, (typeOf === '') ? { kind: 'datatype', path } : { kind: 'datatype', path, typeOf })}
			reset={() => { setPath(''); setTypeOf(''); }}
		>
			<Text label="Path" value={path} placeholder="/DataTypes/uint8" onChange={setPath} />
			<Choice label="Type of" value={typeOf} options={design.dataTypes.map((type) => type.path)} onChange={setTypeOf} />
			<Text label="File" value={file} placeholder={fallback} onChange={setFile} />
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to add a sender/receiver interface with its data elements, like vgt interface new
 * 	Parameters:                 - design: the model, for the data types and the file it goes into
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function NewInterface({ design, edit }: { design: Design; edit: Edit }): React.JSX.Element
{
	const [path, setPath] = useState('');
	const [data, setData] = useState([{ name: '', typePath: '' }]);
	const [file, setFile] = useState('');
	const fallback = design.interfaces[0]?.file ?? 'Interfaces.arxml';
	const change = (index: number, item: { name: string; typePath: string }): void => setData(data.map((old, at) => ((at === index) ? item : old)));

	return (
		<EditForm
			label="New interface"
			button="Add"
			submit={() => edit(file || fallback, { kind: 'interface', path, data })}
			reset={() => { setPath(''); setData([{ name: '', typePath: '' }]); }}
		>
			<Text label="Path" value={path} placeholder="/Interfaces/Speed_If" onChange={setPath} />
			{data.map((item, index) => (
				<span key={index} className="row">
					<Text label={`Data ${index + 1} name`} value={item.name} onChange={(name) => change(index, { ...item, name })} />
					<Choice label={`Data ${index + 1} type`} value={item.typePath} options={design.dataTypes.map((type) => type.path)} onChange={(typePath) => change(index, { ...item, typePath })} />
				</span>
			))}
			<button type="button" onClick={() => setData([...data, { name: '', typePath: '' }])}>Add data element</button>
			<Text label="File" value={file} placeholder={fallback} onChange={setFile} />
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to add a SWC or a composition, like vgt swc new / vgt composition new
 * 	Parameters:                 - design: the model, for the file a composition goes into
 * 								- kind: which of the two
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function NewType({ design, kind, edit }: { design: Design; kind: 'swc' | 'composition'; edit: Edit }): React.JSX.Element
{
	const [path, setPath] = useState('');
	const [file, setFile] = useState('');

	/*the examples keep one file per SWC, named after it, and all compositions in one*/
	const fallback = (kind === 'swc') ? `${lastName(path) || '<Name>'}.arxml` : (design.compositions[0]?.file ?? 'Composition.arxml');

	return (
		<EditForm
			label={(kind === 'swc') ? 'New component' : 'New composition'}
			button="Add"
			submit={() => edit(file || fallback, { kind, path })}
			reset={() => { setPath(''); setFile(''); }}
		>
			<Text label="Path" value={path} placeholder={(kind === 'swc') ? '/Swcs/SpeedSensor' : '/Compositions/Car'} onChange={setPath} />
			<Text label="File" value={file} placeholder={fallback} onChange={setFile} />
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to add a port to a SWC, like vgt port add
 * 	Parameters:                 - swc: the SWC, the port goes into its file
 * 								- design: the model, for the interfaces
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function AddPort({ swc, design, edit }: { swc: DesignComponent; design: Design; edit: Edit }): React.JSX.Element
{
	const [name, setName] = useState('');
	const [direction, setDirection] = useState<'provided' | 'required'>('provided');
	const [interfacePath, setInterfacePath] = useState('');

	return (
		<EditForm
			label="Add port"
			button="Add"
			submit={() => edit(swc.file, { kind: 'port', swcPath: swc.path, name, direction, interfacePath })}
			reset={() => { setName(''); setInterfacePath(''); }}
		>
			<Text label="Name" value={name} placeholder="SpeedOut" onChange={setName} />
			<label>
				Direction{' '}
				<select aria-label="Direction" value={direction} onChange={(event) => setDirection(event.target.value as 'provided' | 'required')}>
					<option value="provided">provides (P-port)</option>
					<option value="required">requires (R-port)</option>
				</select>
			</label>
			<Choice label="Interface" value={interfacePath} options={design.interfaces.map((item) => item.path)} onChange={setInterfacePath} />
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to add a runnable and the data it sends, receives, reads or writes, like vgt runnable add
 * 	Parameters:                 - swc: the SWC, the runnable goes into its behavior
 * 								- design: the model, for the data behind its ports
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function AddRunnable({ swc, design, edit }: { swc: DesignComponent; design: Design; edit: Edit }): React.JSX.Element
{
	const [name, setName] = useState('');
	const [symbol, setSymbol] = useState('');
	const [accesses, setAccesses] = useState<{ role: AccessRole; portData: string }[]>([]);
	const options = portDataOf(swc, design);
	const change = (index: number, item: { role: AccessRole; portData: string }): void => setAccesses(accesses.map((old, at) => ((at === index) ? item : old)));

	const submit = (): Promise<boolean> =>
	{
		const list = accesses.map((item) => { const [port, data] = split(item.portData); return { role: item.role, port, data }; });

		return edit(swc.file, { kind: 'runnable', swcPath: swc.path, name, ...((symbol === '') ? {} : { symbol }), accesses: list });
	};

	return (
		<EditForm label="Add runnable" button="Add" submit={submit} reset={() => { setName(''); setSymbol(''); setAccesses([]); }}>
			<Text label="Name" value={name} placeholder={`${swc.name}_Run`} onChange={setName} />
			<Text label="Symbol" value={symbol} placeholder="(the name)" onChange={setSymbol} />
			{accesses.map((item, index) => (
				<span key={index} className="row">
					<label>
						{`Access ${index + 1} role`}{' '}
						<select aria-label={`Access ${index + 1} role`} value={item.role} onChange={(event) => change(index, { ...item, role: event.target.value as AccessRole })}>
							{ROLES.map((role) => <option key={role} value={role}>{role}</option>)}
						</select>
					</label>
					<Choice label={`Access ${index + 1} data`} value={item.portData} options={options} onChange={(portData) => change(index, { ...item, portData })} />
				</span>
			))}
			<button type="button" onClick={() => setAccesses([...accesses, { role: 'sends', portData: '' }])}>Add data access</button>
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to add an event that starts a runnable, like vgt event add
 * 	Parameters:                 - swc: the SWC, the event goes into its behavior
 * 								- design: the model, for the data behind its ports
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function AddEvent({ swc, design, edit }: { swc: DesignComponent; design: Design; edit: Edit }): React.JSX.Element
{
	const [name, setName] = useState('');
	const [trigger, setTrigger] = useState<'init' | 'timing' | 'dataReceived'>('timing');
	const [period, setPeriod] = useState('');
	const [portData, setPortData] = useState('');
	const [starts, setStarts] = useState('');

	const submit = (): Promise<boolean> =>
	{
		const [port, data] = split(portData);
		const chosen = (trigger === 'init') ? { kind: trigger } : ((trigger === 'timing') ? { kind: trigger, period } : { kind: trigger, port, data });

		return edit(swc.file, { kind: 'event', swcPath: swc.path, name, trigger: chosen, starts });
	};

	return (
		<EditForm label="Add event" button="Add" submit={submit} reset={() => { setName(''); setPeriod(''); setPortData(''); setStarts(''); }}>
			<Text label="Name" value={name} placeholder="Ev_10ms" onChange={setName} />
			<label>
				Trigger{' '}
				<select aria-label="Trigger" value={trigger} onChange={(event) => setTrigger(event.target.value as 'init' | 'timing' | 'dataReceived')}>
					<option value="timing">timing</option>
					<option value="init">init</option>
					<option value="dataReceived">data received</option>
				</select>
			</label>
			{(trigger === 'timing') ? <Text label="Period (s)" value={period} placeholder="0.01" onChange={setPeriod} /> : null}
			{(trigger === 'dataReceived') ? <Choice label="Data" value={portData} options={portDataOf(swc, design)} onChange={setPortData} /> : null}
			<Choice label="Starts" value={starts} options={swc.runnables.map((runnable) => runnable.name)} onChange={setStarts} />
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to add a component (a use of a SWC type) to a composition, like vgt component add
 * 	Parameters:                 - composition: where it goes, into its file
 * 								- design: the model, for the SWC types
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function AddComponent({ composition, design, edit }: { composition: DesignComposition; design: Design; edit: Edit }): React.JSX.Element
{
	const [name, setName] = useState('');
	const [typePath, setTypePath] = useState('');

	return (
		<EditForm
			label="Add component"
			button="Add"
			submit={() => edit(composition.file, { kind: 'component', compositionPath: composition.path, name, typePath })}
			reset={() => { setName(''); setTypePath(''); }}
		>
			<Text label="Name" value={name} placeholder="Sensor" onChange={setName} />
			<Choice label="Type" value={typePath} options={design.components.map((swc) => swc.path)} onChange={setTypePath} />
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to wire a provided port to a required one, like vgt connector add
 * 	Parameters:                 - composition: where it goes, into its file
 * 								- design: the model, for the components' ports
 * 								- edit: runs the edit
 * 								- initial: provider and requester picked already (a connection drawn in the diagram)
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function AddConnector({ composition, design, edit, initial }: { composition: DesignComposition; design: Design; edit: Edit; initial?: { provider: string; requester: string } }): React.JSX.Element
{
	const [name, setName] = useState('');
	const [provider, setProvider] = useState(initial?.provider ?? '');
	const [requester, setRequester] = useState(initial?.requester ?? '');

	const submit = (): Promise<boolean> =>
	{
		const [pc, pp] = split(provider);
		const [rc, rp] = split(requester);

		return edit(composition.file, { kind: 'connector', compositionPath: composition.path, name, provider: { component: pc, port: pp }, requester: { component: rc, port: rp } });
	};

	return (
		<EditForm label="Add connector" button="Add" submit={submit} reset={() => { setName(''); setProvider(''); setRequester(''); }} open={initial !== undefined}>
			<Text label="Name" value={name} placeholder="SpeedLink" onChange={setName} />
			<Choice label="Provider" value={provider} options={endsOf(composition, design, 'provided')} onChange={setProvider} />
			<Choice label="Requester" value={requester} options={endsOf(composition, design, 'required')} onChange={setRequester} />
		</EditForm>
	);
}
