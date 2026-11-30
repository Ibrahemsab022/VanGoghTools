/***************************************************************************************************
 * @file:           ConfigForms.tsx
 * @brief:          The Configuration tab's fields and forms: one field per parameter or reference, add container/module
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     08:08 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useEffect, useState } from 'react';

import type { AuthorAction, EcucDefinitionInfo, EcucFieldView } from '@vangoghtools/core';
import type { EditResult } from '../design.js';

import { Choice, EditForm, Text } from './DesignForms.js';
import type { Edit } from './DesignForms.js';


/******************* Types *******************/

/** Checks one edit without writing it, the live check while typing */
export type Check = (file: string, action: AuthorAction) => Promise<EditResult>;


/******************* Constants *******************/

/*how long typing pauses before the live check runs, so it doesn't run per key*/
const CHECK_DELAY_MS = 300;

/*the definition kinds that are picked from a list instead of typed*/
const PICKED: ReadonlySet<string> = new Set(['ECUC-ENUMERATION-PARAM-DEF', 'ECUC-BOOLEAN-PARAM-DEF']);


/******************* Helpers *******************/

/*what a definition allows, in one line: "1..*", the range and the default*/
function limitsOf(definition: EcucDefinitionInfo): string
{
	const parts = [`${definition.lower}..${definition.upper ?? '*'}`];

	if ((definition.min !== null) || (definition.max !== null))
	{
		parts.push(`range ${definition.min ?? '-INF'}..${definition.max ?? 'INF'}`);
	}

	if (definition.defaultValue !== null)
	{
		parts.push(`default ${definition.defaultValue}`);
	}

	return parts.join(', ');
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to show the input a definition takes: a select for literals,
 * 								booleans and reference targets, a number or text field otherwise
 * 	Parameters:                 - field: the parameter or reference
 * 								- value, onChange: the draft value
 * 								- onCommit: Enter in a typed field
 * 	Returns:                    - React.JSX.Element: the input
 * 	Synch/Asynch:               Synch.
 */
function Input({ field, value, onChange, onCommit }: { field: EcucFieldView; value: string; onChange: (value: string) => void; onCommit: () => void }): React.JSX.Element
{
	const { definition } = field;

	/*[TPS_ECUC_02036] literals by short name, [TPS_ECUC_02127] booleans as true/false, references by target path*/
	if ((field.kind === 'reference') || PICKED.has(definition.tag))
	{
		const options = (field.kind === 'reference') ? field.candidates : (definition.tag === 'ECUC-BOOLEAN-PARAM-DEF') ? ['true', 'false'] : definition.literals;

		return (
			<select aria-label={definition.name} value={value} onChange={(event) => onChange(event.target.value)}>
				<option value="">(choose)</option>
				{options.map((option) => <option key={option} value={option}>{option}</option>)}
				{((value !== '') && !options.includes(value)) ? <option value={value}>{value}</option> : null}
			</select>
		);
	}

	return (
		<input
			type="text"
			aria-label={definition.name}
			value={value}
			inputMode={((definition.tag === 'ECUC-INTEGER-PARAM-DEF') || (definition.tag === 'ECUC-FLOAT-PARAM-DEF')) ? 'decimal' : 'text'}
			onChange={(event) => onChange(event.target.value)}
			onKeyDown={(event) =>
			{
				if (event.key === 'Enter')
				{
					onCommit();
				}
			}}
		/>
	);
}


/**
 * 	Description:                This Function is used to show one parameter or reference of a container: what its
 * 								definition says (spec ID, description, limits), its values, and an input whose draft is
 * 								checked by the core while typing and saved like vgt config set
 * 	Parameters:                 - file: the file the container is in
 * 								- containerPath: the container
 * 								- field: the parameter or reference with its values
 * 								- edit: runs an edit, check: runs it without writing
 * 	Returns:                    - React.JSX.Element: the field
 * 	Synch/Asynch:               Synch.
 */
export function ConfigField({ file, containerPath, field, edit, check }: { file: string; containerPath: string; field: EcucFieldView; edit: Edit; check: Check }): React.JSX.Element
{
	const { definition, values } = field;
	const single = definition.upper === 1;
	const saved = single ? (values[0] ?? '') : '';
	const [draft, setDraft] = useState(saved);
	const [checked, setChecked] = useState<EditResult | null>(null);

	/*a multi-valued field adds one more value (--append), a single one replaces it*/
	const action = (value: string): AuthorAction => ({ kind: 'configSet', containerPath, name: definition.name, value, append: !single });

	/*the live check: the same edit as saving, without writing, once typing pauses*/
	useEffect(() =>
	{
		if ((draft === saved) || (draft === ''))
		{
			setChecked(null);
			return undefined;
		}

		let current = true;
		const timer = setTimeout(() =>
		{
			void check(file, action(draft)).then((result) => { if (current) { setChecked(result); } });
		}, CHECK_DELAY_MS);

		return () =>
		{
			current = false;
			clearTimeout(timer);
		};
	}, [draft, saved, file, containerPath]);

	const save = (value: string): void =>
	{
		if ((value !== '') && (value !== saved))
		{
			void edit(file, action(value));
		}
	};

	/*a pick is saved right away, a typed value on Enter or when the field is left*/
	const change = (value: string): void =>
	{
		setDraft(value);

		if (single && ((field.kind === 'reference') || PICKED.has(definition.tag)))
		{
			save(value);
		}
	};

	const missing = values.length < definition.lower;

	return (
		<li className="config-field" data-testid={`field-${definition.name}`}>
			<div className="config-field-head">
				<span className="name">{definition.name}</span>{' '}
				{(definition.specId === null) ? null : <span className="spec">[{definition.specId}]</span>}{' '}
				<span className="kind">{limitsOf(definition)}</span>
				{missing ? <span className="missing"> missing (needs at least {definition.lower})</span> : null}
			</div>
			{(definition.description === null) ? null : <div className="kind">{definition.description}</div>}

			{single ? null : (
				<ul className="config-values">
					{values.map((value, index) => <li key={`${index}:${value}`}>{value}</li>)}
				</ul>
			)}

			{(definition.tag === 'ECUC-INSTANCE-REFERENCE-DEF') ? <div className="kind">Instance references can't be set yet (vgt config set doesn't take them either).</div> : (
				<div className="row" onBlur={() => { if (single && !PICKED.has(definition.tag) && (field.kind !== 'reference')) { save(draft); } }}>
					<Input field={field} value={draft} onChange={change} onCommit={() => save(draft)} />
					{single ? null : <button type="button" onClick={() => { save(draft); setDraft(''); }}>Add value</button>}
					{((values.length > 0) && (single ? (definition.lower === 0) : true)) ? (
						<button type="button" className="remove" title={`Remove every ${definition.name} value (vgt config remove --value)`} onClick={() => void edit(file, { kind: 'configRemove', path: containerPath, value: definition.name })}>Remove</button>
					) : null}
				</div>
			)}

			{(checked === null) ? null : (
				<div data-testid={`check-${definition.name}`} className={`config-check ${checked.ok ? 'ok' : 'error'}`}>
					{checked.ok ? 'OK, press Enter to save.' : (checked.issues.length === 0) ? checked.message : checked.issues.map((issue, index) => <div key={index}>{issue.message}</div>)}
				</div>
			)}
		</li>
	);
}


/**
 * 	Description:                This Function is used to show the form that adds a container to a module or container, like vgt config add
 * 	Parameters:                 - file: the holder's file
 * 								- holderPath: the module or container the new one goes into
 * 								- allowed: the container definitions its definition allows there, with how many there are
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function AddContainer({ file, holderPath, allowed, edit }: { file: string; holderPath: string; allowed: readonly (EcucDefinitionInfo & { count: number })[]; edit: Edit }): React.JSX.Element
{
	const [definition, setDefinition] = useState('');
	const [name, setName] = useState('');
	const [index, setIndex] = useState('');

	/*full ones aren't offered, their upperMultiplicity is reached*/
	const open = allowed.filter((item) => (item.upper === null) || (item.count < item.upper));
	const chosen = allowed.find((item) => item.name === definition);

	const submit = async (): Promise<boolean> =>
	{
		const path = `${holderPath}/${name || definition}`;

		/*[TPS_ECUC_06072] the index only when the definition requires one*/
		return edit(file, ((chosen?.requiresIndex ?? false) && (index !== '')) ? { kind: 'configAdd', path, definition, index: Number(index) } : { kind: 'configAdd', path, definition });
	};

	return (
		<EditForm label="Add container" button="Add" submit={submit} reset={() => { setDefinition(''); setName(''); setIndex(''); }}>
			<Choice label="Definition" value={definition} options={open.map((item) => item.name)} onChange={setDefinition} />
			<Text label="Name" value={name} placeholder={definition || 'like the definition'} onChange={setName} />
			{(chosen?.requiresIndex ?? false) ? <Text label="Index" value={index} placeholder="0" onChange={setIndex} /> : null}
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to show the form that adds a module configuration, like vgt config add --def <Module>
 * 	Parameters:                 - definitions: the module definitions VanGoghTools ships
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
export function AddModule({ definitions, edit }: { definitions: readonly string[]; edit: Edit }): React.JSX.Element
{
	const [definition, setDefinition] = useState('');
	const [path, setPath] = useState('');
	const [file, setFile] = useState('');

	return (
		<EditForm label="Add module" button="Add" submit={() => edit(file, { kind: 'configAdd', path, definition })} reset={() => { setDefinition(''); setPath(''); setFile(''); }}>
			<Choice label="Module" value={definition} options={definitions} onChange={setDefinition} />
			<Text label="Path" value={path} placeholder="/MyEcu_Bsw/Com" onChange={setPath} />
			<Text label="File" value={file} placeholder="MyEcu_Bsw.arxml" onChange={setFile} />
		</EditForm>
	);
}
