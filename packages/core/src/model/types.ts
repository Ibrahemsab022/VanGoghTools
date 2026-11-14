/***************************************************************************************************
 * @file:           types.ts
 * @brief:          Types of the AUTOSAR model: loaded files, the path index, issues and the typed views
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     09:20 PM, Saturday, November 14, 2026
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


/******************* System description (TPS_SystemTemplate) *******************/

/** A SYSTEM: the root composition and the communication elements it uses */
export interface SystemDescription
{
	shortName: string;
	path: string;
	category: string | undefined;

	/*SOFTWARE-COMPOSITION-TREF of each ROOT-SW-COMPOSITION-PROTOTYPE, as written*/
	rootCompositionPaths: string[];
	fibexElementPaths: string[];
	element: XmlElement;
}


/** A FRAME-PORT, I-PDU-PORT or I-SIGNAL-PORT of an ECU's connector */
export interface CommPort
{
	shortName: string;
	path: string;
	kind: 'frame' | 'pdu' | 'signal';
	direction: 'IN' | 'OUT' | undefined;
	connectorPath: string;
	ecuPath: string;
	element: XmlElement;
}


export interface EcuInstance
{
	shortName: string;
	path: string;
	connectors: { shortName: string; path: string; controllerPath: string | undefined; element: XmlElement }[];
	ports: CommPort[];
	element: XmlElement;
}


/** A frame, PDU or signal triggering on a channel */
export interface Triggering
{
	shortName: string;
	path: string;

	/*FRAME-REF, I-PDU-REF or I-SIGNAL-REF*/
	targetPath: string | undefined;

	/*the PDU triggerings of a frame triggering, the signal triggerings of a PDU triggering*/
	refs: string[];
	portPaths: string[];

	/*CAN frame triggerings only*/
	identifier: number | undefined;
	addressingMode: string | undefined;
	canFd: boolean;
	element: XmlElement;
}


export interface CanChannel
{
	shortName: string;
	path: string;
	connectorPaths: string[];
	frameTriggerings: Triggering[];
	pduTriggerings: Triggering[];
	signalTriggerings: Triggering[];
	element: XmlElement;
}


export interface CanCluster
{
	shortName: string;
	path: string;
	baudrate: number | undefined;
	channels: CanChannel[];
	element: XmlElement;
}


export interface CanFrame
{
	shortName: string;
	path: string;
	length: number | undefined;
	pdus: { pduPath: string | undefined; startPosition: number | undefined; element: XmlElement }[];
	element: XmlElement;
}


/** An I-SIGNAL-I-PDU with where each signal sits (startPosition in bits) */
export interface ISignalIPdu
{
	shortName: string;
	path: string;
	length: number | undefined;
	signals: { signalPath: string | undefined; startPosition: number | undefined; byteOrder: string | undefined; element: XmlElement }[];
	element: XmlElement;
}


export interface ISignal
{
	shortName: string;
	path: string;

	/*in bits*/
	length: number | undefined;
	systemSignalPath: string | undefined;
	element: XmlElement;
}


/******************* System mapping (TPS_SystemTemplate chapter 5) *******************/

/** A COMPONENT-IREF (Table B.1) or the component part of a DATA-ELEMENT-IREF (Table B.3), paths as written */
export interface ComponentInSystemRef
{
	contextCompositionPath: string | undefined;

	/*CONTEXT-COMPONENT-REFs, ordered from the outside in*/
	contextComponentPaths: string[];
	element: XmlElement;
}


/** A SWC-TO-ECU-MAPPING: which component prototypes run on which ECU [TPS_SYST_01001] */
export interface SwcToEcuMapping
{
	shortName: string;
	path: string;
	components: (ComponentInSystemRef & { targetPath: string | undefined })[];
	ecuPath: string | undefined;
	element: XmlElement;
}


/** A SENDER-RECEIVER-TO-SIGNAL-MAPPING: a data element of a component's port carried by a system signal [TPS_SYST_01030] */
export interface DataToSignalMapping
{
	dataElement: (ComponentInSystemRef & { portPath: string | undefined; dataPath: string | undefined }) | undefined;
	systemSignalPath: string | undefined;
	element: XmlElement;
}


/** Everything mapped in one SYSTEM (all its SYSTEM-MAPPINGs together), with the root it's mapped against */
export interface SystemMappings
{
	systemPath: string;

	/*the first ROOT-SW-COMPOSITION-PROTOTYPE (no variants) and the composition it points at*/
	rootPrototypePath: string | undefined;
	rootCompositionPath: string | undefined;
	swMappings: SwcToEcuMapping[];
	dataMappings: DataToSignalMapping[];
}


/******************* ECU view (TPS_SystemTemplate chapter 14) *******************/

/** One I-signal of a PDU, and the SWC data it carries on this ECU */
export interface EcuViewSignal
{
	signalPath: string;

	/*the I-SIGNAL-TO-I-PDU-MAPPING that places it in the PDU, what Com's ComSystemTemplateSystemSignalRef points at*/
	mappingPath: string;
	systemSignalPath: string | undefined;
	startPosition: number | undefined;
	length: number | undefined;
	byteOrder: string | undefined;

	/*"Component/Port/Data" on this ECU: who sends a sent signal, who reads a received one; derived = found through a
	  connector from the sender's mapping, the receiver side an extract supplements [TPS_SYST_01050]*/
	data: { name: string; derived: boolean }[];
}


export interface EcuViewPdu
{
	pduPath: string;
	length: number | undefined;

	/*where the PDU starts in its frame, in bits*/
	startPosition: number | undefined;
	signals: EcuViewSignal[];
}


/** A frame this ECU sends (OUT frame port) or receives (IN frame port) */
export interface EcuViewFrame
{
	direction: 'sent' | 'received';
	triggeringPath: string;
	framePath: string;
	channelPath: string;
	baudrate: number | undefined;
	identifier: number | undefined;
	addressingMode: string | undefined;
	canFd: boolean;
	length: number | undefined;
	pdus: EcuViewPdu[];
}


/** What one ECU runs, connects locally, sends and receives [TPS_SYST_01139] */
export interface EcuView
{
	ecuPath: string;
	systemPath: string;
	components: { path: string; typePath: string | undefined }[];

	/*"Component/Port" on both sides*/
	internalConnectors: { path: string; provider: string; requester: string }[];
	frames: EcuViewFrame[];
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
