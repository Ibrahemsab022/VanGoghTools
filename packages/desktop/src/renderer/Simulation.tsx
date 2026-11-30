/***************************************************************************************************
 * @file:           Simulation.tsx
 * @brief:          The simulation workspace: which ECUs run, start/stop, the panel, the signals to set, record/replay, the trace
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     09:02 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Circle, FileOutput, Play, RotateCcw, Square } from 'lucide-react';

import type { BusEcus } from '@vangoghtools/core';

import type { PanelSetup } from '../panel.js';
import type { EcuRole, SimMessage } from '../simulation.js';

import { Panel } from './Panel.js';


/******************* Defines *******************/

/*how many frames the scrolling trace keeps, the oldest go first; enough to read back a few seconds without slowing the page*/
const LINES_KEPT = 1000;


/******************* Types *******************/

/** One frame in the trace, with the time since the previous frame with its id */
interface TraceLine
{
	seq: number;
	t: number;
	id: number;
	extended: boolean;
	name: string | null;
	sender: string | null;
	data: string;
	signals: Record<string, number>;
	cycleMs: number | null;
}

/** One row of the fixed trace: the last frame with this id, and how many came */
interface TraceRow extends TraceLine
{
	count: number;
}

/** Both views of the trace, kept together so switching between them loses nothing */
interface Trace
{
	rows: Map<string, TraceRow>;
	lines: TraceLine[];
	seen: number;
}

/** Fixed: one row per id. Scrolling: every frame in order */
type TraceMode = 'fixed' | 'scrolling';

/** The line under the buttons: what just happened, or what went wrong */
interface Status
{
	kind: 'info' | 'error';
	text: string;
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to show one frame of the trace: in fixed mode the last one of its id with how many came,
 * 								in scrolling mode one line per frame
 * 	Parameters:                 - line: the frame
 * 								- count: how many frames came with this id, only in fixed mode
 * 	Returns:                    - React.JSX.Element: the table row
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function FrameRow({ line, count }: { line: TraceLine; count?: number }): React.JSX.Element
{
	/*standard ids in 3 hex digits, extended ones in 8, like candump*/
	const id = line.id.toString(16).toUpperCase().padStart(line.extended ? 8 : 3, '0');
	const signals = Object.entries(line.signals).map(([name, value]) => `${name}=${value}`).join('  ');

	return (
		<tr data-testid={`${(count === undefined) ? 'line' : 'frame'}-${line.name ?? id}`}>
			<td className="time">{line.t.toFixed(3)}</td>
			<td>{id}</td>
			{/*the data length code: classic CAN carries 0 to 8 bytes, the data is two hex digits per byte*/}
			<td className="dlc">{line.data.length / 2}</td>
			<td>{line.name ?? '(not in bus.json)'}</td>
			<td>{line.sender ?? ''}</td>
			<td className="data">{line.data.match(/../g)?.join(' ') ?? ''}</td>
			<td className="signals">{signals}</td>
			<td className="cycle">{(line.cycleMs === null) ? '' : line.cycleMs.toFixed(1)}</td>
			{(count === undefined) ? null : <td className="count">{count}</td>}
		</tr>
	);
}


/**
 * 	Description:                This Function is used to show the simulation workspace of the open project
 * 	Parameters:                 - folder: the project folder, a new one starts over with nothing running
 * 	Returns:                    - React.JSX.Element: the workspace
 * 	Preconditions:              - None
 * 	Side effects:               Starts and stops the simulation in the main process
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function Simulation({ folder }: { folder: string }): React.JSX.Element
{
	const [setup, setSetup] = useState<BusEcus | null>(null);
	const [panel, setPanel] = useState<PanelSetup | null>(null);
	const [roles, setRoles] = useState<Record<string, EcuRole>>({});
	const [running, setRunning] = useState(false);
	const [busy, setBusy] = useState(false);
	const [recording, setRecording] = useState(false);
	const [status, setStatus] = useState<Status | null>(null);
	const [values, setValues] = useState<Record<string, number>>({});

	/*what's typed in a signal field, kept until it loses focus; until then the field shows the bus*/
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const [trace, setTrace] = useState<Trace>({ rows: new Map(), lines: [], seen: 0 });
	const [mode, setMode] = useState<TraceMode>('fixed');

	/*counts the bus exports, each one reads sim/bus.json again*/
	const [exports, setExports] = useState(0);

	/*the scrolling trace follows the newest frame while it's scrolled to the bottom, scrolling up to read stops that*/
	const traceBox = useRef<HTMLDivElement>(null);
	const follow = useRef(true);

	/*the project's ECUs; a built one runs by default, the rest are simulated*/
	useEffect(() =>
	{
		void window.vgt.simSetup().then((found) =>
		{
			setSetup(found);
			setRoles(Object.fromEntries((found?.kind === 'ready') ? found.ecus.map((ecu) => [ecu.name, (ecu.executable === null) ? 'simulate' : 'run']) : []));
		});

		void window.vgt.simPanel().then(setPanel);
	}, [folder, exports]);

	/*serve's messages: frames fold into one row per id and go on the scrolling list, the others go to the status line*/
	useEffect(() => window.vgt.onSimMessages((messages: SimMessage[]) =>
	{
		const frames = messages.filter((message) => message.type === 'frame');

		if (frames.length > 0)
		{
			setTrace((before) =>
			{
				const rows = new Map(before.rows);
				const added: TraceLine[] = [];

				for (const frame of frames)
				{
					/*the cycle is measured against the previous frame with the same id*/
					const key = `${frame.extended ? 'x' : 's'}${frame.id}`;
					const last = rows.get(key);
					const line: TraceLine = {
						seq: before.seen + added.length,
						t: frame.t,
						id: frame.id,
						extended: frame.extended,
						name: frame.name,
						sender: frame.sender,
						data: frame.data,
						signals: frame.signals,
						cycleMs: (last === undefined) ? null : (frame.t - last.t) * 1000,
					};

					rows.set(key, { ...line, count: (last?.count ?? 0) + 1 });
					added.push(line);
				}

				return { rows, lines: [...before.lines, ...added].slice(-LINES_KEPT), seen: before.seen + added.length };
			});
		}

		for (const message of messages)
		{
			switch (message.type)
			{
				case 'hello': { setValues(message.values); break; }
				case 'replayed': { setStatus({ kind: 'info', text: `Replayed ${message.frames} frames.` }); break; }
				case 'error': { setStatus({ kind: 'error', text: message.message }); break; }
				case 'ok':
				{
					if (message.cmd === 'stop')
					{
						setStatus({ kind: 'info', text: 'Recording stopped.' });
					}

					break;
				}
				default: { break; }
			}
		}
	}), []);

	const start = (): void =>
	{
		setBusy(true);
		setTrace({ rows: new Map(), lines: [], seen: 0 });
		setValues({});
		setRecording(false);
		setStatus({ kind: 'info', text: 'Starting…' });

		void window.vgt.startSimulation(roles).then((result) =>
		{
			setBusy(false);
			setRunning(result.ok);
			setStatus(result.ok ? { kind: 'info', text: 'Running.' } : { kind: 'error', text: result.message });
		});
	};

	const stop = (): void =>
	{
		setBusy(true);

		void window.vgt.stopSimulation().then(() =>
		{
			setBusy(false);
			setRunning(false);
			setRecording(false);
			setStatus({ kind: 'info', text: 'Stopped.' });
		});
	};

	const setSignal = (signal: string, text: string): void =>
	{
		/*raw values are whole and unsigned; anything else waits until the field holds one*/
		if (/^\d+$/.test(text))
		{
			void window.vgt.setSignal(signal, Number(text));
		}
	};

	const record = (): void =>
	{
		void window.vgt.record().then((file) =>
		{
			if (file !== null)
			{
				setRecording(true);
				setStatus({ kind: 'info', text: `Recording to ${file}` });
			}
		});
	};

	const stopRecording = (): void =>
	{
		setRecording(false);
		void window.vgt.stopRecording();
	};

	const replay = (): void =>
	{
		void window.vgt.replay().then((file) =>
		{
			if (file !== null)
			{
				setStatus({ kind: 'info', text: `Replaying ${file}…` });
			}
		});
	};

	/*keep the newest frame in view, before the page is painted so it doesn't jump*/
	useLayoutEffect(() =>
	{
		const box = traceBox.current;

		if ((mode === 'scrolling') && follow.current && (box !== null))
		{
			box.scrollTop = box.scrollHeight;
		}
	}, [trace, mode]);

	const showMode = (next: TraceMode): void =>
	{
		follow.current = true;
		setMode(next);
	};

	const followIfAtBottom = (event: React.UIEvent<HTMLDivElement>): void =>
	{
		const box = event.currentTarget;
		follow.current = (box.scrollHeight - box.scrollTop - box.clientHeight) < 4;
	};

	/*vgt export bus: the simulator's view of the network, written again from the model*/
	const exportBus = async (): Promise<void> =>
	{
		const result = await window.vgt.exportBus();
		const issues = result.issues.map((issue) => `${issue.file}:${issue.line}:${issue.column}: ${issue.message}`);

		setStatus({ kind: result.ok ? 'info' : 'error', text: [...result.lines, ...issues].join('\n') });

		if (result.ok)
		{
			setExports(exports + 1);
		}
	};

	const exportButton = (
		<button type="button" onClick={() => void exportBus()} disabled={running || busy} title="Writes sim/bus.json from the model, like vgt export bus">
			<FileOutput size={13} aria-hidden="true" />Export bus
		</button>
	);
	const statusLine = (status === null) ? null : <p data-testid="sim-status" className={`status ${status.kind}`}>{status.text}</p>;

	if (setup === null)
	{
		return <section className="simulation"><p className="hint">Loading…</p></section>;
	}

	if (setup.kind === 'missing')
	{
		return <section className="simulation"><p className="hint">{setup.message}</p><div className="buttons">{exportButton}</div>{statusLine}</section>;
	}

	/*a replay plays the frames of the ECUs that are off, so it needs one*/
	const anyOff = Object.values(roles).includes('off');
	const rowList = [...trace.rows.values()].sort((a, b) => (a.id - b.id) || (Number(a.extended) - Number(b.extended)));

	/*the panel shows what's on the bus: each signal's value from the last frame that carried it*/
	const latest: Record<string, number> = Object.assign({}, ...rowList.map((row) => row.signals)) as Record<string, number>;

	return (
		<section className="simulation">
			<div className="controls">
				<ul className="ecus">
					{setup.ecus.map((ecu) => (
						<li key={ecu.name}>
							<label>
								{ecu.name}{' '}
								<select data-testid={`role-${ecu.name}`} value={roles[ecu.name]} disabled={running || busy} onChange={(event) => setRoles({ ...roles, [ecu.name]: event.target.value as EcuRole })}>
									<option value="run" disabled={ecu.executable === null}>run built{(ecu.executable === null) ? ' (not built)' : ''}</option>
									<option value="simulate">simulate</option>
									<option value="off">off</option>
								</select>
							</label>
						</li>
					))}
				</ul>

				{/*a pulsing dot while the bus runs*/}
				<span className={running ? 'live on' : 'live'} data-testid="bus-state"><span className="dot" />{running ? 'Bus running' : 'Bus stopped'}</span>

				<div className="buttons">
					{running
						? <button type="button" className="danger" onClick={stop} disabled={busy}><Square size={13} aria-hidden="true" />Stop</button>
						: <button type="button" className="primary" onClick={start} disabled={busy}><Play size={13} aria-hidden="true" />Start</button>}
					{recording
						? <button type="button" onClick={stopRecording}>Stop recording</button>
						: <button type="button" onClick={record} disabled={!running}><Circle size={13} aria-hidden="true" />Record…</button>}
					<button type="button" onClick={replay} disabled={!running || !anyOff} title={anyOff ? 'Plays the frames of the ECUs that are off' : 'Set an ECU to off first: a replay plays the frames of the ECUs that are off'}><RotateCcw size={13} aria-hidden="true" />Replay…</button>
					{exportButton}
				</div>

				{statusLine}
			</div>

			{/*the panel on the left, the simulated signals' fields beside it*/}
			<div className="sim-body">
				{(panel === null) ? null : <Panel setup={panel} latest={latest} settable={new Set(running ? Object.keys(values) : [])} />}

				{(Object.keys(values).length === 0) ? null : (
					<div className="signals-to-set">
						<h2>Simulated signals</h2>
						{Object.entries(values).map(([signal, value]) => (
							<label key={signal}>
								{signal}{' '}
								<input
									data-testid={`set-${signal}`}
									type="number"
									min={0}
									step={1}
									value={drafts[signal] ?? String(latest[signal] ?? value)}
									onChange={(event) =>
									{
										setDrafts({ ...drafts, [signal]: event.target.value });
										setSignal(signal, event.target.value);
									}}
									onBlur={() => setDrafts(Object.fromEntries(Object.entries(drafts).filter(([name]) => name !== signal)))}
								/>
							</label>
						))}
					</div>
				)}
			</div>

			<div className="trace-mode">
				<button type="button" data-testid="trace-fixed" aria-pressed={mode === 'fixed'} onClick={() => showMode('fixed')}>Fixed</button>
				<button type="button" data-testid="trace-scrolling" aria-pressed={mode === 'scrolling'} onClick={() => showMode('scrolling')}>Scrolling</button>
				<span className="hint">{(mode === 'fixed') ? 'One row per frame ID with its last data.' : `Every frame in order, newest at the bottom (the last ${LINES_KEPT}).`} Cycle is the time since the previous frame with the same ID.</span>
			</div>

			<div className="trace" ref={traceBox} onScroll={followIfAtBottom}>
				<table>
					<thead><tr><th>Time (s)</th><th>ID</th><th>DLC</th><th>Frame</th><th>Sender</th><th>Data</th><th>Signals (raw)</th><th>Cycle (ms)</th>{(mode === 'fixed') ? <th>Count</th> : null}</tr></thead>
					<tbody>
						{(mode === 'fixed')
							? rowList.map((row) => <FrameRow key={`${row.extended ? 'x' : 's'}${row.id}`} line={row} count={row.count} />)
							: trace.lines.map((line) => <FrameRow key={line.seq} line={line} />)}
						{/*an empty table says how to fill it*/}
						{(rowList.length === 0) ? <tr className="empty"><td colSpan={(mode === 'fixed') ? 9 : 8}>{running ? 'Waiting for the first frame…' : 'No frames yet. Pick what each ECU does, then press Start.'}</td></tr> : null}
					</tbody>
				</table>
			</div>
		</section>
	);
}
