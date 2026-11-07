/***************************************************************************************************
 * @file:           serialize.ts
 * @brief:          Writes the lossless tree back out, plus the small edit and navigation helpers
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     11:17 AM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import type { XmlDocument, XmlElement, XmlNode } from './types.js';


/******************* Serialize *******************/

/**
 * 	Description:                This Function is used to turn a parsed document back into text
 * 	Parameters:                 - doc: a document from parseXml(), edited or not
 * 	Returns:                    - string: the file content
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Untouched nodes come out byte-identical to the original file
 * 	Synch/Asynch:               Synch.
 */
export function serializeXml(doc: XmlDocument): string
{
	const out: string[] = doc.bom ? ['﻿'] : [];

	/*an explicit stack like the parser, strings on it are end tags waiting for their turn*/
	const pending: (XmlNode | string)[] = [...doc.prolog, doc.root, ...doc.epilog].reverse();

	for (let item = pending.pop(); item !== undefined; item = pending.pop())
	{
		if (typeof item === 'string')
		{
			out.push(item);
		}

		else if (item.kind === 'element')
		{
			out.push(item.rawOpen);

			if (item.rawClose !== null)
			{
				pending.push(item.rawClose);
			}

			for (let i = item.children.length - 1; i >= 0; i--)
			{
				const child = item.children[i];

				if (child !== undefined)
				{
					pending.push(child);
				}
			}
		}

		else
		{
			out.push(item.raw);
		}
	}

	return out.join('');
}


/******************* Edit *******************/

/*what has to be escaped in character data, \r too so it isn't normalized away on the next parse (XML 1.0 2.11)*/
export function escapeText(value: string): string
{
	return value.replace(/[&<>\r]/g, (ch) =>
	{
		switch (ch)
		{
			case '&': return '&amp;';
			case '<': return '&lt;';
			case '>': return '&gt;';
			default: return '&#13;';
		}
	});
}


/**
 * 	Description:                This Function is used to replace the text of a leaf element, e.g. a SHORT-NAME or VALUE
 * 	Parameters:                 - element: the element to change, it must not have child elements
 * 								- value: the new text, plain (escaping is done here)
 * 	Returns:                    - void
 * 	Preconditions:              - element came from parseXml() and has no child elements
 * 	Side effects:               Replaces the element's children (comments inside it go too)
 * 	Post Conditions:            Only this element's text changes when serialized, a self-closing tag
 * 								becomes a start/end pair [TPS_ASR_00015]
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error if the element has child elements
 */
export function setText(element: XmlElement, value: string): void
{
	if (element.children.some((child) => child.kind === 'element'))
	{
		throw new Error(`setText only works on leaf elements, <${element.name}> has child elements and they would be lost.`);
	}

	element.children = (value === '') ? [] : [{ kind: 'text', raw: escapeText(value), value }];

	/*[TPS_ASR_00015] empty elements are written as <X></X>, so <X/> with a value becomes a start/end pair*/
	if ((element.rawClose === null) && (value !== ''))
	{
		element.rawOpen = element.rawOpen.replace(/[ \t\r\n]*\/>$/, '>');
		element.rawClose = `</${element.name}>`;
	}
}


/******************* Navigation *******************/

/** Direct child elements only, text/comments/PIs are skipped */
export function childElements(element: XmlElement): XmlElement[]
{
	return element.children.filter((child): child is XmlElement => child.kind === 'element');
}


/** First direct child element with that tag name, or undefined */
export function findChild(element: XmlElement, name: string): XmlElement | undefined
{
	return element.children.find((child): child is XmlElement => (child.kind === 'element') && (child.name === name));
}


/** The element's own text: its direct text and CDATA children joined, decoded */
export function textOf(element: XmlElement): string
{
	let text = '';

	for (const child of element.children)
	{
		if ((child.kind === 'text') || (child.kind === 'cdata'))
		{
			text += child.value;
		}
	}

	return text;
}
