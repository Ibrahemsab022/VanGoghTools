/***************************************************************************************************
 * @file:           simulation.ts
 * @brief:          Runs the bus for the app: vgt-sim serve, its socket and the built ECUs, without Electron
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     07:00 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import type { Socket } from 'node:net';
import { join } from 'node:path';


/******************* Types *******************/

/** An ECU of the bus description, with the executable "vgt build" made for it, if there is one */
export interface SimEcu
{
	name: string;
	executable: string | null;
}

/** What the project's bus offers, or why it can't be simulated */
export type SimSetup =
	| { kind: 'ready'; ecus: SimEcu[] }
	| { kind: 'missing'; message: string };

/** What happens to an ECU when the simulation starts: its built executable runs, vgt-sim plays it, or it stays quiet */
export type EcuRole = 'run' | 'simulate' | 'off';

/** The lines vgt-sim serve sends (simulator/src/vgtsim/serve.py says what each field is) */
export type SimMessage =
	| { type: 'hello'; version: string; simulating: string[]; values: Record<string, number> }
	| { type: 'frame'; t: number; id: number; extended: boolean; data: string; name: string | null; signals: Record<string, number> }
	| { type: 'ok'; cmd: string }
	| { type: 'replayed'; frames: number }
	| { type: 'error'; message: string; cmd: string | null };


/******************* Constants *******************/

/*serve's first line, the app starts it with --port 0 and takes the port from here (simulator/src/vgtsim/cli.py)*/
const READY = /^vgt-sim serve on 127\.0\.0\.1:(\d+),/;

/*Python starts in well under a second, this only catches a serve that hangs*/
const START_TIMEOUT_MS = 20_000;

const INSTALL_HINT = 'The app runs the simulator as "vgt-sim", but it isn\'t on PATH. Install it with "pip install -e simulator" (in the repo, in the Python environment the app starts from), then start the simulation again.';


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to find the bus file of a project: <folder>/sim/bus.json
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - string: the path, whether it exists or not
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function busFile(folder: string): string
{
	return join(folder, 'sim', 'bus.json');
}


/**
 * 	Description:                This Function is used to list the ECUs of a project's bus, and which of them are built
 * 	Parameters:                 - folder: the project folder
 * 	Returns:                    - SimSetup: the ECUs sorted by name (every sender and receiver of a frame),
 * 								  or a message saying why there's no bus to simulate
 * 	Preconditions:              - None
 * 	Side effects:               Reads sim/bus.json and looks for build/<Ecu>/<Ecu> (.exe on Windows)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function listEcus(folder: string): SimSetup
{
	const file = busFile(folder);

	if (!existsSync(file))
	{
		return { kind: 'missing', message: `There's no ${join('sim', 'bus.json')} in this project, so there's no bus to simulate. Write it from the model with "vgt export bus" (see the example's commands.txt).` };
	}

	try
	{
		const bus = JSON.parse(readFileSync(file, 'utf8')) as { channels: { frames: { senders: string[]; receivers: string[] }[] }[] };
		const names = new Set(bus.channels.flatMap((channel) => channel.frames.flatMap((frame) => [...frame.senders, ...frame.receivers])));
		const suffix = (process.platform === 'win32') ? '.exe' : '';

		const ecus = [...names].sort().map((name) =>
		{
			const executable = join(folder, 'build', name, name + suffix);
			return { name, executable: existsSync(executable) ? executable : null };
		});

		return { kind: 'ready', ecus };
	}

	catch (error)
	{
		return { kind: 'missing', message: `${file} couldn't be read as a bus description (${(error as Error).message}). Write it again with "vgt export bus".` };
	}
}


/**
 * 	Description:                This Function is used to make a splitter that turns stream chunks into whole lines
 * 	Parameters:                 - None
 * 	Returns:                    - (chunk: string) => string[]: give it each chunk, it gives back the lines that are complete,
 * 								  without "\n" (and "\r"), keeping a cut-off line for the next chunk
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function lineSplitter(): (chunk: string) => string[]
{
	let rest = '';

	return (chunk) =>
	{
		const parts = (rest + chunk).split('\n');
		rest = parts.pop() ?? '';
		return parts.map((line) => line.replace(/\r$/, '')).filter((line) => line.length > 0);
	};
}


/**
 * 	Description:                This Function is used to read serve's port from its first line
 * 	Parameters:                 - line: a line serve printed
 * 	Returns:                    - number | null: the port, or null when it's another line
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function parseReadyLine(line: string): number | null
{
	const match = READY.exec(line);
	return (match === null) ? null : Number(match[1]);
}


/******************* Classes *******************/

/** A running simulation: vgt-sim serve, the app's connection to it and the built ECUs it started */
export class Simulation
{
	private stopping = false;

	private constructor(private readonly serve: ChildProcess, private readonly socket: Socket, private readonly processes: ChildProcess[])
	{
	}

	/**
	 * 	Description:                This Function is used to start serve, connect to it, then start the ECUs that run built
	 * 	Parameters:                 - folder: the project folder (its sim/bus.json is served)
	 * 								- ecus: each ECU's role, ECUs left out stay off
	 * 								- onMessage: gets every line serve sends, and an error when serve or an ECU stops on its own
	 * 								- command: the simulator's executable, "vgt-sim" from PATH
	 * 	Returns:                    - Promise<Simulation>: running, frames are on their way to onMessage
	 * 	Preconditions:              - The ECUs to run have an executable (listEcus)
	 * 	Side effects:               Starts processes, connects to 127.0.0.1
	 * 	Post Conditions:            stop() ends everything it started
	 * 	Synch/Asynch:               Asynch.
	 * 	Throws:                     Error with what went wrong and what to do: vgt-sim missing, serve failing to start
	 */
	static async start(folder: string, ecus: readonly { name: string; role: EcuRole; executable: string | null }[], onMessage: (message: SimMessage) => void, command = 'vgt-sim'): Promise<Simulation>
	{
		const simulate = ecus.filter((ecu) => ecu.role === 'simulate').flatMap((ecu) => ['--simulate', ecu.name]);
		const serve = spawn(command, ['serve', busFile(folder), '--port', '0', ...simulate], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
		const port = await readyPort(serve);

		let socket: Socket;

		try
		{
			socket = await connect(port);
		}

		catch (error)
		{
			serve.kill();
			throw error;
		}

		/*the ECUs come last, so their first frames are already in the trace*/
		const processes: ChildProcess[] = [];

		for (const ecu of ecus.filter((item) => (item.role === 'run') && (item.executable !== null)))
		{
			processes.push(spawn(ecu.executable as string, [], { stdio: 'ignore', windowsHide: true }));
		}

		const simulation = new Simulation(serve, socket, processes);
		simulation.watch(ecus.filter((item) => item.role === 'run').map((item) => item.name), onMessage);
		return simulation;
	}

	/**
	 * 	Description:                This Function is used to send serve a request (set, record, stop, replay)
	 * 	Parameters:                 - request: the JSON object, e.g. { cmd: 'set', signal: 'FrontLeft', value: 1 }
	 * 	Returns:                    - void
	 * 	Preconditions:              - Not stopped
	 * 	Side effects:               Writes one line to the socket, the answer comes as an ok or error message
	 * 	Post Conditions:            None
	 * 	Synch/Asynch:               Synch.
	 */
	request(request: Record<string, unknown>): void
	{
		this.socket.write(JSON.stringify(request) + '\n');
	}

	/**
	 * 	Description:                This Function is used to stop the ECUs and serve, and disconnect
	 * 	Parameters:                 - None
	 * 	Returns:                    - Promise<void>: once every process has ended
	 * 	Preconditions:              - None
	 * 	Side effects:               Kills the processes start() made
	 * 	Post Conditions:            No more messages come
	 * 	Synch/Asynch:               Asynch.
	 */
	async stop(): Promise<void>
	{
		this.stopping = true;
		this.socket.destroy();

		const all = [...this.processes, this.serve];
		const ends = all.map(ended);

		for (const child of all)
		{
			child.kill();
		}

		await Promise.all(ends);
	}

	/*the lines from serve go to onMessage; serve or an ECU ending while nobody stopped it is an error the user should see*/
	private watch(names: readonly string[], onMessage: (message: SimMessage) => void): void
	{
		const split = lineSplitter();
		this.socket.setEncoding('utf8');
		this.socket.on('data', (chunk: string) =>
		{
			for (const line of split(chunk))
			{
				onMessage(JSON.parse(line) as SimMessage);
			}
		});

		/*a socket error shows up as serve's exit too, the message comes from there*/
		this.socket.on('error', () => undefined);

		let stderr = '';
		this.serve.stderr?.on('data', (chunk: string) => { stderr += chunk; });
		this.serve.on('exit', (code) =>
		{
			if (!this.stopping)
			{
				onMessage({ type: 'error', cmd: null, message: `vgt-sim serve stopped on its own (exit code ${code ?? 'none'}). ${stderr.trim()}`.trim() });
			}
		});

		this.processes.forEach((child, index) =>
		{
			const name = names[index];

			child.on('error', (error) => onMessage({ type: 'error', cmd: null, message: `${name} couldn't be started (${error.message}). Build it again with "vgt build".` }));
			child.on('exit', (code) =>
			{
				if (!this.stopping)
				{
					onMessage({ type: 'error', cmd: null, message: `${name} stopped on its own (exit code ${code ?? 'none'}). The rest of the bus keeps running.` });
				}
			});
		});
	}
}


/******************* Helpers *******************/

/*serve's port from its ready line; an exit before it means serve said why on stderr*/
function readyPort(serve: ChildProcess): Promise<number>
{
	return new Promise((resolve, reject) =>
	{
		const split = lineSplitter();
		let stderr = '';
		let settled = false;

		/*only the first outcome counts: serve's exit after it was ready is watch()'s business*/
		const fail = (message: string): void =>
		{
			if (settled)
			{
				return;
			}

			settled = true;
			clearTimeout(timer);
			serve.kill();
			reject(new Error(message));
		};

		const timer = setTimeout(() => fail(`vgt-sim serve didn't say it's ready within ${START_TIMEOUT_MS / 1000} s. ${stderr.trim()}`.trim()), START_TIMEOUT_MS);

		serve.stdout?.setEncoding('utf8');
		serve.stderr?.setEncoding('utf8');
		serve.stderr?.on('data', (chunk: string) => { stderr += chunk; });

		serve.stdout?.on('data', (chunk: string) =>
		{
			for (const line of split(chunk))
			{
				const port = parseReadyLine(line);

				if ((port !== null) && !settled)
				{
					settled = true;
					clearTimeout(timer);
					resolve(port);
				}
			}
		});

		serve.on('error', (error: NodeJS.ErrnoException) => fail((error.code === 'ENOENT') ? INSTALL_HINT : `vgt-sim couldn't be started (${error.message}).`));
		serve.on('exit', (code) => fail(`vgt-sim serve stopped before it was ready (exit code ${code ?? 'none'}). ${stderr.trim()}`.trim()));
	});
}

/*the app's connection to serve*/
function connect(port: number): Promise<Socket>
{
	return new Promise((resolve, reject) =>
	{
		const socket = createConnection({ host: '127.0.0.1', port }, () => resolve(socket));
		socket.once('error', (error) => reject(new Error(`the app couldn't connect to vgt-sim serve on 127.0.0.1:${port} (${error.message}).`)));
	});
}

/*resolves when the process has ended, right away if it already has or never started*/
function ended(child: ChildProcess): Promise<void>
{
	if ((child.exitCode !== null) || (child.signalCode !== null) || (child.pid === undefined))
	{
		return Promise.resolve();
	}

	return new Promise((resolve) => child.once('exit', () => resolve()));
}
