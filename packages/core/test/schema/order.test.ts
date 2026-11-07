/***************************************************************************************************
 * @file:           order.test.ts
 * @brief:          Tests for the schema index: which children an element may have, and in which order
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     11:17 AM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { buildSchemaIndex, contentModelFor, loadSchemaIndex } from '../../src/schema/order.js';
import { parseXml } from '../../src/xml/parse.js';
import type { XmlDocument, XmlElement } from '../../src/xml/types.js';


/******************* Helpers *******************/

const XSD_URL = new URL('../fixtures/schema/mini-ordered.xsd', import.meta.url);
const index = buildSchemaIndex(readFileSync(XSD_URL, 'utf8'));

/*a document shaped like the mini schema, one THING and one GADGET*/
const DOC = parseXml(`<?xml version="1.0" encoding="UTF-8"?>
<AUTOSAR xmlns="http://autosar.org/schema/r4.0">
  <AR-PACKAGES>
    <AR-PACKAGE>
      <SHORT-NAME>Pkg</SHORT-NAME>
      <ELEMENTS>
        <THING>
          <SHORT-NAME>T</SHORT-NAME>
          <LIST></LIST>
        </THING>
        <GADGET>
          <SHORT-NAME>G</SHORT-NAME>
          <LIST></LIST>
        </GADGET>
      </ELEMENTS>
    </AR-PACKAGE>
  </AR-PACKAGES>
</AUTOSAR>
`);

/*first element with that name, depth-first, so the tests can say "the THING" or "the GADGET's LIST"*/
function find(doc: XmlDocument, ...names: string[]): XmlElement
{
	let current = doc.root;

	for (const name of names)
	{
		const stack: XmlElement[] = [current];
		let found: XmlElement | undefined;

		while ((found === undefined) && (stack.length > 0))
		{
			const element = stack.shift() as XmlElement;
			const children = element.children.filter((child): child is XmlElement => child.kind === 'element');

			found = children.find((child) => child.name === name);
			stack.push(...children);
		}

		if (found === undefined)
		{
			throw new Error(`test document has no <${name}>`);
		}

		current = found;
	}

	return current;
}


/******************* Tests *******************/

describe('contentModelFor', () =>
{
	it('ranks a class type\'s children in group (inheritance) order, nested group included', () =>
	{
		const model = contentModelFor(index, DOC, find(DOC, 'THING'));

		expect(Object.fromEntries(model.ranks)).toEqual({
			'SHORT-NAME': 0, A: 1, B: 2, C: 3, LIST: 4, D: 5, 'ITEM-REF': 6, E: 7, F: 8, X: 9, Y: 9,
		});
		expect(model.wrapper).toBe(false);
	});


	it('gives every member of a choice the same rank, and marks inline choices as wrappers', () =>
	{
		const model = contentModelFor(index, DOC, find(DOC, 'ELEMENTS'));

		expect(Object.fromEntries(model.ranks)).toEqual({ THING: 0, GADGET: 0 });
		expect(model.wrapper).toBe(true);
	});


	it('resolves a reused tag by where it sits, not by its name', () =>
	{
		expect([...contentModelFor(index, DOC, find(DOC, 'THING', 'LIST')).ranks.keys()]).toEqual(['ITEM']);
		expect([...contentModelFor(index, DOC, find(DOC, 'GADGET', 'LIST')).ranks.keys()]).toEqual(['PART']);
	});


	it('treats text-only elements as having no children', () =>
	{
		expect(contentModelFor(index, DOC, find(DOC, 'THING', 'SHORT-NAME')).ranks.size).toBe(0);
	});


	it('explains an unknown child with the list of allowed ones', () =>
	{
		const model = contentModelFor(index, DOC, find(DOC, 'THING', 'LIST'));

		expect(() => model.rankOf('PART')).toThrow('<PART> isn\'t allowed inside <LIST> by the R22-11 schema; allowed here: ITEM.');
		expect(model.rankOf('ITEM')).toBe(0);
	});


	it('says so when a text-only element is given a child', () =>
	{
		const model = contentModelFor(index, DOC, find(DOC, 'THING', 'SHORT-NAME'));

		expect(() => model.rankOf('X')).toThrow('<X> isn\'t allowed inside <SHORT-NAME> by the R22-11 schema; <SHORT-NAME> holds text only.');
	});


	it('rejects an element that isn\'t part of the document', () =>
	{
		const stranger = find(parseXml('<AUTOSAR><AR-PACKAGES></AR-PACKAGES></AUTOSAR>'), 'AR-PACKAGES');

		expect(() => contentModelFor(index, DOC, stranger)).toThrow('isn\'t part of this document');
	});
});


describe('loadSchemaIndex', () =>
{
	it('loads from a file, and a missing file says how to get it back', () =>
	{
		expect(contentModelFor(loadSchemaIndex(fileURLToPath(XSD_URL)), DOC, find(DOC, 'GADGET')).rankOf('LIST')).toBe(1);
		expect(() => loadSchemaIndex('/no/such/schema.xsd')).toThrow('vgt schema fetch');
	});
});
