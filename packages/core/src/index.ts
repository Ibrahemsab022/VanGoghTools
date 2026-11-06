/***************************************************************************************************
 * @file:           index.ts
 * @brief:          Public entry point of the core package (ARXML model, validation, generators)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     04:56 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Constants *******************/

/** Tool version, must match package.json (the test checks that for us) */
export const VERSION = '0.0.1';

/** The one AUTOSAR Classic release we follow, no mixing releases */
export const TARGET_AUTOSAR_RELEASE = 'R22-11';


/******************* XML (lossless, byte-identical round trip) *******************/

export { parseXml, XmlParseError } from './xml/parse.js';
export { childElements, findChild, serializeXml, setText, textOf } from './xml/serialize.js';
export type { XmlAttribute, XmlCData, XmlComment, XmlDocument, XmlElement, XmlNode, XmlProcessingInstruction, XmlText } from './xml/types.js';
