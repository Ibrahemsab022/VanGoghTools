/***************************************************************************************************
 * @file:           Design.tsx
 * @brief:          The Design tab: data types, interfaces, components, compositions and the network, with forms to add and buttons to remove
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     09:13 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useState } from 'react';

import { Trash2 } from 'lucide-react';

import type { AuthorAction, ModelIssue } from '@vangoghtools/core';
import type { Design as DesignModel, EditResult } from '../design.js';
import type { Project } from '../project.js';

import { CompositionDiagram } from './CompositionDiagram.js';
import { AddComponent, AddConnector, AddEvent, AddPort, AddRunnable, EditForm, MapComponent, MapData, NewCan, NewDataType, NewEcu, NewFrame, NewInterface, NewPdu, NewSignal, NewSystem, NewType } from './DesignForms.js';
import type { Edit } from './DesignForms.js';


/******************* Types *******************/

/** What the right side shows: one component or composition, or nothing */
type Selection = { kind: 'component' | 'composition'; path: string } | null;


/******************* Components *******************/

/**
 * 	Description:                This Function is used to show a button that removes one element, like vgt element remove
 * 	Parameters:                 - file: the file the element is in
 * 								- path: the element's path
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the button
 * 	Synch/Asynch:               Synch.
 */
function Remove({ file, path, edit }: { file: string; path: string; edit: Edit }): React.JSX.Element
{
	return <button type="button" className="remove" aria-label={`Remove ${path}`} title={`Remove ${path} from ${file}`} onClick={() => void edit(file, { kind: 'remove', path })}><Trash2 size={13} aria-hidden="true" /></button>;
}


/**
 * 	Description:                This Function is used to show what the last edit did, or why it was refused and what it would break
 * 	Parameters:                 - result: the last edit's result, null before the first one
 * 	Returns:                    - React.JSX.Element | null: the message area
 * 	Synch/Asynch:               Synch.
 */
function Result({ result }: { result: EditResult | null }): React.JSX.Element | null
{
	if (result === null)
	{
		return null;
	}

	return (
		<div data-testid="edit-result" className={`edit-result ${result.ok ? 'ok' : 'error'}`}>
			<p>{result.message}</p>
			{(result.issues.length === 0) ? null : (
				<ul>{result.issues.map((issue: ModelIssue, index) => <li key={index}>{issue.file}:{issue.line}:{issue.column}: {issue.message}</li>)}</ul>
			)}
		</div>
	);
}


/**
 * 	Description:                This Function is used to show the details of one SWC: its ports, runnables and events, and the forms that add to it
 * 	Parameters:                 - swc: the SWC
 * 								- design: the model
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the details
 * 	Synch/Asynch:               Synch.
 */
function ComponentDetails({ swc, design, edit }: { swc: DesignModel['components'][number]; design: DesignModel; edit: Edit }): React.JSX.Element
{
	return (
		<section className="details" aria-label={`Component ${swc.name}`}>
			<h2>{swc.name} <span className="kind">{swc.path} in {swc.file}</span></h2>

			<h3>Ports</h3>
			<ul>
				{swc.ports.map((port) => (
					<li key={port.path}>
						{port.name} <span className="kind">{(port.direction === 'provided') ? 'provides' : 'requires'} {port.interfacePath ?? '(no interface)'}</span>
						<Remove file={swc.file} path={port.path} edit={edit} />
					</li>
				))}
			</ul>

			<h3>Runnables</h3>
			<ul>
				{swc.runnables.map((runnable) => (
					<li key={runnable.path}>
						{runnable.name} <span className="kind">{runnable.accesses.map((access) => `${access.role} ${access.port}/${access.data}`).join(', ')}</span>
						<Remove file={swc.file} path={runnable.path} edit={edit} />
					</li>
				))}
			</ul>

			<h3>Events</h3>
			<ul>
				{swc.events.map((event) => (
					<li key={event.path}>
						{event.name} <span className="kind">{event.kind}{(event.period === null) ? '' : ` ${event.period} s`}, starts {event.starts ?? '(nothing)'}</span>
						<Remove file={swc.file} path={event.path} edit={edit} />
					</li>
				))}
			</ul>

			{/*keyed by the SWC, so switching to another one starts the forms empty*/}
			<div className="forms" key={swc.path}>
				<AddPort swc={swc} design={design} edit={edit} />
				<AddRunnable swc={swc} design={design} edit={edit} />
				<AddEvent swc={swc} design={design} edit={edit} />
			</div>
		</section>
	);
}


/**
 * 	Description:                This Function is used to show the details of one composition: its diagram, components and connectors, and the forms that add to it
 * 	Parameters:                 - composition: the composition
 * 								- design: the model
 * 								- edit: runs the edit
 * 	Returns:                    - React.JSX.Element: the details
 * 	Synch/Asynch:               Synch.
 */
function CompositionDetails({ composition, design, edit }: { composition: DesignModel['compositions'][number]; design: DesignModel; edit: Edit }): React.JSX.Element
{
	/*a connection drawn in the diagram, waiting for its name in the connector form*/
	const [drawn, setDrawn] = useState<{ provider: string; requester: string } | null>(null);

	/*one remove after the other, each sees the file the one before wrote; the first refusal stops the rest*/
	const remove = async (paths: string[]): Promise<void> =>
	{
		for (const path of paths)
		{
			if (!await edit(composition.file, { kind: 'remove', path }))
			{
				break;
			}
		}
	};

	const end = (side: { component: string; port: string } | null): string => ((side === null) ? '?' : `${side.component}/${side.port}`);

	return (
		<section className="details" aria-label={`Composition ${composition.name}`}>
			<h2>{composition.name} <span className="kind">{composition.path} in {composition.file}</span></h2>

			<CompositionDiagram composition={composition} design={design} onConnect={(provider, requester) => setDrawn({ provider, requester })} onRemove={(paths) => void remove(paths)} />

			<h3>Components</h3>
			<ul>
				{composition.components.map((component) => (
					<li key={component.path}>
						{component.name} <span className="kind">{component.typePath ?? '(no type)'}</span>
						<Remove file={composition.file} path={component.path} edit={edit} />
					</li>
				))}
			</ul>

			<h3>Connectors</h3>
			<ul>
				{composition.connectors.map((connector) => (
					<li key={connector.path}>
						{connector.name} <span className="kind">{end(connector.provider)} → {end(connector.requester)}</span>
						<Remove file={composition.file} path={connector.path} edit={edit} />
					</li>
				))}
			</ul>

			<div className="forms" key={composition.path}>
				<AddComponent composition={composition} design={design} edit={edit} />
				{/*keyed by the drawn connection, so a new drag fills the form again*/}
				<AddConnector key={(drawn === null) ? '' : `${drawn.provider}>${drawn.requester}`} composition={composition} design={design} edit={edit} {...((drawn === null) ? {} : { initial: drawn })} />
			</div>
		</section>
	);
}


/**
 * 	Description:                This Function is used to show the Design tab of the open project
 * 	Parameters:                 - project: the loaded project
 * 								- onProject: gets the project reloaded after an edit, so every tab shows the change
 * 	Returns:                    - React.JSX.Element: the tab
 * 	Preconditions:              - None
 * 	Side effects:               Edits go to the main process, which writes the files
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function Design({ project, onProject }: { project: Extract<Project, { kind: 'loaded' }>; onProject: (project: Project) => void }): React.JSX.Element
{
	const [selection, setSelection] = useState<Selection>(null);
	const [result, setResult] = useState<EditResult | null>(null);
	const { design } = project;
	const { network } = design;

	const edit = async (file: string, action: AuthorAction): Promise<boolean> =>
	{
		const answer = await window.vgt.editProject(file, action);

		setResult(answer.result);

		if (answer.project !== null)
		{
			onProject(answer.project);
		}

		return answer.result.ok;
	};

	const generateContract = async (): Promise<boolean> =>
	{
		const answer = await window.vgt.generateContract();

		setResult({ ok: answer.ok, message: answer.lines.join('\n'), issues: answer.issues });
		return answer.ok;
	};

	/*a removed element's details go away with it*/
	const swc = (selection?.kind === 'component') ? design.components.find((item) => item.path === selection.path) : undefined;
	const composition = (selection?.kind === 'composition') ? design.compositions.find((item) => item.path === selection.path) : undefined;
	const pick = (kind: 'component' | 'composition', path: string): React.JSX.Element =>
		<button type="button" className="pick" aria-pressed={selection?.path === path} onClick={() => setSelection({ kind, path })}>{path.split('/').pop()}</button>;

	return (
		<section className="design">
			<nav className="design-lists">
				<h3>Data types</h3>
				<ul>
					{design.dataTypes.map((type) => (
						<li key={type.path} title={`${type.path} in ${type.file}`}>
							{type.name} {(type.typeOf === null) ? null : <span className="kind">→ {type.typeOf.split('/').pop()}</span>}
							<Remove file={type.file} path={type.path} edit={edit} />
						</li>
					))}
				</ul>

				<h3>Interfaces</h3>
				<ul>
					{design.interfaces.map((item) => (
						<li key={item.path} title={`${item.path} in ${item.file}`}>
							{item.name} <Remove file={item.file} path={item.path} edit={edit} />
							<ul>
								{item.data.map((data) => (
									<li key={data.path}>{data.name} <span className="kind">{data.typePath?.split('/').pop() ?? '?'}</span> <Remove file={item.file} path={data.path} edit={edit} /></li>
								))}
							</ul>
						</li>
					))}
				</ul>

				<h3>Components</h3>
				<ul>{design.components.map((item) => <li key={item.path} title={`${item.path} in ${item.file}`}>{pick('component', item.path)} <Remove file={item.file} path={item.path} edit={edit} /></li>)}</ul>

				<h3>Compositions</h3>
				<ul>{design.compositions.map((item) => <li key={item.path} title={`${item.path} in ${item.file}`}>{pick('composition', item.path)} <Remove file={item.file} path={item.path} edit={edit} /></li>)}</ul>

				<h3>Network</h3>
				<ul>
					{network.systems.map((system) => (
						<li key={system.path} title={`${system.path} in ${system.file}`}>
							{system.name} <span className="kind">system</span> <Remove file={system.file} path={system.path} edit={edit} />
							<ul>
								{system.swcMappings.map((item) => (
									<li key={item.path}>{item.component} <span className="kind">→ {item.ecuPath?.split('/').pop() ?? '?'}</span> <Remove file={system.file} path={item.path} edit={edit} /></li>
								))}
								{system.dataMappings.map((item) => <li key={item.item} title={`${item.item} → ${item.signalPath ?? '?'}`}>{item.item} <span className="kind">→ {item.signalPath?.split('/').pop() ?? '?'}</span></li>)}
							</ul>
						</li>
					))}
					{network.ecus.map((item) => <li key={item.path} title={`${item.path} in ${item.file}`}>{item.name} <span className="kind">ECU</span> <Remove file={item.file} path={item.path} edit={edit} /></li>)}
					{network.cans.map((item) => (
						<li key={item.path} title={`${item.path} in ${item.file}`}>{item.name} <span className="kind">CAN {item.baudrate ?? '?'} bit/s</span> <Remove file={item.file} path={item.path} edit={edit} /></li>
					))}
					{network.frames.map((item) => (
						<li key={item.path} title={`${item.path} in ${item.file}`}>
							{item.name} <span className="kind">frame</span> <Remove file={item.file} path={item.path} edit={edit} />
							<ul>
								{network.pdus.filter((pdu) => pdu.path === item.pduPath).map((pdu) => (
									<li key={pdu.path}>
										{pdu.name} <span className="kind">{pdu.length ?? '?'} byte(s)</span>
										<ul>{pdu.signals.map((signal) => <li key={signal.path}>{signal.path.split('/').pop()} <span className="kind">@{signal.startBit ?? '?'}</span></li>)}</ul>
									</li>
								))}
							</ul>
						</li>
					))}
					{/*a PDU or signal no frame carries yet, so it can still be seen and removed*/}
					{network.pdus.filter((pdu) => !network.frames.some((frame) => frame.pduPath === pdu.path)).map((item) => (
						<li key={item.path} title={`${item.path} in ${item.file}`}>{item.name} <span className="kind">PDU</span> <Remove file={item.file} path={item.path} edit={edit} /></li>
					))}
					{network.signals.filter((signal) => !network.pdus.some((pdu) => pdu.signals.some((item) => item.path === signal.path))).map((item) => (
						<li key={item.path} title={`${item.path} in ${item.file}`}>{item.name} <span className="kind">signal, {item.length ?? '?'} bit(s)</span> <Remove file={item.file} path={item.path} edit={edit} /></li>
					))}
				</ul>
			</nav>

			<div className="design-main">
				<Result result={result} />
				{(swc === undefined) ? null : <ComponentDetails swc={swc} design={design} edit={edit} />}
				{(composition === undefined) ? null : <CompositionDetails composition={composition} design={design} edit={edit} />}
				{((swc === undefined) && (composition === undefined)) ? <p className="hint empty-state">Pick a component or composition on the left to see its ports, runnables and connectors, or add something new below.</p> : null}

				<div className="forms">
					<NewDataType design={design} edit={edit} />
					<NewInterface design={design} edit={edit} />
					<NewType design={design} kind="swc" edit={edit} />
					<NewType design={design} kind="composition" edit={edit} />
				</div>

				<h3>Network</h3>
				<div className="forms">
					<NewSystem design={design} edit={edit} />
					<NewEcu design={design} edit={edit} />
					<NewCan design={design} edit={edit} />
					<NewSignal design={design} edit={edit} />
					<NewPdu design={design} edit={edit} />
					<NewFrame design={design} edit={edit} />
					<MapComponent design={design} edit={edit} />
					<MapData design={design} edit={edit} />
				</div>

				<h3>Contract phase</h3>
				<div className="forms">
					{/*vgt generate contract: the headers the application code is written against, no ECU needed yet*/}
					<EditForm open label="Generate contract headers" button="Generate" submit={generateContract} reset={() => undefined}>
						<span className="kind">gen/Rte_&lt;Swc&gt;.h, Rte_&lt;Swc&gt;_Type.h, Std_Types.h, …</span>
					</EditForm>
				</div>
			</div>
		</section>
	);
}
