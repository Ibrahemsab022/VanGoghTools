/***************************************************************************************************
 * @file:           Panel.tsx
 * @brief:          The simulation panel of sim/panel.json: the top-view vehicle, lamps, gauges and sliders on bus signals
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           29-11-2026
 * Last Update:     10:03 PM, Sunday, November 29, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useState } from 'react';

import type { DoorName, PanelSetup, PanelWidget } from '../panel.js';


/******************* Types *******************/

/** What every widget gets: the last raw value of each signal on the bus, and the ones a simulated ECU sends */
interface Live
{
	latest: Record<string, number>;
	settable: ReadonlySet<string>;
}


/******************* Constants *******************/

/*where each door sits on the car (front at the top) and which way it swings out: left doors clockwise, right ones back*/
const DOOR_PLACES: Record<DoorName, { x: number; y: number; swing: number }> = {
	frontLeft: { x: 22, y: 128, swing: 60 },
	frontRight: { x: 174, y: 128, swing: -60 },
	rearLeft: { x: 22, y: 196, swing: 60 },
	rearRight: { x: 174, y: 196, swing: -60 },
};

const DOOR_LENGTH = 62;

/*the gauge's arc: 240 degrees, from the lower left round to the lower right*/
const GAUGE_START = 150;
const GAUGE_SWEEP = 240;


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


/******************* Components *******************/

/**
 * 	Description:                This Function is used to draw the car from above: four doors that open on the bus, the cabin lamp
 * 	Parameters:                 - widget: the vehicle widget, its door and lamp signals
 * 								- live: the bus values and the settable signals
 * 	Returns:                    - React.JSX.Element: the drawing
 * 	Preconditions:              - None
 * 	Side effects:               A click on a settable door sends its opposite value (open 1, closed 0)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function Vehicle({ widget, live }: { widget: Extract<PanelWidget, { type: 'vehicle' }>; live: Live }): React.JSX.Element
{
	const lampOn = live.latest[widget.lamp] === 1;

	return (
		<svg className="vehicle" viewBox="-50 0 296 360" width={296} height={360} role="group" aria-label="Vehicle, top view">
			<defs>
				<radialGradient id="cabin-glow">
					<stop offset="0%" stopColor="#ffe27a" stopOpacity="0.95" />
					<stop offset="100%" stopColor="#ffe27a" stopOpacity="0" />
				</radialGradient>
			</defs>

			{/*body, windscreen and rear window; the front is at the top*/}
			<rect x={22} y={20} width={152} height={320} rx={48} className="body" />
			<path d="M 40 100 Q 98 70 156 100 L 150 124 Q 98 104 46 124 Z" className="glass" />
			<path d="M 46 268 Q 98 284 150 268 L 156 290 Q 98 312 40 290 Z" className="glass" />
			<rect x={40} y={128} width={116} height={136} rx={10} className="cabin" />

			{/*the interior lamp: a glow while LampState is 1*/}
			{lampOn ? <circle cx={98} cy={196} r={60} fill="url(#cabin-glow)" /> : null}
			<circle data-testid={`lamp-${widget.lamp}`} data-on={lampOn} cx={98} cy={196} r={9} className={lampOn ? 'bulb on' : 'bulb'}>
				<title>{`${widget.lamp} = ${live.latest[widget.lamp] ?? '–'}`}</title>
			</circle>

			{(Object.keys(DOOR_PLACES) as DoorName[]).map((door) =>
			{
				const signal = widget.doors[door];
				const place = DOOR_PLACES[door];
				const open = live.latest[signal] === 1;
				const settable = live.settable.has(signal);
				const toggle = (): void => { void window.vgt.setSignal(signal, open ? 0 : 1); };

				return (
					<g
						key={door}
						data-testid={`door-${signal}`}
						data-open={open}
						role="button"
						aria-pressed={open}
						aria-disabled={!settable}
						tabIndex={settable ? 0 : -1}
						className={settable ? 'door' : 'door disabled'}
						transform={`rotate(${open ? place.swing : 0} ${place.x} ${place.y})`}
						onClick={settable ? toggle : undefined}
						onKeyDown={(event) => { if (settable && ((event.key === 'Enter') || (event.key === ' '))) { toggle(); } }}
					>
						<title>{settable ? `${signal}: ${open ? 'open, click to close' : 'closed, click to open'}` : notSettable(signal)}</title>
						{/*a wide invisible strip, so the thin door is easy to hit*/}
						<rect x={place.x - 9} y={place.y} width={18} height={DOOR_LENGTH} className="hit" />
						<rect x={place.x - 3} y={place.y} width={6} height={DOOR_LENGTH} rx={3} className="panel" />
					</g>
				);
			})}
		</svg>
	);
}


/**
 * 	Description:                This Function is used to show a lamp: lit while its signal is not 0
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
			<svg viewBox="0 0 40 40" width={40} height={40}>
				<circle data-testid={`lamp-${widget.signal}`} data-on={on} cx={20} cy={20} r={14} className={on ? 'bulb on' : 'bulb'} />
			</svg>
			<span>{widget.label}</span>
		</div>
	);
}


/**
 * 	Description:                This Function is used to show a gauge: an arc from min to max, a needle and the value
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

	/*the needle stops at the ends, a value outside min..max still shows as a number*/
	const share = Math.min(1, Math.max(0, ((value ?? widget.min) - widget.min) / (widget.max - widget.min)));
	const from = polar(70, 70, 56, GAUGE_START);
	const to = polar(70, 70, 56, GAUGE_START + GAUGE_SWEEP);
	const tip = polar(70, 70, 46, GAUGE_START + (share * GAUGE_SWEEP));

	return (
		<div className="widget gauge-widget">
			<svg viewBox="0 0 140 124" width={140} height={124}>
				<path d={`M ${from.x} ${from.y} A 56 56 0 1 1 ${to.x} ${to.y}`} className="scale" />
				<line x1={70} y1={70} x2={tip.x} y2={tip.y} className="needle" />
				<circle cx={70} cy={70} r={5} className="hub" />
				<text x={18} y={118} className="end">{widget.min}</text>
				<text x={122} y={118} className="end" textAnchor="end">{widget.max}</text>
				<text data-testid={`gauge-${widget.signal}`} x={70} y={102} textAnchor="middle" className="value">{value ?? '–'}</text>
			</svg>
			<span>{widget.label}{(widget.unit === undefined) ? '' : ` (${widget.unit})`}</span>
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
			<span>{widget.label} <output>{value}</output></span>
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
			{setup.widgets.map((widget, index) =>
			{
				switch (widget.type)
				{
					case 'vehicle': { return <Vehicle key={index} widget={widget} live={live} />; }
					case 'lamp': { return <Lamp key={index} widget={widget} live={live} />; }
					case 'gauge': { return <Gauge key={index} widget={widget} live={live} />; }
					default: { return <Slider key={index} widget={widget} live={live} />; }
				}
			})}
		</div>
	);
}
