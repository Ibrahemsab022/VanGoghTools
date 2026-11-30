/***************************************************************************************************
 * @file:           index.ts
 * @brief:          Public entry point of the core package (ARXML model, validation, generators)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     09:02 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Constants *******************/

/** Tool version, must match package.json (the test checks that for us) */
export const VERSION = '0.0.1';

/** The one AUTOSAR Classic release we follow, no mixing releases */
export const TARGET_AUTOSAR_RELEASE = 'R22-11';


/******************* XML (lossless, byte-identical round trip) *******************/

export { lineColumnOf, parseXml, XmlParseError } from './xml/parse.js';
export { childElements, findChild, serializeXml, setText, textOf } from './xml/serialize.js';
export { insertElement, removeElement } from './xml/edit.js';
export type { ElementSpec } from './xml/edit.js';
export type { XmlAttribute, XmlCData, XmlComment, XmlDocument, XmlElement, XmlNode, XmlProcessingInstruction, XmlText } from './xml/types.js';


/******************* AUTOSAR model (read-only views + reference checks) *******************/

export { AUTOSAR_NAMESPACE, loadModel } from './model/load.js';
export { checkBehaviors, readInternalBehaviors } from './model/behavior.js';
export { checkCompositions, readCompositions } from './model/composition.js';
export { checkMappings, readSystemMappings } from './model/mapping.js';
export { checkSystem, parseInteger, readCanClusters, readCanFrames, readEcuInstances, readISignalIPdus, readISignals, readSystems } from './model/system.js';
export { checkReferences } from './model/references.js';
export { checkEcucValues, loadBundledDefinitions } from './model/ecuc.js';
export { readEcucConfig } from './model/ecuc-view.js';
export type { EcucContainerView, EcucDefinitionInfo, EcucFieldView, EcucModuleView } from './model/ecuc-view.js';
export { checkRteConfig } from './model/rte.js';
export { checkModel } from './model/check.js';
export { readModelTree } from './model/tree.js';
export type { ModelTreeNode } from './model/tree.js';
export { author } from './model/author.js';
export type { AccessRole, AuthorAction, AuthorContext, AuthorResult, EventTrigger, PortData } from './model/author.js';
export { readEcucModuleValues, readImplementationDataTypes, readSenderReceiverInterfaces, readSwComponentTypes } from './model/views.js';
export type {
	ArModel, AssemblyConnector, CanChannel, CanCluster, CanFrame, CommPort, ComponentInSystemRef, ComponentPrototype, Composition, DataElement, DataToSignalMapping, EcuInstance, EcuView, EcuViewFrame, EcuViewPdu, EcuViewSignal, ISignal, ISignalIPdu, SystemDescription, Triggering, EcucContainerValue, EcucModuleValues, EcucParameterValue, EcucReferenceValue,
	ImplementationDataType, ModelEntry, ModelFile, ModelIssue, PortInstanceRef, PortPrototype, RteEvent, RunnableEntity, SenderReceiverInterface,
	SwcInternalBehavior, SwcToEcuMapping, SwComponentType, SystemMappings, VariableAccess,
} from './model/types.js';


/******************* Generators *******************/

export { generateConfig } from './generate/config.js';
export { generateRte } from './generate/rte.js';
export { generateBuild, makeBuild } from './generate/build.js';
export type { BuildResult, ProgramResult, RunProgram } from './generate/build.js';
export { generateContract, readRteApis } from './generate/contract.js';
export type { ContractResult, GeneratedFile, RteApiInfo, RteApisResult } from './generate/contract.js';
export { generateEcuExtract } from './generate/ecu-extract.js';
export { busFile, generateBusDescription, listBusEcus } from './generate/bus.js';
export type { BusDescriptionResult, BusEcu, BusEcus } from './generate/bus.js';
export { generateEcuView } from './generate/extract.js';
export type { EcuViewResult } from './generate/extract.js';
export { extractEcu } from './model/extract.js';


/******************* Schema (download on demand, never shipped) *******************/

export { fetchSchema, findSchema, R22_11_SCHEMA, schemaCacheDir } from './schema/fetch.js';
export type { FetchSchemaOptions, SchemaSource } from './schema/fetch.js';
export { validateAgainstSchema } from './schema/validate.js';
export type { SchemaFiles } from './schema/validate.js';
export { loadSubtypes, readSubtypes } from './schema/subtypes.js';
export { buildSchemaIndex, contentModelFor, loadSchemaIndex, SchemaIndex } from './schema/order.js';
export type { ContentModel } from './schema/order.js';
