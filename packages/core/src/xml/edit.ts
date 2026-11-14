/***************************************************************************************************
 * @file:           edit.ts
 * @brief:          Inserts and removes elements in schema order, formatted like AUTOSAR asks, the rest untouched
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     08:25 PM, Saturday, November 14, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { ancestorsOf, type SchemaIndex } from '../schema/order.js';
import { childElements, escapeText } from './serialize.js';
import type { XmlDocument, XmlElement, XmlNode, XmlText } from './types.js';


/******************* Types *******************/

/** A plain description of new content, e.g. { name: 'R-PORT-PROTOTYPE', children: [{ name: 'SHORT-NAME', text: 'In' }] } */
export interface ElementSpec
{
	name: string;
	attributes?: Readonly<Record<string, string>>;

	/*text of a leaf, plain (escaping is done here)*/
	text?: string;

	/*in any order, they get sorted the way the schema wants*/
	children?: readonly ElementSpec[];
}


/*line ending of the file and the indentation around the parent*/
interface Layout
{
	eol: string;
	parentIndent: string;
	childIndent: string;
}


/******************* Constants *******************/

/*[TPS_ASR_00019] 2 characters of indentation per level*/
const INDENT_STEP = '  ';

/*the line break plus indentation at the end of a whitespace text node*/
const LINE_START = /(\r?\n)([ \t]*)$/;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to add a new element where the schema wants it among its siblings
 * 	Parameters:                 - doc: the document parent belongs to
 * 								- parent: the element that gets the new child
 * 								- spec: what to add, nested children included
 * 								- schema: from loadSchemaIndex(), decides the order and what's allowed
 * 								- before: optional child of parent with the same rank, the new element goes in front of
 * 								  it (for orders the schema doesn't know, like ECUC values sorted by name)
 * 	Returns:                    - XmlElement: the new element, so more can be added inside it
 * 	Preconditions:              - parent is part of doc
 * 	Side effects:               Changes parent's children (and opens it up if it was self-closing)
 * 	Post Conditions:            Serializing gives the old file plus only the new lines, written with [TPS_ASR_00019]
 * 								formatting (2 spaces per level, own line per element, attributes sorted, one
 * 								per line when several), empty elements as <X></X> [TPS_ASR_00015], line endings
 * 								like the rest of the file
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error if the schema doesn't allow spec (or one of its children) there, before anything changes
 */
export function insertElement(doc: XmlDocument, parent: XmlElement, spec: ElementSpec, schema: SchemaIndex, before?: XmlElement): XmlElement
{
	const ancestors = ancestorsOf(doc, parent);
	const path = ancestors.map((ancestor) => ancestor.name);
	const model = schema.modelAt(path);
	const rank = model.rankOf(spec.name);
	const layout = layoutOf(doc, ancestors);

	/*build (and check) everything first, so a bad spec leaves the document as it was*/
	const element = build(spec, path, schema, layout.childIndent, layout.eol);
	const lead = whitespace(layout.eol + layout.childIndent);
	const siblings = parent.children;

	/*after the last sibling that may come before us, same rank included (a choice keeps the order things were added)*/
	let after = -1;
	let first = -1;

	siblings.forEach((node, index) =>
	{
		if (node.kind === 'element')
		{
			first = (first === -1) ? index : first;

			if ((model.ranks.get(node.name) ?? -1) <= rank)
			{
				after = index;
			}
		}
	});

	if ((before !== undefined) && siblings.includes(before))
	{
		siblings.splice(siblings.indexOf(before), 0, element, lead);
	}

	else if (after !== -1)
	{
		siblings.splice(after + 1, 0, lead, element);
	}

	else if (first !== -1)
	{
		siblings.splice(first, 0, element, lead);
	}

	else
	{
		/*an empty parent: its whitespace goes, comments stay in front, the end tag gets its own line*/
		const kept = siblings.filter((node) => !isBlank(node)).flatMap((node) => [lead, node]);

		parent.children = [...kept, lead, element, whitespace(layout.eol + layout.parentIndent)];

		/*[TPS_ASR_00015] a self-closing parent becomes a start/end pair*/
		if (parent.rawClose === null)
		{
			parent.rawOpen = parent.rawOpen.replace(/[ \t\r\n]*\/>$/, '>');
			parent.rawClose = `</${parent.name}>`;
		}
	}

	return element;
}


/**
 * 	Description:                This Function is used to remove an element, and a wrapper it leaves empty
 * 	Parameters:                 - doc: the document element belongs to
 * 								- element: the element to remove
 * 								- schema: from loadSchemaIndex(), tells which parents are wrappers
 * 	Returns:                    - void
 * 	Preconditions:              - element is part of doc
 * 	Side effects:               Changes the parent's children
 * 	Post Conditions:            The element and the whitespace in front of it are gone, nothing else changes; a
 * 								wrapper like PORTS with no elements left goes too [TPS_ASR_00016]
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error for the root element, or if element isn't in doc
 */
export function removeElement(doc: XmlDocument, element: XmlElement, schema: SchemaIndex): void
{
	const ancestors = ancestorsOf(doc, element);
	const parent = ancestors[ancestors.length - 2];

	if (parent === undefined)
	{
		throw new Error(`<${element.name}> is the root element, a file can't exist without it. Delete the file instead.`);
	}

	const index = parent.children.indexOf(element);
	const before = parent.children[index - 1];
	const start = ((before !== undefined) && isBlank(before)) ? index - 1 : index;

	parent.children.splice(start, index - start + 1);

	/*[TPS_ASR_00016] an empty wrapper means "not set", so it shouldn't stay in the file*/
	if ((childElements(parent).length === 0) && schema.modelAt(ancestors.slice(0, -1).map((ancestor) => ancestor.name)).wrapper)
	{
		removeElement(doc, parent, schema);
	}
}


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to turn a spec into tree nodes, checked against the schema
 * 	Parameters:                 - spec: the element to build
 * 								- parentPath: tag names from the root down to its parent
 * 								- schema: the schema index
 * 								- indent: indentation of the element's own start tag
 * 								- eol: the file's line ending
 * 	Returns:                    - XmlElement: new nodes only, nothing shared with the document
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Children come out sorted by schema rank (stable, so same-rank ones keep their order)
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error if the schema doesn't allow an element where it would go
 */
function build(spec: ElementSpec, parentPath: readonly string[], schema: SchemaIndex, indent: string, eol: string): XmlElement
{
	const path = [...parentPath, spec.name];
	const model = schema.modelAt(path);
	const attributes = Object.entries(spec.attributes ?? {}).sort(([a], [b]) => ((a < b) ? -1 : 1)).map(([name, value]) => ({ name, value }));
	const element: XmlElement = {
		kind: 'element',
		name: spec.name,
		attributes,
		children: [],
		rawOpen: openTag(spec.name, attributes, indent, eol),
		rawClose: `</${spec.name}>`,

		/*new nodes have no place in the source file*/
		offset: -1,
	};

	/*every child gets checked here, sort() alone skips the check when there's only one*/
	const children = (spec.children ?? []).map((child) => ({ child, rank: model.rankOf(child.name) }))
		.sort((a, b) => a.rank - b.rank)
		.map((item) => item.child);

	if ((children.length > 0) && (spec.text !== undefined))
	{
		throw new Error(`<${spec.name}> was given both text and child elements, AUTOSAR elements hold one or the other.`);
	}

	for (const child of children)
	{
		element.children.push(whitespace(eol + indent + INDENT_STEP), build(child, path, schema, indent + INDENT_STEP, eol));
	}

	if (children.length > 0)
	{
		element.children.push(whitespace(eol + indent));
	}

	else if ((spec.text !== undefined) && (spec.text !== ''))
	{
		element.children.push({ kind: 'text', raw: escapeText(spec.text), value: spec.text });
	}

	return element;
}


/*[TPS_ASR_00019] attributes sorted, and with more than one each goes on its own line*/
function openTag(name: string, attributes: readonly { name: string; value: string }[], indent: string, eol: string): string
{
	const written = attributes.map((attribute) => `${attribute.name}="${escapeAttribute(attribute.value)}"`);

	if (written.length <= 1)
	{
		return `<${[name, ...written].join(' ')}>`;
	}

	return `<${name}${written.map((attribute) => eol + indent + INDENT_STEP + attribute).join('')}>`;
}


/**
 * 	Description:                This Function is used to find the line ending and indentation to write new lines with
 * 	Parameters:                 - doc: the document
 * 								- ancestors: root down to the parent that gets a new child
 * 	Returns:                    - Layout
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Copied from the existing siblings if there are any, else the parent's own indent
 * 								+ 2 spaces, else 2 spaces per level with LF
 * 	Synch/Asynch:               Synch.
 */
function layoutOf(doc: XmlDocument, ancestors: readonly XmlElement[]): Layout
{
	const parent = ancestors[ancestors.length - 1] as XmlElement;
	const grandparent = ancestors[ancestors.length - 2];
	const around = (grandparent === undefined) ? doc.prolog : grandparent.children;
	const own = lineStartBefore(around, around.indexOf(parent));
	const eol = own?.eol ?? '\n';
	const parentIndent = own?.indent ?? INDENT_STEP.repeat(ancestors.length - 1);

	/*siblings already there know best how this file is indented*/
	const firstChild = parent.children.findIndex((node) => node.kind === 'element');
	const sibling = (firstChild === -1) ? undefined : lineStartBefore(parent.children, firstChild);

	return {
		eol: sibling?.eol ?? eol,
		parentIndent,
		childIndent: sibling?.indent ?? (parentIndent + INDENT_STEP),
	};
}


/*line break and indentation right before nodes[index], when the node in front of it is whitespace ending in one*/
function lineStartBefore(nodes: readonly XmlNode[], index: number): { eol: string; indent: string } | undefined
{
	const before = (index > 0) ? nodes[index - 1] : undefined;
	const match = ((before !== undefined) && isBlank(before)) ? LINE_START.exec(before.raw) : null;

	return (match === null) ? undefined : { eol: match[1] ?? '\n', indent: match[2] ?? '' };
}


function isBlank(node: XmlNode): node is XmlText
{
	return (node.kind === 'text') && /^[ \t\r\n]*$/.test(node.raw);
}


function whitespace(raw: string): XmlText
{
	return { kind: 'text', raw, value: raw.replace(/\r\n/g, '\n') };
}


/*attribute values also need quotes escaped, and \r \n \t as references so they survive normalization (XML 1.0 3.3.3)*/
function escapeAttribute(value: string): string
{
	return value.replace(/[&<"\r\n\t]/g, (ch) =>
	{
		switch (ch)
		{
			case '&': return '&amp;';
			case '<': return '&lt;';
			case '"': return '&quot;';
			case '\r': return '&#13;';
			case '\n': return '&#10;';
			default: return '&#9;';
		}
	});
}
