/***************************************************************************************************
 * @file:           views.ts
 * @brief:          Typed, read-only views of the model: SWCs and ports, S/R interfaces, data types, ECUC values
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     08:25 PM, Tuesday, November 10, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { childElements, findChild, textOf } from '../xml/serialize.js';
import type { XmlElement } from '../xml/types.js';
import type {
	ArModel, DataElement, EcucContainerValue, EcucModuleValues, EcucParameterValue, EcucReferenceValue,
	ImplementationDataType, ModelEntry, PortPrototype, SenderReceiverInterface, SwComponentType,
} from './types.js';


/******************* Constants *******************/

/*every concrete SwComponentType in the R22-11 schema*/
const SW_COMPONENT_TYPE_TAGS: ReadonlySet<string> = new Set([
	'APPLICATION-SW-COMPONENT-TYPE',
	'COMPLEX-DEVICE-DRIVER-SW-COMPONENT-TYPE',
	'COMPOSITION-SW-COMPONENT-TYPE',
	'ECU-ABSTRACTION-SW-COMPONENT-TYPE',
	'NV-BLOCK-SW-COMPONENT-TYPE',
	'PARAMETER-SW-COMPONENT-TYPE',
	'SENSOR-ACTUATOR-SW-COMPONENT-TYPE',
	'SERVICE-PROXY-SW-COMPONENT-TYPE',
	'SERVICE-SW-COMPONENT-TYPE',
]);

/*port tag -> direction and the tag of its interface reference*/
const PORT_KINDS: Readonly<Record<string, { direction: PortPrototype['direction']; interfaceRef: string }>> = {
	'P-PORT-PROTOTYPE': { direction: 'provided', interfaceRef: 'PROVIDED-INTERFACE-TREF' },
	'R-PORT-PROTOTYPE': { direction: 'required', interfaceRef: 'REQUIRED-INTERFACE-TREF' },
	'PR-PORT-PROTOTYPE': { direction: 'providedRequired', interfaceRef: 'PROVIDED-REQUIRED-INTERFACE-TREF' },
};


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to list every SWC type with its ports
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - SwComponentType[]: in the order they appear (file order, then document order)
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function readSwComponentTypes(model: ArModel): SwComponentType[]
{
	return entriesOf(model, (tag) => SW_COMPONENT_TYPE_TAGS.has(tag)).map((entry) =>
	{
		const ports: PortPrototype[] = [];

		for (const port of childrenOf(findChild(entry.element, 'PORTS')))
		{
			const kind = PORT_KINDS[port.name];

			if (kind !== undefined)
			{
				const shortName = shortNameOf(port);
				ports.push({ shortName, path: `${entry.path}/${shortName}`, direction: kind.direction, interfacePath: childText(port, kind.interfaceRef), element: port });
			}
		}

		return { shortName: shortNameOf(entry.element), path: entry.path, kind: entry.element.name, ports, element: entry.element };
	});
}


/**
 * 	Description:                This Function is used to list every sender/receiver interface with its data elements
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - SenderReceiverInterface[]
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function readSenderReceiverInterfaces(model: ArModel): SenderReceiverInterface[]
{
	return entriesOf(model, (tag) => tag === 'SENDER-RECEIVER-INTERFACE').map((entry) =>
	{
		const dataElements: DataElement[] = childrenOf(findChild(entry.element, 'DATA-ELEMENTS'))
			.filter((element) => element.name === 'VARIABLE-DATA-PROTOTYPE')
			.map((element) =>
			{
				const shortName = shortNameOf(element);
				return { shortName, path: `${entry.path}/${shortName}`, typePath: childText(element, 'TYPE-TREF'), element };
			});

		return { shortName: shortNameOf(entry.element), path: entry.path, dataElements, element: entry.element };
	});
}


/**
 * 	Description:                This Function is used to list every implementation data type
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - ImplementationDataType[]
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function readImplementationDataTypes(model: ArModel): ImplementationDataType[]
{
	return entriesOf(model, (tag) => tag === 'IMPLEMENTATION-DATA-TYPE').map((entry) =>
	{
		/*no variants in our models, so the first conditional holds the properties*/
		const defProps = findChild(entry.element, 'SW-DATA-DEF-PROPS');
		const props = (defProps === undefined) ? undefined : childrenOf(findChild(defProps, 'SW-DATA-DEF-PROPS-VARIANTS'))[0];
		const typeReferencePath = (props === undefined) ? undefined : childText(props, 'IMPLEMENTATION-DATA-TYPE-REF');

		return { shortName: shortNameOf(entry.element), path: entry.path, category: childText(entry.element, 'CATEGORY'), typeReferencePath, element: entry.element };
	});
}


/**
 * 	Description:                This Function is used to list every ECUC module configuration with its containers
 * 	Parameters:                 - model: a model from loadModel()
 * 	Returns:                    - EcucModuleValues[]: definition paths are read as written, not resolved
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function readEcucModuleValues(model: ArModel): EcucModuleValues[]
{
	return entriesOf(model, (tag) => tag === 'ECUC-MODULE-CONFIGURATION-VALUES').map((entry) =>
	{
		return {
			shortName: shortNameOf(entry.element),
			path: entry.path,
			definitionPath: childText(entry.element, 'DEFINITION-REF'),
			containers: readContainers(findChild(entry.element, 'CONTAINERS'), entry.path),
			element: entry.element,
		};
	});
}


/******************* Helpers *******************/

/*first entry of each indexed path whose tag matches, Map order is discovery order*/
export function entriesOf(model: ArModel, matches: (tag: string) => boolean): ModelEntry[]
{
	const found: ModelEntry[] = [];

	for (const list of model.byPath.values())
	{
		const first = list[0];

		if ((first !== undefined) && matches(first.element.name))
		{
			found.push(first);
		}
	}

	return found;
}


/*child elements of an optional wrapper like PORTS or CONTAINERS, a missing wrapper just means none*/
export function childrenOf(wrapper: XmlElement | undefined): XmlElement[]
{
	return (wrapper === undefined) ? [] : childElements(wrapper);
}


export function shortNameOf(element: XmlElement): string
{
	return childText(element, 'SHORT-NAME') ?? '';
}


/*the short name at the end of a path*/
export function lastName(path: string): string
{
	return path.slice(path.lastIndexOf('/') + 1);
}


/*trimmed text of a direct child, undefined if there's no such child*/
export function childText(element: XmlElement, name: string): string | undefined
{
	const child = findChild(element, name);

	return (child === undefined) ? undefined : textOf(child).trim();
}


/*ECUC-CONTAINER-VALUEs inside a CONTAINERS/SUB-CONTAINERS wrapper, recursion is fine, containers nest only a few levels*/
function readContainers(wrapper: XmlElement | undefined, parentPath: string): EcucContainerValue[]
{
	return childrenOf(wrapper)
		.filter((element) => element.name === 'ECUC-CONTAINER-VALUE')
		.map((element) =>
		{
			const shortName = shortNameOf(element);
			const path = `${parentPath}/${shortName}`;

			return {
				shortName,
				path,
				definitionPath: childText(element, 'DEFINITION-REF'),
				parameters: readParameters(findChild(element, 'PARAMETER-VALUES')),
				references: readReferences(findChild(element, 'REFERENCE-VALUES')),
				subContainers: readContainers(findChild(element, 'SUB-CONTAINERS'), path),
				element,
			};
		});
}


/*numerical and textual values, add-info values are skipped for now*/
function readParameters(wrapper: XmlElement | undefined): EcucParameterValue[]
{
	const parameters: EcucParameterValue[] = [];

	for (const element of childrenOf(wrapper))
	{
		const kind = (element.name === 'ECUC-NUMERICAL-PARAM-VALUE') ? 'numerical' : (element.name === 'ECUC-TEXTUAL-PARAM-VALUE') ? 'textual' : undefined;

		if (kind !== undefined)
		{
			parameters.push({ definitionPath: childText(element, 'DEFINITION-REF'), kind, value: childText(element, 'VALUE'), element });
		}
	}

	return parameters;
}


/*plain reference values, instance references come later*/
function readReferences(wrapper: XmlElement | undefined): EcucReferenceValue[]
{
	return childrenOf(wrapper)
		.filter((element) => element.name === 'ECUC-REFERENCE-VALUE')
		.map((element) => ({ definitionPath: childText(element, 'DEFINITION-REF'), valuePath: childText(element, 'VALUE-REF'), element }));
}
