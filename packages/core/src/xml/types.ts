/***************************************************************************************************
 * @file:           types.ts
 * @brief:          Node types of the lossless XML tree, every node keeps the exact text it came from
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     05:09 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Attributes *******************/

/** One attribute of a start tag, value is already decoded (entities resolved) */
export interface XmlAttribute
{
	name: string;
	value: string;
}


/******************* Nodes *******************/

/** An element, the raw start/end tags are kept so untouched elements come back byte-identical */
export interface XmlElement
{
	kind: 'element';
	name: string;
	attributes: XmlAttribute[];
	children: XmlNode[];

	/*exactly as written in the file, e.g. '<SHORT-NAME>' or '<VALUE />'*/
	rawOpen: string;

	/*null means the element was self-closing ('<VALUE/>')*/
	rawClose: string | null;

	/*where the '<' of the start tag sits in the source string, for error messages (see lineColumnOf)*/
	offset: number;
}


/** Character data, raw keeps the entities and line endings, value is what the text actually means */
export interface XmlText
{
	kind: 'text';
	raw: string;
	value: string;
}


/** A <!-- comment -->, kept as-is */
export interface XmlComment
{
	kind: 'comment';
	raw: string;
}


/** A <![CDATA[ ... ]]> section, value is the content between the markers */
export interface XmlCData
{
	kind: 'cdata';
	raw: string;
	value: string;
}


/** A processing instruction like <?xml version="1.0"?>, kept as-is */
export interface XmlProcessingInstruction
{
	kind: 'pi';
	target: string;
	raw: string;
}


export type XmlNode = XmlElement | XmlText | XmlComment | XmlCData | XmlProcessingInstruction;


/******************* Document *******************/

/** A whole file: what's before the root, the root itself, and what's after it */
export interface XmlDocument
{
	/*the file started with a UTF-8 byte order mark, we keep it so the bytes match*/
	bom: boolean;
	prolog: XmlNode[];
	root: XmlElement;
	epilog: XmlNode[];
}
