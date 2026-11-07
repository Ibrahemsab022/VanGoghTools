/***************************************************************************************************
 * @file:           types.ts
 * @brief:          Types of the AUTOSAR model: loaded files, the path index, issues and the typed views
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     02:17 PM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import type { XmlDocument, XmlElement } from '../xml/types.js';


/******************* Model *******************/

/** One loaded .arxml file */
export interface ModelFile
{
	name: string;
	text: string;
	doc: XmlDocument;
}


/** One identifiable element (it has a SHORT-NAME) and where it lives */
export interface ModelEntry
{
	path: string;
	element: XmlElement;
	file: ModelFile;
}


/** All loaded files plus the index from absolute short-name path to element(s) */
export interface ArModel
{
	files: ModelFile[];

	/*a list per path because a package split over files shows up once per file [TPS_GST_00417]*/
	byPath: Map<string, ModelEntry[]>;
}


/** A problem found while loading or checking, with everything an editor needs to jump to it */
export interface ModelIssue
{
	severity: 'error' | 'warning';
	file: string;
	line: number;
	column: number;
	message: string;
}


/******************* Software components *******************/

export interface PortPrototype
{
	shortName: string;
	path: string;
	direction: 'provided' | 'required' | 'providedRequired';

	/*the interface path as written, undefined if the port has no interface ref*/
	interfacePath: string | undefined;
	element: XmlElement;
}


export interface SwComponentType
{
	shortName: string;
	path: string;

	/*the XML tag, e.g. APPLICATION-SW-COMPONENT-TYPE*/
	kind: string;
	ports: PortPrototype[];
	element: XmlElement;
}


/******************* Compositions *******************/

/** A SW-COMPONENT-PROTOTYPE: one use of a SWC type inside a composition [TPS_SWCT_01036] */
export interface ComponentPrototype
{
	shortName: string;
	path: string;

	/*the TYPE-TREF as written, undefined if it's missing*/
	typePath: string | undefined;
	element: XmlElement;
}


/** One side of an assembly connector: which component (context) and which of its type's ports (target) */
export interface PortInstanceRef
{
	contextPath: string | undefined;
	portPath: string | undefined;

	/*the PROVIDER-IREF or REQUESTER-IREF element*/
	element: XmlElement;
}


/** An ASSEMBLY-SW-CONNECTOR between two components of the same composition [TPS_SWCT_01082] */
export interface AssemblyConnector
{
	shortName: string;
	path: string;
	provider: PortInstanceRef | undefined;
	requester: PortInstanceRef | undefined;
	element: XmlElement;
}


/** A COMPOSITION-SW-COMPONENT-TYPE with its components and assembly connectors [TPS_SWCT_01035] */
export interface Composition
{
	shortName: string;
	path: string;
	components: ComponentPrototype[];
	connectors: AssemblyConnector[];
	element: XmlElement;
}


/******************* Internal behavior *******************/

/** One VARIABLE-ACCESS: which port and which data element a runnable touches (paths as written) */
export interface VariableAccess
{
	shortName: string;
	portPath: string | undefined;
	dataElementPath: string | undefined;
	element: XmlElement;
}


export interface RunnableEntity
{
	shortName: string;
	path: string;

	/*the C function name the RTE calls [constr_1936]*/
	symbol: string | undefined;
	minimumStartInterval: number | undefined;
	canBeInvokedConcurrently: boolean | undefined;
	dataReadAccesses: VariableAccess[];
	dataWriteAccesses: VariableAccess[];
	dataSendPoints: VariableAccess[];
	dataReceivePointsByArgument: VariableAccess[];
	dataReceivePointsByValue: VariableAccess[];
	element: XmlElement;
}


/** What starts a runnable, init/timing/data-received are modeled, everything else is listed as 'other' */
export interface RteEvent
{
	shortName: string;
	path: string;
	kind: 'init' | 'timing' | 'dataReceived' | 'other';

	/*the XML tag, e.g. TIMING-EVENT or OPERATION-INVOKED-EVENT*/
	tag: string;
	startOnEventPath: string | undefined;

	/*timing events only, in seconds*/
	periodSeconds: number | undefined;

	/*data-received events only, from DATA-IREF*/
	portPath: string | undefined;
	dataElementPath: string | undefined;
	element: XmlElement;
}


export interface SwcInternalBehavior
{
	shortName: string;
	path: string;

	/*the SWC type that owns this behavior*/
	swcPath: string;
	runnables: RunnableEntity[];
	events: RteEvent[];
	element: XmlElement;
}


/******************* Interfaces and data types *******************/

export interface DataElement
{
	shortName: string;
	path: string;
	typePath: string | undefined;
	element: XmlElement;
}


export interface SenderReceiverInterface
{
	shortName: string;
	path: string;
	dataElements: DataElement[];
	element: XmlElement;
}


export interface ImplementationDataType
{
	shortName: string;
	path: string;
	category: string | undefined;

	/*the redefined IDT of a TYPE_REFERENCE (SW-DATA-DEF-PROPS > ... > IMPLEMENTATION-DATA-TYPE-REF), as written*/
	typeReferencePath: string | undefined;
	element: XmlElement;
}


/******************* ECU configuration values *******************/

export interface EcucParameterValue
{
	definitionPath: string | undefined;
	kind: 'numerical' | 'textual';
	value: string | undefined;
	element: XmlElement;
}


export interface EcucReferenceValue
{
	definitionPath: string | undefined;
	valuePath: string | undefined;
	element: XmlElement;
}


export interface EcucContainerValue
{
	shortName: string;
	path: string;
	definitionPath: string | undefined;
	parameters: EcucParameterValue[];
	references: EcucReferenceValue[];
	subContainers: EcucContainerValue[];
	element: XmlElement;
}


export interface EcucModuleValues
{
	shortName: string;
	path: string;
	definitionPath: string | undefined;
	containers: EcucContainerValue[];
	element: XmlElement;
}
