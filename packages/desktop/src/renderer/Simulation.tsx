/***************************************************************************************************
 * @file:           Simulation.tsx
 * @brief:          The simulation workspace: which ECUs run, start/stop, the panel, the signals to set, record/replay, the trace
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     03:25 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useEffect, useState } from 'react';

import { Circle, Play, RotateCcw, Square } from 'lucide-react';

import type { BusEcus } from '@vangoghtools/core';

import type { PanelSetup } from '../panel.js';
import type { EcuRole, SimMessage } from '../simulation.js';

import { Panel } from './Panel.js';


/******************* Types *******************/

/** One row of the trace: the last frame with this id, and how many came */
interface TraceRow
{
	t: number;
	id: number;
	extended: boolean;
	name: string | null;
	data: string;
	signals: Record<string, number>;
	count: number;
}

/** The line under the buttons: what just happened, or what went wrong */
interface Status
{
	kind: 'info' | 'error';
	text: string;
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to show one frame id: its last data and signals, how many came
 * 	Parameters:                 - row: the trace row
 * 	Returns:                    - React.JSX.Element: the table row
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function FrameRow({ row }: { row: TraceRow }): React.JSX.Element
{
	/*standard ids in 3 hex digits, extended ones in 8, like candump*/
	const id = row.id.toString(16).toUpperCase().padStart(row.extended ? 8 : 3, '0');
	const signals = Object.entries(row.signals).map(([name, value]) => `${name}=${value}`).join('  ');

	return (
		<tr data-testid={`frame-${row.name ?? id}`}>
			<td className="time">{row.t.toFixed(3)}</td>
			<td>{id}</td>
			<td>{row.name ?? '(not in bus.json)'}</td>
			<td className="data">{row.data.match(/../g)?.join(' ') ?? ''}</td>
			<td className="signals">{signals}</td>
			<td className="count">{row.count}</td>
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
	const [rows, setRows] = useState<Map<string, TraceRow>>(new Map());

	/*the project's ECUs; a built one runs by default, the rest are simulated*/
	useEffect(() =>
	{
		void window.vgt.simSetup().then((found) =>
		{
			setSetup(found);
			setRoles(Object.fromEntries((found?.kind === 'ready') ? found.ecus.map((ecu) => [ecu.name, (ecu.executable === null) ? 'simulate' : 'run']) : []));
		});

		void window.vgt.simPanel().then(setPanel);
	}, [folder]);

	/*serve's messages: frames fold into one row per id, the others go to the status line*/
	useEffect(() => window.vgt.onSimMessages((messages: SimMessage[]) =>
	{
		const frames = messages.filter((message) => message.type === 'frame');

		if (frames.length > 0)
		{
			setRows((before) =>
			{
				const next = new Map(before);

				for (const frame of frames)
				{
					const key = `${frame.extended ? 'x' : 's'}${frame.id}`;
					next.set(key, { t: frame.t, id: frame.id, extended: frame.extended, name: frame.name, data: frame.data, signals: frame.signals, count: (next.get(key)?.count ?? 0) + 1 });
				}

				return next;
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
		setRows(new Map());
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

	if (setup === null)
	{
		return <section className="simulation"><p className="hint">Loading…</p></section>;
	}

	if (setup.kind === 'missing')
	{
		return <section className="simulation"><p className="hint">{setup.message}</p></section>;
	}

	/*a replay plays the frames of the ECUs that are off, so it needs one*/
	const anyOff = Object.values(roles).includes('off');
	const rowList = [...rows.values()].sort((a, b) => (a.id - b.id) || (Number(a.extended) - Number(b.extended)));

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
				</div>

				{(status === null) ? null : <p data-testid="sim-status" className={`status ${status.kind}`}>{status.text}</p>}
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

			<div className="trace">
				<table>
					<thead><tr><th>Time (s)</th><th>ID</th><th>Frame</th><th>Data</th><th>Signals (raw)</th><th>Count</th></tr></thead>
					<tbody>
						{rowList.map((row) => <FrameRow key={`${row.extended ? 'x' : 's'}${row.id}`} row={row} />)}
						{/*an empty table says how to fill it*/}
						{(rowList.length === 0) ? <tr className="empty"><td colSpan={6}>{running ? 'Waiting for the first frame…' : 'No frames yet. Pick what each ECU does, then press Start.'}</td></tr> : null}
					</tbody>
				</table>
			</div>
		</section>
	);
}
