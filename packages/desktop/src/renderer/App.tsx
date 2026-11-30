/***************************************************************************************************
 * @file:           App.tsx
 * @brief:          The window's content: a toolbar, the project tree and problems, the design, configuration and simulation tabs, and a status bar
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     02:39 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useEffect, useState } from 'react';

import { Activity, Boxes, CircleAlert, CircleCheck, FolderOpen, ListTree, SlidersHorizontal } from 'lucide-react';

import type { ModelIssue, ModelTreeNode } from '@vangoghtools/core';
import type { Project } from '../project.js';
import logo from '../../assets/logo.png';
import { Config } from './Config.js';
import { Design } from './Design.js';
import { Simulation } from './Simulation.js';


/******************* Types *******************/

type Tab = 'model' | 'design' | 'config' | 'simulation';


/******************* Constants *******************/

/*the tabs in order: what they're called and their icon*/
const TABS: readonly (readonly [Tab, string, typeof ListTree])[] = [
	['model', 'Model', ListTree],
	['design', 'Design', Boxes],
	['config', 'Configuration', SlidersHorizontal],
	['simulation', 'Simulation', Activity],
];


/******************* Helpers *******************/

/*"1 error", "2 errors"*/
function count(amount: number, word: string): string
{
	return `${amount} ${word}${(amount === 1) ? '' : 's'}`;
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to show the app's logo, the same picture as the window's icon (assets/logo.png)
 * 	Parameters:                 - size: width and height in pixels
 * 	Returns:                    - JSX.Element: the image
 * 	Synch/Asynch:               Synch.
 */
function Logo({ size }: { size: number }): React.JSX.Element
{
	return <img src={logo} width={size} height={size} alt="" className="logo" />;
}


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
			{(issues.length === 0) ? <p className="none"><CircleCheck size={14} aria-hidden="true" />No problems found.</p> : (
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
 * 	Description:                This Function is used to show the bar at the bottom: the problem count (a click shows them), the release and the folder
 * 	Parameters:                 - issues: the open project's problems
 * 								- folder: where the project is
 * 								- onProblems: shows the Model tab, where the problems are listed
 * 	Returns:                    - JSX.Element: the status bar
 * 	Synch/Asynch:               Synch.
 */
function StatusBar({ issues, folder, onProblems }: { issues: readonly ModelIssue[]; folder: string; onProblems: () => void }): React.JSX.Element
{
	const errors = issues.filter((issue) => issue.severity === 'error').length;

	return (
		<footer className="statusbar">
			<button type="button" className={(issues.length === 0) ? 'ok' : 'bad'} onClick={onProblems}>
				{(issues.length === 0) ? <CircleCheck size={13} aria-hidden="true" /> : <CircleAlert size={13} aria-hidden="true" />}
				{(issues.length === 0) ? 'No problems' : `${count(errors, 'error')}, ${count(issues.length - errors, 'warning')}`}
			</button>
			<span>Based on AUTOSAR Classic R22-11</span>
			<span className="path" title={folder}>{folder}</span>
		</footer>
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
	const [tab, setTab] = useState<Tab>('model');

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
			{/*the window's title bar: drag it to move the window; the OS draws minimize/maximize/close over its right end*/}
			<header className="toolbar">
				<span className="brand"><Logo size={22} />VanGoghTools</span>
				{(project?.kind === 'loaded') ? (
					<nav className="tabs">
						{TABS.map(([id, name, Icon]) => (
							<button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={15} aria-hidden="true" />{name}</button>
						))}
					</nav>
				) : null}
				{/*the welcome page has its own open button*/}
				{(project === null) ? null : (
					<span className="project">
						<span className="folder" title={project.folder}>{project.name}</span>
						<button type="button" onClick={open}><FolderOpen size={15} aria-hidden="true" />Open folder…</button>
					</span>
				)}
			</header>

			{/*both stay mounted, so a running simulation keeps its trace while the model is shown*/}
			{/*nothing open yet: what to do first*/}
			{(project === null) ? (
				<main className="welcome">
					<Logo size={72} />
					<h1>Welcome to VanGoghTools</h1>
					<p className="hint">Open a folder with .arxml files, for example examples/interior-light.</p>
					<button type="button" className="primary" onClick={open}><FolderOpen size={15} aria-hidden="true" />Open folder…</button>
				</main>
			) : null}

			<main className="tree" hidden={(tab !== 'model') || (project === null)}>
				{(project?.kind === 'failed') ? <p className="error">{project.message}</p> : null}
				{(project?.kind === 'loaded') ? <ul data-testid="tree">{project.tree.map((node) => <TreeItem key={node.path} node={node} depth={0} />)}</ul> : null}
			</main>

			{((project?.kind === 'loaded') && (tab === 'model')) ? <Problems issues={project.issues} /> : null}
			{((project?.kind === 'loaded') && (tab === 'design')) ? <div className="workspace"><Design project={project} onProject={setProject} /></div> : null}
			{((project?.kind === 'loaded') && (tab === 'config')) ? <div className="workspace"><Config project={project} onProject={setProject} /></div> : null}
			{(project?.kind === 'loaded') ? <div className="workspace" hidden={tab !== 'simulation'}><Simulation key={project.folder} folder={project.folder} /></div> : null}
			{(project?.kind === 'loaded') ? <StatusBar issues={project.issues} folder={project.folder} onProblems={() => setTab('model')} /> : null}
		</div>
	);
}
