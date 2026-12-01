/***************************************************************************************************
 * @file:           CompositionDiagram.tsx
 * @brief:          A composition drawn with React Flow: its components with their ports, and the connectors between them
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     06:47 PM, Tuesday, December 1, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { useEffect } from 'react';

import { Background, Handle, Position, ReactFlow, useEdgesState, useNodesInitialized, useNodesState, useReactFlow } from '@xyflow/react';
import type { Connection, Edge, Node, NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import type { Design } from '../design.js';


/******************* Types *******************/

type DesignComposition = Design['compositions'][number];

/** What one box shows: the component, its type and its ports on both sides */
type ComponentNode = Node<{ name: string; typeName: string; required: string[]; provided: string[] }, 'component'>;


/******************* Constants *******************/

const COLUMN_WIDTH = 340;
const PORT_HEIGHT = 22;

/*title and padding of a box, then one line per port on its longer side*/
const BOX_BASE = 48;
const ROW_GAP = 30;


/******************* Helpers *******************/

/*each component's column: 0 when nothing feeds it, else one more than its furthest provider;
  at most as many passes as components, so a loop of connectors can't keep it going*/
function columnsOf(composition: DesignComposition): Map<string, number>
{
	const columns = new Map(composition.components.map((component) => [component.name, 0]));

	for (let pass = 0; pass < composition.components.length; pass++)
	{
		for (const connector of composition.connectors)
		{
			const from = columns.get(connector.provider?.component ?? '');
			const to = connector.requester?.component ?? '';

			if ((from !== undefined) && columns.has(to) && ((columns.get(to) ?? 0) < (from + 1)))
			{
				columns.set(to, from + 1);
			}
		}
	}

	return columns;
}


/*the boxes, laid out the same way every time (positions aren't saved, ARXML has no place for them)*/
function nodesOf(composition: DesignComposition, design: Design): ComponentNode[]
{
	const columns = columnsOf(composition);
	const heights = new Map<number, number>();

	return composition.components.map((component) =>
	{
		const ports = design.components.find((swc) => swc.path === component.typePath)?.ports ?? [];
		const required = ports.filter((port) => port.direction === 'required').map((port) => port.name);
		const provided = ports.filter((port) => port.direction === 'provided').map((port) => port.name);
		const column = columns.get(component.name) ?? 0;
		const y = heights.get(column) ?? 0;

		/*rows in document order inside a column*/
		heights.set(column, y + BOX_BASE + (Math.max(required.length, provided.length, 1) * PORT_HEIGHT) + ROW_GAP);

		return {
			id: component.name,
			type: 'component',
			position: { x: column * COLUMN_WIDTH, y },
			data: { name: component.name, typeName: component.typePath?.split('/').pop() ?? '(no type)', required, provided },
		};
	});
}


/*one edge per connector, from the provider's port to the requester's; its id is the connector's path*/
function edgesOf(composition: DesignComposition): Edge[]
{
	return composition.connectors.filter((connector) => (connector.provider !== null) && (connector.requester !== null)).map((connector) => ({
		id: connector.path,
		source: connector.provider?.component ?? '',
		sourceHandle: connector.provider?.port ?? '',
		target: connector.requester?.component ?? '',
		targetHandle: connector.requester?.port ?? '',
		label: connector.name,
	}));
}


/******************* Components *******************/

/**
 * 	Description:                This Function is used to draw one component: required ports on the left, provided ones on the right
 * 	Parameters:                 - data: the component's name, type and ports
 * 	Returns:                    - React.JSX.Element: the box
 * 	Synch/Asynch:               Synch.
 */
function ComponentBox({ data }: NodeProps<ComponentNode>): React.JSX.Element
{
	const top = (index: number): number => BOX_BASE + (index * PORT_HEIGHT) - 10;

	return (
		<div className="diagram-box" data-testid={`node-${data.name}`} style={{ height: BOX_BASE + (Math.max(data.required.length, data.provided.length, 1) * PORT_HEIGHT) - 16 }}>
			<strong>{data.name}</strong> <span className="kind">{data.typeName}</span>
			{data.required.map((port, index) => (
				<span key={`r-${port}`}>
					<Handle type="target" position={Position.Left} id={port} style={{ top: top(index) }} data-testid={`port-${data.name}-${port}`} />
					<span className="port left" style={{ top: top(index) - 8 }}>{port}</span>
				</span>
			))}
			{data.provided.map((port, index) => (
				<span key={`p-${port}`}>
					<Handle type="source" position={Position.Right} id={port} style={{ top: top(index) }} data-testid={`port-${data.name}-${port}`} />
					<span className="port right" style={{ top: top(index) - 8 }}>{port}</span>
				</span>
			))}
		</div>
	);
}

const NODE_TYPES = { component: ComponentBox };


/**
 * 	Description:                This Function is used to fit every box in view once they're drawn and measured, again after
 * 								each reload. The fitView prop alone runs only on the first render, before the boxes exist
 * 	Parameters:                 - None
 * 	Returns:                    - null: it draws nothing
 * 	Synch/Asynch:               Synch.
 */
function FitWhenDrawn(): null
{
	const drawn = useNodesInitialized();
	const { fitView } = useReactFlow();

	useEffect(() =>
	{
		if (drawn)
		{
			void fitView();
		}
	}, [drawn, fitView]);

	return null;
}


/**
 * 	Description:                This Function is used to draw a composition; a drag from a provided port to a required one
 * 								asks for a connector, the Delete key removes what's selected
 * 	Parameters:                 - composition: what to draw
 * 								- design: the model, for each component's ports
 * 								- onConnect: gets "Component/Port" of the provider and the requester of a drawn connection
 * 								- onRemove: gets the path of each selected connector or component when Delete is pressed
 * 	Returns:                    - React.JSX.Element: the diagram
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, the edits go through the callbacks
 * 	Post Conditions:            The drawing only changes when the model does
 * 	Synch/Asynch:               Synch.
 */
export function CompositionDiagram({ composition, design, onConnect, onRemove }: {
	composition: DesignComposition;
	design: Design;
	onConnect: (provider: string, requester: string) => void;
	onRemove: (paths: string[]) => void;
}): React.JSX.Element
{
	const [nodes, setNodes, onNodesChange] = useNodesState<ComponentNode>([]);
	const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

	/*the model is the truth: a reload after an edit draws it again*/
	useEffect(() =>
	{
		setNodes(nodesOf(composition, design));
		setEdges(edgesOf(composition));
	}, [composition, design, setNodes, setEdges]);

	const connect = (connection: Connection): void =>
	{
		onConnect(`${connection.source}/${connection.sourceHandle ?? ''}`, `${connection.target}/${connection.targetHandle ?? ''}`);
	};

	/*nothing leaves the drawing by itself: the removes go to the model, and the reload shows what was really removed.
	  Only selected edges count: React Flow adds a removed box's connectors too, but those are refused like vgt does*/
	const beforeDelete = ({ nodes: gone, edges: cut }: { nodes: ComponentNode[]; edges: Edge[] }): Promise<false> =>
	{
		const paths = [...cut.filter((edge) => edge.selected === true).map((edge) => edge.id), ...gone.map((node) => `${composition.path}/${node.id}`)];

		if (paths.length > 0)
		{
			onRemove(paths);
		}

		return Promise.resolve(false);
	};

	return (
		<div className="diagram" data-testid="composition-diagram">
			<ReactFlow
				nodes={nodes}
				edges={edges}
				nodeTypes={NODE_TYPES}
				onNodesChange={onNodesChange}
				onEdgesChange={onEdgesChange}
				onConnect={connect}
				onBeforeDelete={beforeDelete}
				deleteKeyCode={['Delete', 'Backspace']}
			>
				<Background />
				<FitWhenDrawn />
			</ReactFlow>
		</div>
	);
}
