/***************************************************************************************************
 * @file:           Config.tsx
 * @brief:          The Configuration tab: the module tree, a container's parameter form, derive and generate
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     09:02 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useState } from 'react';

import { Trash2 } from 'lucide-react';

import type { AuthorAction, EcucContainerView, EcucModuleView } from '@vangoghtools/core';
import type { Config as ConfigModel, GenerateResult } from '../config.js';
import type { EditResult } from '../design.js';
import type { Project } from '../project.js';

import { AddContainer, AddModule, ConfigField } from './ConfigForms.js';
import type { Check } from './ConfigForms.js';
import { Choice, EditForm, Text } from './DesignForms.js';
import type { Edit } from './DesignForms.js';


/******************* Helpers *******************/

/*the package a module configuration is in, /DoorEcu_Bsw for /DoorEcu_Bsw/Com*/
function packageOf(path: string): string
{
	return path.slice(0, path.lastIndexOf('/'));
}


/*a module or container anywhere in the configuration, by path*/
function find(modules: readonly EcucModuleView[], path: string): EcucModuleView | EcucContainerView | undefined
{
	const walk = (list: readonly EcucContainerView[]): EcucContainerView | undefined =>
	{
		for (const item of list)
		{
			const found = (item.path === path) ? item : walk(item.containers);

			if (found !== undefined)
			{
				return found;
			}
		}

		return undefined;
	};

	return modules.find((module) => module.path === path) ?? walk(modules.flatMap((module) => module.containers));
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to show one module or container in the tree, with what's inside it
 * 								(a click on its name selects it, the arrow folds it)
 * 	Parameters:                 - item: the module or container
 * 								- selected, onSelect: which one the form shows
 * 								- edit: runs the remove
 * 	Returns:                    - React.JSX.Element: a list item
 * 	Synch/Asynch:               Synch.
 */
function TreeItem({ item, selected, onSelect, edit }: { item: EcucModuleView | EcucContainerView; selected: string | null; onSelect: (path: string) => void; edit: Edit }): React.JSX.Element
{
	const label = (
		<>
			{/*inside a summary a click would also fold or unfold, selecting only unfolds (below)*/}
			<button type="button" className="pick" aria-pressed={selected === item.path} onClick={(event) => { event.preventDefault(); onSelect(item.path); }}>{item.name}</button>{' '}
			<span className="kind">{item.definition?.name ?? '(no definition)'}</span>
			<button type="button" className="remove" aria-label={`Remove ${item.path}`} title={`Remove ${item.path} from ${item.file} (vgt config remove)`} onClick={() => void edit(item.file, { kind: 'configRemove', path: item.path })}><Trash2 size={13} aria-hidden="true" /></button>
		</>
	);

	if (item.containers.length === 0)
	{
		return <li data-path={item.path}>{label}</li>;
	}

	return (
		<li data-path={item.path}>
			{/*modules start unfolded, a container unfolds when it or something inside it is selected*/}
			<details open={!('fields' in item) || ((selected !== null) && ((selected === item.path) || selected.startsWith(`${item.path}/`)))}>
				<summary>{label}</summary>
				<ul>{item.containers.map((child) => <TreeItem key={child.path} item={child} selected={selected} onSelect={onSelect} edit={edit} />)}</ul>
			</details>
		</li>
	);
}


/**
 * 	Description:                This Function is used to show the selected module or container: its definition, its
 * 								fields (containers only) and the form that adds a container inside it
 * 	Parameters:                 - item: the module or container
 * 								- edit, check: run an edit, or check it without writing
 * 	Returns:                    - React.JSX.Element: the details
 * 	Synch/Asynch:               Synch.
 */
function Details({ item, edit, check }: { item: EcucModuleView | EcucContainerView; edit: Edit; check: Check }): React.JSX.Element
{
	const fields = ('fields' in item) ? item.fields : [];

	return (
		<section className="details" aria-label={`Container ${item.name}`}>
			<h2>{item.name} <span className="kind">{item.path} in {item.file}</span></h2>
			{(item.definition === null) ? <p className="error">Its DEFINITION-REF doesn't resolve, so there's no form for it. The Problems list in the Model tab says why [constr_3591, constr_3592].</p> : (
				<p className="kind">
					{item.definition.path}{(item.definition.specId === null) ? '' : ` [${item.definition.specId}]`}
					{(item.definition.description === null) ? '' : `: ${item.definition.description}`}
				</p>
			)}

			{(fields.length === 0) ? null : (
				<>
					<h3>Parameters and references</h3>
					{/*keyed by the values, so a saved or refused edit starts the field from the file again*/}
					<ul className="config-fields">
						{fields.map((field) => <ConfigField key={`${item.path}/${field.definition.name}=${field.values.join('|')}`} file={item.file} containerPath={item.path} field={field} edit={edit} check={check} />)}
					</ul>
				</>
			)}

			{(item.allowed.length === 0) ? null : (
				<div className="forms" key={item.path}>
					<AddContainer file={item.file} holderPath={item.path} allowed={item.allowed} edit={edit} />
				</div>
			)}
		</section>
	);
}


/**
 * 	Description:                This Function is used to show the form that derives an ECU's configuration, like vgt config derive
 * 	Parameters:                 - config: the ECUs to pick from
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
function Derive({ config, edit }: { config: ConfigModel; edit: Edit }): React.JSX.Element
{
	const [ecu, setEcu] = useState('');
	const [file, setFile] = useState('');
	const name = ecu.split('/').pop() ?? '';

	/*[TPS_SYST_01140] what an ECU sends and receives comes from its extract, derive writes a new <Ecu>_Bsw file from it*/
	return (
		<EditForm open label="Derive configuration" button="Derive" submit={() => edit(file || `${name}_Bsw.arxml`, { kind: 'configDerive', ecuPath: ecu })} reset={() => { setEcu(''); setFile(''); }}>
			<Choice label="ECU" value={ecu} options={config.ecus.map((item) => item.path)} onChange={setEcu} />
			<Text label="File" value={file} placeholder={(name === '') ? 'MyEcu_Bsw.arxml' : `${name}_Bsw.arxml`} onChange={setFile} />
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to show the form that generates one ECU package: vgt generate
 * 								contract, config, rte and build in the example layout
 * 	Parameters:                 - packages: the packages that hold module configurations
 * 								- onResult: gets what generate did
 * 	Returns:                    - React.JSX.Element: the form
 * 	Synch/Asynch:               Synch.
 */
function Generate({ packages, onResult }: { packages: readonly string[]; onResult: (result: GenerateResult, project: Project | null) => void }): React.JSX.Element
{
	const [pkg, setPkg] = useState('');
	const [make, setMake] = useState(false);

	const submit = async (): Promise<boolean> =>
	{
		const answer = await window.vgt.generate(pkg, make);

		onResult(answer.result, answer.project);
		return answer.result.ok;
	};

	return (
		<EditForm open label="Generate" button="Generate" submit={submit} reset={() => setPkg('')}>
			<Choice label="Package" value={pkg} options={packages} onChange={setPkg} />
			<span className="kind">gen/, bsw/&lt;Ecu&gt;, rte/&lt;Ecu&gt;, build/&lt;Ecu&gt;</span>
			{/*vgt build: make compiles the build folder into the ECU's executable, which the Simulation tab runs*/}
			<label className="check"><input type="checkbox" aria-label="Build with make" checked={make} onChange={(event) => setMake(event.target.checked)} /> Build with make</label>
		</EditForm>
	);
}


/**
 * 	Description:                This Function is used to show the Configuration tab of the open project
 * 	Parameters:                 - project: the loaded project
 * 								- onProject: gets the project reloaded after an edit or generate, so every tab shows the change
 * 	Returns:                    - React.JSX.Element: the tab
 * 	Preconditions:              - None
 * 	Side effects:               Edits and generate go to the main process, which writes the files
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function Config({ project, onProject }: { project: Extract<Project, { kind: 'loaded' }>; onProject: (project: Project) => void }): React.JSX.Element
{
	const [selected, setSelected] = useState<string | null>(null);
	const [result, setResult] = useState<EditResult | null>(null);
	const [generated, setGenerated] = useState<GenerateResult | null>(null);
	const { config } = project;
	const packages = [...new Set(config.modules.map((module) => packageOf(module.path)))];

	const edit = async (file: string, action: AuthorAction): Promise<boolean> =>
	{
		const answer = await window.vgt.editProject(file, action);

		setResult(answer.result);
		setGenerated(null);

		if (answer.project !== null)
		{
			onProject(answer.project);
		}

		return answer.result.ok;
	};

	const check: Check = (file, action) => window.vgt.checkEdit(file, action);

	/*a removed container's form goes away with it*/
	const item = (selected === null) ? undefined : find(config.modules, selected);

	return (
		<section className="design config">
			<nav className="design-lists" aria-label="Module tree">
				{packages.map((pkg) => (
					<div key={pkg}>
						<h3>{pkg}</h3>
						<ul className="config-tree">
							{config.modules.filter((module) => packageOf(module.path) === pkg).map((module) => <TreeItem key={module.path} item={module} selected={selected} onSelect={setSelected} edit={edit} />)}
						</ul>
					</div>
				))}
				{(packages.length === 0) ? <p className="kind">No module configuration yet. Derive one from an ECU, or add a module.</p> : null}
			</nav>

			<div className="design-main">
				{(result === null) ? null : (
					<div data-testid="edit-result" className={`edit-result ${result.ok ? 'ok' : 'error'}`}>
						<p>{result.message}</p>
						{(result.issues.length === 0) ? null : <ul>{result.issues.map((issue, index) => <li key={index}>{issue.file}:{issue.line}:{issue.column}: {issue.message}</li>)}</ul>}
					</div>
				)}
				{(generated === null) ? null : (
					<div data-testid="generate-result" className={`edit-result ${generated.ok ? 'ok' : 'error'}`}>
						{generated.lines.map((line, index) => <p key={index}>{line}</p>)}
						{(generated.issues.length === 0) ? null : <ul>{generated.issues.map((issue, index) => <li key={index}>{issue.file}:{issue.line}:{issue.column}: {issue.message}</li>)}</ul>}
					</div>
				)}

				{(item === undefined) ? null : <Details item={item} edit={edit} check={check} />}
				{((item === undefined) && (packages.length > 0)) ? <p className="hint empty-state">Pick a module or container on the left to see and set its parameters.</p> : null}

				<div className="forms">
					<Derive config={config} edit={edit} />
					<Generate packages={packages} onResult={(answer, reloaded) => { setGenerated(answer); setResult(null); if (reloaded !== null) { onProject(reloaded); } }} />
					<AddModule definitions={config.moduleDefinitions} edit={edit} />
				</div>
			</div>
		</section>
	);
}
