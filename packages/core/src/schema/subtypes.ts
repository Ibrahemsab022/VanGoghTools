/***************************************************************************************************
 * @file:           subtypes.ts
 * @brief:          Reads which classes count as which (the --SUBTYPES-ENUM lists) out of the cached XSD
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:34 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readSchemaFile } from './validate.js';


/******************* Constants *******************/

/*each <xsd:simpleType name="X--SUBTYPES-ENUM"> lists X itself and every class derived from it*/
const LIST_PATTERN = /<xsd:simpleType name="([A-Z0-9-]+)--SUBTYPES-ENUM">([\s\S]*?)<\/xsd:simpleType>/g;
const VALUE_PATTERN = /<xsd:enumeration value="([^"]+)"/g;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to read the subtype lists out of an AUTOSAR XSD
 * 	Parameters:                 - xsdText: the schema file's content
 * 	Returns:                    - Map: class tag -> every tag that counts as that class (itself included)
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            The table lives in memory only, it's AUTOSAR material and never gets saved
 * 	Synch/Asynch:               Synch.
 */
export function readSubtypes(xsdText: string): Map<string, Set<string>>
{
	const table = new Map<string, Set<string>>();

	/*one pass over the whole schema, about 15 ms for the 9 MB R22-11 XSD*/
	for (const list of xsdText.matchAll(LIST_PATTERN))
	{
		const [, name = '', body = ''] = list;
		table.set(name, new Set([...body.matchAll(VALUE_PATTERN)].map((value) => value[1] ?? '')));
	}

	return table;
}


/**
 * 	Description:                This Function is used to load the subtype table from a schema file
 * 	Parameters:                 - xsdPath: path of the cached AUTOSAR XSD
 * 	Returns:                    - Map: see readSubtypes()
 * 	Preconditions:              - None
 * 	Side effects:               Reads the file
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error if the file can't be read
 */
export function loadSubtypes(xsdPath: string): Map<string, Set<string>>
{
	return readSubtypes(readSchemaFile(xsdPath));
}
