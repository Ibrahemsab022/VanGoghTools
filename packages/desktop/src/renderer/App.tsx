/***************************************************************************************************
 * @file:           App.tsx
 * @brief:          The window's content: a toolbar, the project tree and problems, the design tab and the simulation tab
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     08:09 AM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useEffect, useState } from 'react';

import type { ModelIssue, ModelTreeNode } from '@vangoghtools/core';
import type { Project } from '../project.js';
import { Config } from './Config.js';
import { Design } from './Design.js';
import { Simulation } from './Simulation.js';


/******************* Components *******************/

/**
 * 	Description:                This Function is used to show one element and, folded, what's inside it
 * 	Parameters:                 - node: the element
 * 								- depth: 0 for a top-level package, the top level starts unfolded
 * 	Returns:                    - JSX.Element: a list item
 * 	Synch/Asynch:               Synch.
 */
function TreeItem({ node, depth }: { node: ModelTreeNode; depth: number }): React.JSX.Element
{
	const label = <><span className="name">{node.name}</span> <span className="kind">{node.kind}</span></>;

	/*a leaf has nothing to fold*/
	if (node.children.length === 0)
	{
		return <li data-path={node.path} title={node.path}><span className="leaf">{label}</span></li>;
	}

	return (
		<li data-path={node.path} title={node.path}>
			<details open={depth === 0}>
				<summary>{label}</summary>
				<ul>{node.children.map((child) => <TreeItem key={child.path} node={child} depth={depth + 1} />)}</ul>
			</details>
		</li>
	);
}


/**
 * 	Description:                This Function is used to list the problems the model checks found, like vgt check
 * 	Parameters:                 - issues: the problems, already sorted
 * 	Returns:                    - JSX.Element: the panel
 * 	Synch/Asynch:               Synch.
 */
function Problems({ issues }: { issues: readonly ModelIssue[] }): React.JSX.Element
{
	return (
		<section className="problems">
			<h2>Problems <span data-testid="problem-count">{issues.length}</span></h2>
			{(issues.length === 0) ? <p className="none">No problems found.</p> : (
				<ul>
					{issues.map((issue, index) => (
						<li key={index} className={issue.severity}>
							<span className="severity">{issue.severity}</span> {issue.message} <span className="where">{issue.file}:{issue.line}:{issue.column}</span>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}


/**
 * 	Description:                This Function is used to show the whole window for the open project, or how to open one
 * 	Parameters:                 None
 * 	Returns:                    - JSX.Element: the window's content
 * 	Synch/Asynch:               Synch.
 */
export function App(): React.JSX.Element
{
	const [project, setProject] = useState<Project | null>(null);
	const [tab, setTab] = useState<'model' | 'design' | 'config' | 'simulation'>('model');

	/*a project given with --project shows up right away*/
	useEffect(() =>
	{
		void window.vgt.currentProject().then(setProject);
	}, []);

	const open = (): void =>
	{
		/*null means the dialog was cancelled, the current project stays*/
		void window.vgt.openFolder().then((opened) =>
		{
			if (opened !== null)
			{
				setProject(opened);
			}
		});
	};

	return (
		<div className="app">
			<header className="toolbar">
				<button type="button" onClick={open}>Open folder…</button>
				<span className="folder" title={project?.folder}>{project?.name ?? 'No project open'}</span>
				{(project?.kind === 'loaded') ? (
					<nav className="tabs">
						<button type="button" aria-pressed={tab === 'model'} onClick={() => setTab('model')}>Model</button>
						<button type="button" aria-pressed={tab === 'design'} onClick={() => setTab('design')}>Design</button>
						<button type="button" aria-pressed={tab === 'config'} onClick={() => setTab('config')}>Configuration</button>
						<button type="button" aria-pressed={tab === 'simulation'} onClick={() => setTab('simulation')}>Simulation</button>
					</nav>
				) : null}
			</header>

			{/*both stay mounted, so a running simulation keeps its trace while the model is shown*/}
			<main className="tree" hidden={tab !== 'model'}>
				{(project === null) ? <p className="hint">Open a folder with .arxml files, for example examples/interior-light.</p> : null}
				{(project?.kind === 'failed') ? <p className="error">{project.message}</p> : null}
				{(project?.kind === 'loaded') ? <ul data-testid="tree">{project.tree.map((node) => <TreeItem key={node.path} node={node} depth={0} />)}</ul> : null}
			</main>

			{((project?.kind === 'loaded') && (tab === 'model')) ? <Problems issues={project.issues} /> : null}
			{((project?.kind === 'loaded') && (tab === 'design')) ? <div className="workspace"><Design project={project} onProject={setProject} /></div> : null}
			{((project?.kind === 'loaded') && (tab === 'config')) ? <div className="workspace"><Config project={project} onProject={setProject} /></div> : null}
			{(project?.kind === 'loaded') ? <div className="workspace" hidden={tab !== 'simulation'}><Simulation key={project.folder} folder={project.folder} /></div> : null}
		</div>
	);
}
