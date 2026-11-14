/***************************************************************************************************
 * @file:           edit.test.ts
 * @brief:          Tests for inserting and removing elements in schema order, the rest stays byte-identical
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     08:25 PM, Saturday, November 14, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { buildSchemaIndex } from '../../src/schema/order.js';
import { insertElement, removeElement } from '../../src/xml/edit.js';
import { parseXml } from '../../src/xml/parse.js';
import { childElements, serializeXml } from '../../src/xml/serialize.js';
import { at } from '../model/helpers.js';


/******************* Helpers *******************/

const schema = buildSchemaIndex(readFileSync(new URL('../fixtures/schema/mini-ordered.xsd', import.meta.url), 'utf8'));

/*THING has SHORT-NAME(0) B(2) LIST(4, empty) E(7) X(9); GADGET has no SHORT-NAME and a self-closing LIST*/
const SOURCE = `<?xml version="1.0" encoding="UTF-8"?>
<AUTOSAR xmlns="http://autosar.org/schema/r4.0">
  <AR-PACKAGES>
    <AR-PACKAGE>
      <SHORT-NAME>Pkg</SHORT-NAME>
      <ELEMENTS>
        <THING>
          <SHORT-NAME>T</SHORT-NAME>
          <B>b</B>
          <LIST></LIST>
          <E>e</E>
          <X>x</X>
        </THING>
        <GADGET>
          <LIST/>
        </GADGET>
      </ELEMENTS>
    </AR-PACKAGE>
  </AR-PACKAGES>
</AUTOSAR>
`;

const ELEMENTS = ['AR-PACKAGES', 'AR-PACKAGE', 'ELEMENTS'];

/*the original with text put in right after anchor, by slicing: proves nothing else moved*/
function insertedAfter(source: string, anchor: string, text: string): string
{
	const index = source.indexOf(anchor) + anchor.length;

	expect(source.indexOf(anchor)).toBeGreaterThanOrEqual(0);
	return source.slice(0, index) + text + source.slice(index);
}

/*the original with exactly text cut out*/
function without(source: string, text: string): string
{
	const index = source.indexOf(text);

	expect(index).toBeGreaterThanOrEqual(0);
	return source.slice(0, index) + source.slice(index + text.length);
}


/******************* Insert *******************/

describe('insertElement', () =>
{
	it('puts a new leaf between the siblings the schema wants around it [TPS_ASR_00019]', () =>
	{
		const doc = parseXml(SOURCE);
		insertElement(doc, at(doc, ...ELEMENTS, 'THING'), { name: 'C', text: 'c' }, schema);

		expect(serializeXml(doc)).toBe(insertedAfter(SOURCE, '<B>b</B>', '\n          <C>c</C>'));
	});


	it('goes after a wrapper with a lower rank, and last after same-rank siblings', () =>
	{
		const doc = parseXml(SOURCE);
		insertElement(doc, at(doc, ...ELEMENTS, 'THING'), { name: 'D', text: 'd' }, schema);
		insertElement(doc, at(doc, ...ELEMENTS, 'THING'), { name: 'Y', text: 'y' }, schema);

		const expected = insertedAfter(insertedAfter(SOURCE, '<LIST></LIST>', '\n          <D>d</D>'), '<X>x</X>', '\n          <Y>y</Y>');
		expect(serializeXml(doc)).toBe(expected);
	});


	it('goes first when every sibling has a higher rank', () =>
	{
		const doc = parseXml(SOURCE);
		insertElement(doc, at(doc, ...ELEMENTS, 'GADGET'), { name: 'SHORT-NAME', text: 'G' }, schema);

		expect(serializeXml(doc)).toBe(insertedAfter(SOURCE, '<GADGET>', '\n          <SHORT-NAME>G</SHORT-NAME>'));
	});


	it('appends among siblings that share a rank (a choice)', () =>
	{
		const doc = parseXml(SOURCE);
		insertElement(doc, at(doc, ...ELEMENTS), { name: 'THING', children: [{ name: 'SHORT-NAME', text: 'T2' }] }, schema);

		expect(serializeXml(doc)).toBe(insertedAfter(SOURCE, '        </GADGET>',
			'\n        <THING>\n          <SHORT-NAME>T2</SHORT-NAME>\n        </THING>'));
	});


	it('goes in front of a given same-rank sibling, for orders the schema doesn\'t know [TPS_ECUC_06066]', () =>
	{
		const doc = parseXml(SOURCE);
		const gadget = childElements(at(doc, ...ELEMENTS)).find((element) => element.name === 'GADGET');
		insertElement(doc, at(doc, ...ELEMENTS), { name: 'THING', children: [{ name: 'SHORT-NAME', text: 'T2' }] }, schema, gadget);

		expect(serializeXml(doc)).toBe(insertedAfter(SOURCE, '        </THING>',
			'\n        <THING>\n          <SHORT-NAME>T2</SHORT-NAME>\n        </THING>'));
	});


	it('fills an empty parent, nested children sorted by the schema and indented by 2', () =>
	{
		const doc = parseXml(SOURCE);
		const spec = { name: 'ITEM', children: [{ name: 'VALUE', text: 'v' }, { name: 'SHORT-NAME', text: 'I' }] };
		insertElement(doc, at(doc, ...ELEMENTS, 'THING', 'LIST'), spec, schema);

		expect(serializeXml(doc)).toBe(SOURCE.replace('<LIST></LIST>',
			'<LIST>\n            <ITEM>\n              <SHORT-NAME>I</SHORT-NAME>\n              <VALUE>v</VALUE>\n            </ITEM>\n          </LIST>'));
	});


	it('opens a self-closing parent into a start/end pair [TPS_ASR_00015]', () =>
	{
		const doc = parseXml(SOURCE);
		insertElement(doc, at(doc, ...ELEMENTS, 'GADGET', 'LIST'), { name: 'PART', children: [{ name: 'SHORT-NAME', text: 'P' }] }, schema);

		expect(serializeXml(doc)).toBe(SOURCE.replace('<LIST/>',
			'<LIST>\n            <PART>\n              <SHORT-NAME>P</SHORT-NAME>\n            </PART>\n          </LIST>'));
	});


	it('writes an empty element as <X></X>, and it can be filled later through the returned element', () =>
	{
		const doc = parseXml(SOURCE);
		const item = insertElement(doc, at(doc, ...ELEMENTS, 'THING', 'LIST'), { name: 'ITEM' }, schema);
		const once = serializeXml(doc);

		expect(once).toBe(SOURCE.replace('<LIST></LIST>', '<LIST>\n            <ITEM></ITEM>\n          </LIST>'));

		insertElement(doc, item, { name: 'VALUE' }, schema);
		expect(serializeXml(doc)).toBe(once.replace('<ITEM></ITEM>', '<ITEM>\n              <VALUE></VALUE>\n            </ITEM>'));
	});


	it('keeps CRLF files CRLF', () =>
	{
		const crlf = SOURCE.replace(/\n/g, '\r\n');
		const doc = parseXml(crlf);
		insertElement(doc, at(doc, ...ELEMENTS, 'THING'), { name: 'C', text: 'c' }, schema);
		insertElement(doc, at(doc, ...ELEMENTS, 'GADGET', 'LIST'), { name: 'PART' }, schema);

		const expected = insertedAfter(crlf, '<B>b</B>', '\r\n          <C>c</C>')
			.replace('<LIST/>', '<LIST>\r\n            <PART></PART>\r\n          </LIST>');
		expect(serializeXml(doc)).toBe(expected);
	});


	it('escapes text and attributes, sorts attributes and puts each on its own line when there are several', () =>
	{
		const doc = parseXml(SOURCE);
		const thing = at(doc, ...ELEMENTS, 'THING');
		insertElement(doc, thing, { name: 'C', text: 'a<b & c>' }, schema);
		insertElement(doc, thing, { name: 'ITEM-REF', attributes: { DEST: 'ITEM', BASE: 'say "hi"' }, text: '/Pkg/T' }, schema);

		const expected = insertedAfter(
			insertedAfter(SOURCE, '<B>b</B>', '\n          <C>a&lt;b &amp; c&gt;</C>'),
			'<LIST></LIST>',
			'\n          <ITEM-REF\n            BASE="say &quot;hi&quot;"\n            DEST="ITEM">/Pkg/T</ITEM-REF>',
		);
		expect(serializeXml(doc)).toBe(expected);
		expect(childElements(parseXml(expected).root)).toHaveLength(1);
	});


	it('writes a single attribute on the tag line', () =>
	{
		const doc = parseXml(SOURCE);
		insertElement(doc, at(doc, ...ELEMENTS, 'THING'), { name: 'ITEM-REF', attributes: { DEST: 'ITEM' }, text: '/Pkg/T' }, schema);

		expect(serializeXml(doc)).toBe(insertedAfter(SOURCE, '<LIST></LIST>', '\n          <ITEM-REF DEST="ITEM">/Pkg/T</ITEM-REF>'));
	});


	it('rejects a child the schema doesn\'t allow, nested ones too, and leaves the document alone', () =>
	{
		const doc = parseXml(SOURCE);
		const thing = at(doc, ...ELEMENTS, 'THING');

		expect(() => insertElement(doc, thing, { name: 'PART' }, schema)).toThrow('<PART> isn\'t allowed inside <THING>');
		expect(() => insertElement(doc, at(doc, ...ELEMENTS), { name: 'THING', children: [{ name: 'PART' }] }, schema))
			.toThrow('<PART> isn\'t allowed inside <THING>');
		expect(() => insertElement(doc, thing, { name: 'C', text: 'c', children: [{ name: 'X' }] }, schema))
			.toThrow('<X> isn\'t allowed inside <C>');
		expect(serializeXml(doc)).toBe(SOURCE);
	});
});


/******************* Remove *******************/

describe('removeElement', () =>
{
	it('removes the element and the whitespace in front of it, nothing else', () =>
	{
		const doc = parseXml(SOURCE);
		removeElement(doc, at(doc, ...ELEMENTS, 'THING', 'E'), schema);

		expect(serializeXml(doc)).toBe(without(SOURCE, '\n          <E>e</E>'));
	});


	it('removes a wrapper that would be left empty [TPS_ASR_00016]', () =>
	{
		const doc = parseXml(SOURCE);
		const item = insertElement(doc, at(doc, ...ELEMENTS, 'THING', 'LIST'), { name: 'ITEM' }, schema);
		removeElement(doc, item, schema);

		expect(serializeXml(doc)).toBe(without(SOURCE, '\n          <LIST></LIST>'));
	});


	it('gives back the original bytes after insert then remove', () =>
	{
		const doc = parseXml(SOURCE);
		const thing = at(doc, ...ELEMENTS, 'THING');
		removeElement(doc, insertElement(doc, thing, { name: 'C', text: 'c' }, schema), schema);
		removeElement(doc, insertElement(doc, thing, { name: 'SHORT-NAME', text: 'first' }, schema), schema);

		expect(serializeXml(doc)).toBe(SOURCE);
	});


	it('refuses to remove the root', () =>
	{
		const doc = parseXml(SOURCE);

		expect(() => removeElement(doc, doc.root, schema)).toThrow('root');
	});
});
