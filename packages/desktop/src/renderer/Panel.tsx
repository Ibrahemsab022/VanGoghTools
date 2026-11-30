/***************************************************************************************************
 * @file:           Panel.tsx
 * @brief:          The simulation panel of sim/panel.json: the top-view vehicle, lamps, gauges, sliders, switches, buttons, telltales, displays and pictures on bus signals
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           29-11-2026
 * Last Update:     03:25 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useState } from 'react';

import type { DoorName, PanelSetup, PanelWidget, TelltaleIcon } from '../panel.js';


/******************* Types *******************/

/** What every widget gets: the last raw value of each signal on the bus, and the ones a simulated ECU sends */
interface Live
{
	latest: Record<string, number>;
	settable: ReadonlySet<string>;
}


/******************* Constants *******************/

/*where each door sits on the car (front at the top), its hinge at the top end, and which way it swings out: left doors clockwise, right ones back*/
const DOOR_PLACES: Record<DoorName, { x: number; y: number; swing: number; seat: { x: number; y: number }; short: string }> = {
	frontLeft: { x: 40, y: 152, swing: 62, seat: { x: 92, y: 186 }, short: 'FL' },
	frontRight: { x: 200, y: 152, swing: -62, seat: { x: 148, y: 186 }, short: 'FR' },
	rearLeft: { x: 40, y: 224, swing: 62, seat: { x: 92, y: 256 }, short: 'RL' },
	rearRight: { x: 200, y: 224, swing: -62, seat: { x: 148, y: 256 }, short: 'RR' },
};

const DOOR_LENGTH = 68;

/*the car's outline from above: rounded nose, slightly wider in the middle, rounded tail*/
const BODY = 'M 120 18 C 172 18 196 32 198 72 L 202 152 L 200 300 C 198 344 172 362 120 362 C 68 362 42 344 40 300 L 38 152 L 42 72 C 44 32 68 18 120 18 Z';

/*the gauge's arc: 240 degrees, from the lower left round to the lower right*/
const GAUGE_START = 150;
const GAUGE_SWEEP = 240;

/*seven-segment digits: which of the segments a..g each character lights*/
const SEGMENTS: Record<string, string> = {
	'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g', ' ': '',
};

/*the segments' shapes in a 20 x 36 cell: three bars across, four down*/
const SEGMENT_POINTS: Record<string, string> = {
	a: bar(3, 17, 2, true), g: bar(3, 17, 18, true), d: bar(3, 17, 34, true),
	f: bar(3, 17, 2, false), e: bar(19, 33, 2, false), b: bar(3, 17, 18, false), c: bar(19, 33, 18, false),
};

/*the telltales: each symbol's drawing (in a 32 x 32 box) and the colour it lights in*/
const TELLTALES: Record<TelltaleIcon, { color: string; draw: React.JSX.Element }> = {
	door: {
		color: '#ff4d3d',
		draw: (
			<>
				<rect x={10} y={3} width={13} height={26} rx={4} />
				<path d="M 10 11 L 3 18" />
				<path d="M 13 10 H 20 M 13 22 H 20" />
			</>
		),
	},
	speed: {
		color: '#ffb020',
		draw: (
			<>
				<path d="M 5 23 A 12 12 0 1 1 27 23" />
				<path d="M 16 20 L 23 11" />
				<circle cx={16} cy={20} r={1.6} className="fill" />
			</>
		),
	},
	warning: {
		color: '#ffb020',
		draw: (
			<>
				<path d="M 16 4 L 29 27 H 3 Z" />
				<path d="M 16 12 V 19" />
				<circle cx={16} cy={23} r={1.4} className="fill" />
			</>
		),
	},
	headlight: {
		color: '#3ccf6e',
		draw: (
			<>
				<path d="M 18 7 C 29 7 29 25 18 25 Z" />
				<path d="M 4 10 H 13 M 4 14 H 13 M 4 18 H 13 M 4 22 H 13" />
			</>
		),
	},
};


/******************* Helpers *******************/

/*why a widget can't send: only the signals of a simulated ECU can be set*/
function notSettable(signal: string): string
{
	return `${signal} can only be set from here while the ECU that sends it is simulated and the simulation runs.`;
}

/*a point on a circle around (cx, cy), the angle in degrees clockwise from the right*/
function polar(cx: number, cy: number, r: number, degrees: number): { x: number; y: number }
{
	const radians = (degrees * Math.PI) / 180;
	return { x: cx + (r * Math.cos(radians)), y: cy + (r * Math.sin(radians)) };
}

/*one seven-segment bar with pointed ends, from one end to the other across (row) or down (column), 3.6 thick*/
function bar(from: number, to: number, at: number, across: boolean): string
{
	const half = 1.8;
	const points = [[from, at], [from + half, at - half], [to - half, at - half], [to, at], [to - half, at + half], [from + half, at + half]];
	return points.map(([along, side]) => (across ? `${along},${side}` : `${side},${along}`)).join(' ');
}

/*a round step between the gauge's numbered ticks: 1, 2 or 5 times a power of ten, about eight of them over the range*/
function tickStep(span: number): number
{
	const rough = span / 8;
	const power = 10 ** Math.floor(Math.log10(rough));
	const step = [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough);
	return step ?? (10 * power);
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to hold the gradients every widget shares, once per panel
 * 	Parameters:                 None
 * 	Returns:                    - React.JSX.Element: an empty SVG with the definitions
 * 	Synch/Asynch:               Synch.
 */
function SharedDefs(): React.JSX.Element
{
	return (
		<svg width={0} height={0} className="defs" aria-hidden="true">
			<defs>
				{/*brushed metal for bezels: light at the top, dark at the bottom*/}
				<linearGradient id="vgt-metal" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor="#f4f6f9" />
					<stop offset="45%" stopColor="#a9b1bd" />
					<stop offset="100%" stopColor="#59616e" />
				</linearGradient>
				<radialGradient id="vgt-face" cx="50%" cy="40%" r="65%">
					<stop offset="0%" stopColor="#2a3342" />
					<stop offset="100%" stopColor="#0d1118" />
				</radialGradient>
				<radialGradient id="vgt-lens-off" cx="40%" cy="35%" r="70%">
					<stop offset="0%" stopColor="#7d7563" />
					<stop offset="100%" stopColor="#38342b" />
				</radialGradient>
				<radialGradient id="vgt-lens-on" cx="45%" cy="40%" r="65%">
					<stop offset="0%" stopColor="#fffbe0" />
					<stop offset="35%" stopColor="#ffd54a" />
					<stop offset="100%" stopColor="#e08a00" />
				</radialGradient>
				<radialGradient id="vgt-cabin-glow" cx="50%" cy="50%" r="60%">
					<stop offset="0%" stopColor="#ffe27a" stopOpacity="0.95" />
					<stop offset="60%" stopColor="#ffd34d" stopOpacity="0.45" />
					<stop offset="100%" stopColor="#ffd34d" stopOpacity="0" />
				</radialGradient>
				<linearGradient id="vgt-body" x1="0" y1="0" x2="1" y2="0">
					<stop offset="0%" stopColor="var(--car-body-edge)" />
					<stop offset="25%" stopColor="var(--car-body)" />
					<stop offset="75%" stopColor="var(--car-body)" />
					<stop offset="100%" stopColor="var(--car-body-edge)" />
				</linearGradient>
				<linearGradient id="vgt-glass" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor="var(--car-glass-light)" />
					<stop offset="100%" stopColor="var(--car-glass)" />
				</linearGradient>
				<clipPath id="vgt-cabin-clip">
					<rect x={56} y={150} width={128} height={142} rx={16} />
				</clipPath>
			</defs>
		</svg>
	);
}


/**
 * 	Description:                This Function is used to draw the car from above: wheels, mirrors, lights, seats, four doors that swing open on the bus, the cabin lamp
 * 	Parameters:                 - widget: the vehicle widget, its door and lamp signals
 * 								- live: the bus values and the settable signals
 * 	Returns:                    - React.JSX.Element: the drawing, with a hint while no door can be opened from here
 * 	Preconditions:              - None
 * 	Side effects:               A click on a settable door sends its opposite value (open 1, closed 0)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function Vehicle({ widget, live }: { widget: Extract<PanelWidget, { type: 'vehicle' }>; live: Live }): React.JSX.Element
{
	const lampOn = live.latest[widget.lamp] === 1;
	const doors = Object.keys(DOOR_PLACES) as DoorName[];
	const anySettable = doors.some((door) => live.settable.has(widget.doors[door]));

	return (
		<div className="widget vehicle-widget">
			<svg className="vehicle" viewBox="-30 0 300 380" width={300} height={380} role="group" aria-label="Vehicle, top view">
				{/*the wheels first, the body covers their inner half*/}
				{[[28, 76], [198, 76], [28, 266], [198, 266]].map(([x, y]) => <rect key={`${x},${y}`} x={x} y={y} width={14} height={46} rx={6} className="tyre" />)}

				{/*mirrors, then the body*/}
				<path d="M 42 124 L 22 116 Q 16 124 22 132 L 42 134 Z" className="mirror" />
				<path d="M 198 124 L 218 116 Q 224 124 218 132 L 198 134 Z" className="mirror" />
				<path d={BODY} className="body" />

				{/*bonnet creases, head and tail lights*/}
				<path d="M 86 30 Q 80 74 70 116 M 154 30 Q 160 74 170 116" className="crease" />
				<path d="M 52 50 Q 64 28 92 22 L 90 32 Q 70 36 60 54 Z" className="headlight" />
				<path d="M 188 50 Q 176 28 148 22 L 150 32 Q 170 36 180 54 Z" className="headlight" />
				<path d="M 46 318 Q 56 350 90 357 L 90 348 Q 64 342 54 318 Z" className="taillight" />
				<path d="M 194 318 Q 184 350 150 357 L 150 348 Q 176 342 186 318 Z" className="taillight" />

				{/*windscreen and rear window*/}
				<path d="M 52 120 Q 120 94 188 120 L 182 148 Q 120 130 58 148 Z" className="glass" />
				<path d="M 58 296 Q 120 310 182 296 L 188 322 Q 120 338 52 322 Z" className="glass" />

				{/*the cabin seen through the roof: four seats, the wheel, and the lamp's light filling it*/}
				<rect x={56} y={150} width={128} height={142} rx={16} className="cabin" />
				{doors.map((door) => <rect key={door} x={DOOR_PLACES[door].seat.x - 20} y={DOOR_PLACES[door].seat.y - 24} width={40} height={46} rx={10} className="seat" />)}
				<ellipse cx={92} cy={158} rx={15} ry={4} className="wheel" />
				{lampOn ? <rect x={56} y={150} width={128} height={142} clipPath="url(#vgt-cabin-clip)" fill="url(#vgt-cabin-glow)" className="glow" /> : null}
				{doors.map((door) => <text key={door} x={DOOR_PLACES[door].seat.x} y={DOOR_PLACES[door].seat.y + 4} textAnchor="middle" className="seat-label">{DOOR_PLACES[door].short}</text>)}
				<circle data-testid={`lamp-${widget.lamp}`} data-on={lampOn} cx={120} cy={221} r={7} className={lampOn ? 'bulb on' : 'bulb'}>
					<title>{`${widget.lamp} = ${live.latest[widget.lamp] ?? '–'}`}</title>
				</circle>

				{doors.map((door) =>
				{
					const signal = widget.doors[door];
					const place = DOOR_PLACES[door];
					const open = live.latest[signal] === 1;
					const settable = live.settable.has(signal);
					const toggle = (): void => { void window.vgt.setSignal(signal, open ? 0 : 1); };
					const inward = (place.x < 120) ? 1 : -1;

					return (
						<g key={door}>
							{/*the gap the open door leaves in the side*/}
							{open ? <rect x={Math.min(place.x, place.x + (inward * 16))} y={place.y + 2} width={16} height={DOOR_LENGTH - 4} className="opening" /> : null}
							<g
								data-testid={`door-${signal}`}
								data-open={open}
								role="button"
								aria-pressed={open}
								aria-disabled={!settable}
								tabIndex={settable ? 0 : -1}
								className={settable ? 'door' : 'door disabled'}
								style={{ transform: `rotate(${open ? place.swing : 0}deg)`, transformOrigin: `${place.x}px ${place.y}px` }}
								onClick={settable ? toggle : undefined}
								onKeyDown={(event) => { if (settable && ((event.key === 'Enter') || (event.key === ' '))) { toggle(); } }}
							>
								<title>{settable ? `${signal}: ${open ? 'open, click to close' : 'closed, click to open'}` : notSettable(signal)}</title>
								{/*a wide invisible strip, so the thin door is easy to hit*/}
								<rect x={place.x - 10} y={place.y} width={20} height={DOOR_LENGTH} className="hit" />
								<rect x={place.x - 4} y={place.y} width={8} height={DOOR_LENGTH} rx={3} className="door-panel" />
								<rect x={place.x - 1.5} y={place.y + 8} width={3} height={DOOR_LENGTH - 30} rx={1.5} className="door-glass" />
								<rect x={place.x - 2} y={place.y + DOOR_LENGTH - 14} width={4} height={8} rx={1} className="handle" />
							</g>
						</g>
					);
				})}
			</svg>
			{anySettable ? <span className="hint">Click a door to open or close it.</span> : <span className="hint" data-testid="doors-hint">The doors open from here once the ECU that sends them is set to simulate and the bus runs.</span>}
		</div>
	);
}


/**
 * 	Description:                This Function is used to show a lamp: a lens in a metal bezel, lit and glowing while its signal is not 0
 * 	Parameters:                 - widget: the lamp widget
 * 								- live: the bus values
 * 	Returns:                    - React.JSX.Element: the lamp and its label
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function Lamp({ widget, live }: { widget: Extract<PanelWidget, { type: 'lamp' }>; live: Live }): React.JSX.Element
{
	const value = live.latest[widget.signal];
	const on = (value ?? 0) !== 0;

	return (
		<div className="widget lamp-widget" title={`${widget.signal} = ${value ?? '–'}`}>
			<svg viewBox="0 0 64 64" width={64} height={64}>
				<circle cx={32} cy={32} r={27} fill="url(#vgt-metal)" />
				<circle cx={32} cy={32} r={22} className="lens-rim" />
				<circle data-testid={`lamp-${widget.signal}`} data-on={on} cx={32} cy={32} r={20} className={on ? 'lens on' : 'lens'} fill={on ? 'url(#vgt-lens-on)' : 'url(#vgt-lens-off)'} />
				{/*the reflection on the glass*/}
				<ellipse cx={26} cy={24} rx={8} ry={5} className="shine" />
			</svg>
			<span className="label">{widget.label}</span>
		</div>
	);
}


/**
 * 	Description:                This Function is used to show a gauge: a dark dial in a metal bezel, numbered ticks, a lit arc up to the value, a needle and the value
 * 	Parameters:                 - widget: the gauge widget
 * 								- live: the bus values
 * 	Returns:                    - React.JSX.Element: the gauge
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function Gauge({ widget, live }: { widget: Extract<PanelWidget, { type: 'gauge' }>; live: Live }): React.JSX.Element
{
	const value = live.latest[widget.signal];
	const span = widget.max - widget.min;

	/*the needle stops at the ends, a value outside min..max still shows as a number*/
	const share = Math.min(1, Math.max(0, ((value ?? widget.min) - widget.min) / span));
	const angle = GAUGE_START + (share * GAUGE_SWEEP);
	const from = polar(100, 100, 80, GAUGE_START);
	const to = polar(100, 100, 80, GAUGE_START + GAUGE_SWEEP);
	const lit = polar(100, 100, 80, angle);

	/*numbered ticks every step, four small ones between*/
	const step = tickStep(span);
	const majors = Array.from({ length: Math.floor(span / step) + 1 }, (_, index) => widget.min + (index * step));
	const minors = Array.from({ length: (Math.floor(span / step) * 5) + 1 }, (_, index) => widget.min + ((index * step) / 5)).filter((tick) => tick <= widget.max);
	const at = (tick: number): number => GAUGE_START + (((tick - widget.min) / span) * GAUGE_SWEEP);

	return (
		<div className="widget gauge-widget">
			<svg viewBox="0 0 200 200" width={200} height={200}>
				<circle cx={100} cy={100} r={97} fill="url(#vgt-metal)" />
				<circle cx={100} cy={100} r={91} fill="url(#vgt-face)" />
				<path d={`M ${from.x} ${from.y} A 80 80 0 1 1 ${to.x} ${to.y}`} className="track" />
				{(share > 0) ? <path d={`M ${from.x} ${from.y} A 80 80 0 ${((share * GAUGE_SWEEP) > 180) ? 1 : 0} 1 ${lit.x} ${lit.y}`} className="progress" /> : null}
				{minors.map((tick) =>
				{
					const outer = polar(100, 100, 74, at(tick));
					const inner = polar(100, 100, 70, at(tick));
					return <line key={`m${tick}`} x1={outer.x} y1={outer.y} x2={inner.x} y2={inner.y} className="minor" />;
				})}
				{majors.map((tick) =>
				{
					const outer = polar(100, 100, 74, at(tick));
					const inner = polar(100, 100, 64, at(tick));
					const label = polar(100, 100, 52, at(tick));
					return (
						<g key={`M${tick}`}>
							<line x1={outer.x} y1={outer.y} x2={inner.x} y2={inner.y} className="major" />
							<text x={label.x} y={label.y + 3.5} textAnchor="middle" className="tick-label">{Number(tick.toFixed(2))}</text>
						</g>
					);
				})}
				{/*the needle points right, then turns to the value*/}
				<g className="needle" style={{ transform: `rotate(${angle}deg)`, transformOrigin: '100px 100px' }}>
					<path d="M 100 96 L 176 99.2 L 176 100.8 L 100 104 L 86 101.5 L 86 98.5 Z" />
				</g>
				<circle cx={100} cy={100} r={9} fill="url(#vgt-metal)" />
				<circle cx={100} cy={100} r={4} className="cap" />
				<text data-testid={`gauge-${widget.signal}`} x={100} y={150} textAnchor="middle" className="value">{value ?? '–'}</text>
				{(widget.unit === undefined) ? null : <text x={100} y={166} textAnchor="middle" className="unit">{widget.unit}</text>}
			</svg>
			<span className="label">{widget.label}</span>
		</div>
	);
}


/**
 * 	Description:                This Function is used to show a dashboard telltale: its symbol, dim when the signal is 0, lit in its colour when not
 * 	Parameters:                 - widget: the telltale widget
 * 								- live: the bus values
 * 	Returns:                    - React.JSX.Element: the telltale and its label
 * 	Synch/Asynch:               Synch.
 */
function Telltale({ widget, live }: { widget: Extract<PanelWidget, { type: 'telltale' }>; live: Live }): React.JSX.Element
{
	const value = live.latest[widget.signal];
	const on = (value ?? 0) !== 0;
	const look = TELLTALES[widget.icon];

	return (
		<div className="widget telltale-widget" title={`${widget.signal} = ${value ?? '–'}`}>
			<div className={on ? 'telltale on' : 'telltale'} data-testid={`telltale-${widget.signal}`} data-on={on} style={{ color: on ? look.color : undefined }}>
				<svg viewBox="0 0 32 32" width={34} height={34} aria-hidden="true">{look.draw}</svg>
			</div>
			<span className="label">{widget.label}</span>
		</div>
	);
}


/**
 * 	Description:                This Function is used to show a value on a seven-segment display, as many digits as the signal can need
 * 	Parameters:                 - widget: the display widget
 * 								- live: the bus values
 * 	Returns:                    - React.JSX.Element: the display, its unit and label
 * 	Synch/Asynch:               Synch.
 */
function Display({ widget, live }: { widget: Extract<PanelWidget, { type: 'display' }>; live: Live }): React.JSX.Element
{
	const value = live.latest[widget.signal];

	/*right-aligned; dashes before the first frame*/
	const shown = ((value === undefined) ? '-'.repeat(widget.digits) : String(value)).padStart(widget.digits, ' ').slice(-widget.digits);

	return (
		<div className="widget display-widget">
			<div className="display" data-testid={`display-${widget.signal}`} data-value={value ?? ''} role="img" aria-label={`${widget.label}: ${value ?? 'no value yet'}${(widget.unit === undefined) ? '' : ` ${widget.unit}`}`}>
				<svg viewBox={`0 0 ${widget.digits * 24} 38`} width={widget.digits * 24} height={38} aria-hidden="true">
					{[...shown].map((character, index) => (
						<g key={index} transform={`translate(${(index * 24) + 3} 1) skewX(-6)`}>
							{Object.entries(SEGMENT_POINTS).map(([segment, points]) => (
								<polygon key={segment} points={points} className={(SEGMENTS[character] ?? '').includes(segment) ? 'segment lit' : 'segment'} />
							))}
						</g>
					))}
				</svg>
				{(widget.unit === undefined) ? null : <span className="unit">{widget.unit}</span>}
			</div>
			<span className="label">{widget.label}</span>
		</div>
	);
}


/**
 * 	Description:                This Function is used to show a toggle switch: a click flips its signal between 0 and its on value
 * 	Parameters:                 - widget: the switch widget
 * 								- live: the bus values and the settable signals
 * 	Returns:                    - React.JSX.Element: the switch and its label
 * 	Side effects:               A click sends the other value to vgt-sim serve
 * 	Synch/Asynch:               Synch.
 */
function Switch({ widget, live }: { widget: Extract<PanelWidget, { type: 'switch' }>; live: Live }): React.JSX.Element
{
	const on = live.latest[widget.signal] === widget.on;
	const settable = live.settable.has(widget.signal);

	return (
		<div className="widget switch-widget">
			<button
				type="button"
				role="switch"
				aria-checked={on}
				aria-label={widget.label}
				data-testid={`switch-${widget.signal}`}
				className={on ? 'toggle on' : 'toggle'}
				disabled={!settable}
				title={settable ? `${widget.signal}: ${on ? widget.on : 0}` : notSettable(widget.signal)}
				onClick={() => { void window.vgt.setSignal(widget.signal, on ? 0 : widget.on); }}
			>
				<span className="toggle-text">{on ? 'ON' : 'OFF'}</span>
				<span className="knob" />
			</button>
			<span className="label">{widget.label}</span>
		</div>
	);
}


/**
 * 	Description:                This Function is used to show a push button: its on value while held down, 0 again when let go
 * 	Parameters:                 - widget: the button widget
 * 								- live: the bus values and the settable signals
 * 	Returns:                    - React.JSX.Element: the button and its label
 * 	Side effects:               Pressing and letting go send the values to vgt-sim serve
 * 	Synch/Asynch:               Synch.
 */
function PushButton({ widget, live }: { widget: Extract<PanelWidget, { type: 'button' }>; live: Live }): React.JSX.Element
{
	const settable = live.settable.has(widget.signal);
	const lit = live.latest[widget.signal] === widget.on;
	const [held, setHeld] = useState(false);

	/*only a change is sent: a pointer leaving a button that wasn't pressed sends nothing*/
	const press = (down: boolean): void =>
	{
		if (settable && (down !== held))
		{
			setHeld(down);
			void window.vgt.setSignal(widget.signal, down ? widget.on : 0);
		}
	};

	return (
		<div className="widget button-widget">
			<button
				type="button"
				aria-label={widget.label}
				aria-pressed={held}
				data-testid={`button-${widget.signal}`}
				className={lit ? 'push lit' : 'push'}
				disabled={!settable}
				title={settable ? `Hold to send ${widget.signal} = ${widget.on}` : notSettable(widget.signal)}
				onPointerDown={() => press(true)}
				onPointerUp={() => press(false)}
				onPointerLeave={() => press(false)}
				onKeyDown={(event) => { if ((event.key === ' ') || (event.key === 'Enter')) { press(true); } }}
				onKeyUp={(event) => { if ((event.key === ' ') || (event.key === 'Enter')) { press(false); } }}
			>
				<span className="cap" />
			</button>
			<span className="label">{widget.label}</span>
		</div>
	);
}


/**
 * 	Description:                This Function is used to show the student's own picture for the signal's value (the first one for any other value)
 * 	Parameters:                 - widget: the image widget, its pictures already read
 * 								- live: the bus values
 * 	Returns:                    - React.JSX.Element: the picture and its label
 * 	Synch/Asynch:               Synch.
 */
function Picture({ widget, live }: { widget: Extract<PanelWidget, { type: 'image' }>; live: Live }): React.JSX.Element
{
	const value = live.latest[widget.signal];
	const shown = widget.images.find((image) => image.value === value) ?? widget.images[0];

	return (
		<div className="widget image-widget" title={`${widget.signal} = ${value ?? '–'}`}>
			<img src={shown?.src} alt={`${widget.label}: ${value ?? 'no value yet'}`} data-testid={`image-${widget.signal}`} data-value={shown?.value} />
			<span className="label">{widget.label}</span>
		</div>
	);
}


/**
 * 	Description:                This Function is used to show a slider that sets its signal while a simulated ECU sends it
 * 	Parameters:                 - widget: the slider widget
 * 								- live: the bus values and the settable signals
 * 	Returns:                    - React.JSX.Element: the slider with its label and value
 * 	Preconditions:              - None
 * 	Side effects:               Moving it sends the value to vgt-sim serve
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function Slider({ widget, live }: { widget: Extract<PanelWidget, { type: 'slider' }>; live: Live }): React.JSX.Element
{
	const settable = live.settable.has(widget.signal);

	/*the slider keeps where it was moved to: the bus value only comes back with the next frame, it would snap back*/
	const [value, setValue] = useState(Math.min(widget.max, Math.max(widget.min, live.latest[widget.signal] ?? widget.min)));

	return (
		<label className="widget slider-widget" title={settable ? widget.signal : notSettable(widget.signal)}>
			<span className="label">{widget.label} <output>{value}</output></span>
			<input
				data-testid={`slider-${widget.signal}`}
				type="range"
				min={widget.min}
				max={widget.max}
				step={1}
				value={value}
				disabled={!settable}
				onChange={(event) =>
				{
					setValue(Number(event.target.value));
					void window.vgt.setSignal(widget.signal, Number(event.target.value));
				}}
			/>
		</label>
	);
}


/**
 * 	Description:                This Function is used to show the project's panel, or why its panel.json can't be used
 * 	Parameters:                 - setup: the loaded panel
 * 								- latest: the last raw value of each signal on the bus
 * 								- settable: the signals the simulated ECUs send, the ones the panel can set
 * 	Returns:                    - React.JSX.Element | null: the panel, nothing without a panel.json
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function Panel({ setup, latest, settable }: { setup: PanelSetup; latest: Record<string, number>; settable: ReadonlySet<string> }): React.JSX.Element | null
{
	if (setup.kind === 'none')
	{
		return null;
	}

	if (setup.kind === 'failed')
	{
		return <div className="panel"><p className="error" data-testid="panel-error">{setup.message}</p></div>;
	}

	const live = { latest, settable };

	return (
		<div className="panel" data-testid="panel">
			<SharedDefs />
			{setup.widgets.map((widget, index) =>
			{
				switch (widget.type)
				{
					case 'vehicle': { return <Vehicle key={index} widget={widget} live={live} />; }
					case 'lamp': { return <Lamp key={index} widget={widget} live={live} />; }
					case 'gauge': { return <Gauge key={index} widget={widget} live={live} />; }
					case 'slider': { return <Slider key={index} widget={widget} live={live} />; }
					case 'switch': { return <Switch key={index} widget={widget} live={live} />; }
					case 'button': { return <PushButton key={index} widget={widget} live={live} />; }
					case 'telltale': { return <Telltale key={index} widget={widget} live={live} />; }
					case 'display': { return <Display key={index} widget={widget} live={live} />; }
					default: { return <Picture key={index} widget={widget} live={live} />; }
				}
			})}
		</div>
	);
}
