/***************************************************************************************************
 * @file:           parse.test.ts
 * @brief:          Tests for the lossless XML parser: every construct, and every way it says no
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:21 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { lineColumnOf, parseXml, XmlParseError } from '../../src/xml/parse.js';
import type { XmlElement } from '../../src/xml/types.js';


/******************* Helpers *******************/

const DECL = '<?xml version="1.0" encoding="UTF-8"?>\n';


/*grabs the first child element, fails the test loudly if there isn't one*/
function firstChildElement(el: XmlElement): XmlElement
{
	const child = el.children.find((node) => node.kind === 'element');

	if (child === undefined)
	{
		throw new Error(`<${el.name}> has no child element`);
	}

	return child;
}


/*runs the parser and hands back the error so we can check line, column and message*/
function parseError(src: string): XmlParseError
{
	try
	{
		parseXml(src);
	}

	catch (error)
	{
		if (error instanceof XmlParseError)
		{
			return error;
		}

		throw error;
	}

	throw new Error('expected parseXml to throw');
}


/******************* Valid input *******************/

describe('parseXml - valid input', () =>
{
	it('parses the declaration, the root and its text', () =>
	{
		const doc = parseXml(`${DECL}<AUTOSAR>hi</AUTOSAR>`);

		expect(doc.bom).toBe(false);
		expect(doc.prolog[0]).toMatchObject({ kind: 'pi', target: 'xml' });
		expect(doc.root.name).toBe('AUTOSAR');
		expect(doc.root.children).toEqual([{ kind: 'text', raw: 'hi', value: 'hi' }]);
	});


	it('keeps the raw start and end tags exactly as written', () =>
	{
		const doc = parseXml('<A  x = "1"\n\ty=\'2\' ></A >');

		expect(doc.root.rawOpen).toBe('<A  x = "1"\n\ty=\'2\' >');
		expect(doc.root.rawClose).toBe('</A >');
		expect(doc.root.attributes).toEqual([{ name: 'x', value: '1' }, { name: 'y', value: '2' }]);
	});


	it('marks self-closing elements with rawClose = null', () =>
	{
		const value = firstChildElement(parseXml('<A><VALUE /></A>').root);

		expect(value.name).toBe('VALUE');
		expect(value.rawOpen).toBe('<VALUE />');
		expect(value.rawClose).toBeNull();
	});


	it('decodes predefined and numeric entities but keeps them in raw', () =>
	{
		const doc = parseXml('<A>a &amp; b &lt; c &gt; d &apos;&quot; &#169; &#x20AC;</A>');

		expect(doc.root.children[0]).toEqual({
			kind: 'text',
			raw: 'a &amp; b &lt; c &gt; d &apos;&quot; &#169; &#x20AC;',
			value: 'a & b < c > d \'" © €',
		});
	});


	it('decodes entities in attribute values and normalizes their whitespace (XML 1.0 3.3.3)', () =>
	{
		const doc = parseXml('<A t="x &amp; y\n\tz"/>');

		expect(doc.root.attributes).toEqual([{ name: 't', value: 'x & y  z' }]);
	});


	it('normalizes CRLF to LF in values but not in raw (XML 1.0 2.11)', () =>
	{
		const doc = parseXml('<A>one\r\ntwo\rthree</A>');

		expect(doc.root.children[0]).toEqual({ kind: 'text', raw: 'one\r\ntwo\rthree', value: 'one\ntwo\nthree' });
	});


	it('keeps comments, CDATA and processing instructions (TPS_ASR_00009, TPS_ASR_00010)', () =>
	{
		const doc = parseXml('<A><!-- note --><![CDATA[<raw> & stuff]]><?tool hint?></A>');

		expect(doc.root.children).toEqual([
			{ kind: 'comment', raw: '<!-- note -->' },
			{ kind: 'cdata', raw: '<![CDATA[<raw> & stuff]]>', value: '<raw> & stuff' },
			{ kind: 'pi', target: 'tool', raw: '<?tool hint?>' },
		]);
	});


	it('keeps a UTF-8 BOM so the bytes still match (TPS_ASR_00006 only says "should not")', () =>
	{
		const doc = parseXml(`﻿${DECL}<A/>`);

		expect(doc.bom).toBe(true);
		expect(doc.prolog[0]).toMatchObject({ kind: 'pi', target: 'xml' });
	});


	it('collects comments and whitespace before and after the root', () =>
	{
		const doc = parseXml(`${DECL}<!-- top -->\n<A/>\n<!-- bottom -->\n`);

		expect(doc.prolog.map((node) => node.kind)).toEqual(['pi', 'text', 'comment', 'text']);
		expect(doc.epilog.map((node) => node.kind)).toEqual(['text', 'comment', 'text']);
	});


	it('accepts a lowercase utf-8 encoding name', () =>
	{
		expect(parseXml('<?xml version="1.0" encoding="utf-8"?><A/>').root.name).toBe('A');
	});


	it('handles ">" inside a quoted attribute value', () =>
	{
		expect(parseXml('<A t="a>b"/>').root.attributes).toEqual([{ name: 't', value: 'a>b' }]);
	});


	it('records where each element starts, so later checks can point at the right line', () =>
	{
		const src = '<A>\n  <B/>\n</A>';
		const doc = parseXml(src);

		expect(doc.root.offset).toBe(0);
		expect(firstChildElement(doc.root).offset).toBe(6);
		expect(lineColumnOf(src, 6)).toEqual({ line: 2, column: 3 });
	});


	it('shares identical indentation nodes and empty attribute lists, frozen so they can\'t be changed by mistake', () =>
	{
		const doc = parseXml('<A>\n  <B/>\n  <C/>\n</A>');
		const [first, , second] = doc.root.children;
		const b = firstChildElement(doc.root);

		/*same object for the same whitespace, saves a lot of memory on big ARXML files*/
		expect(first).toBe(second);
		expect(Object.isFrozen(first)).toBe(true);
		expect(() => { (first as { raw: string }).raw = 'x'; }).toThrow(TypeError);
		expect(() => { b.attributes.push({ name: 'x', value: '1' }); }).toThrow(TypeError);

		/*elements that do have attributes get their own list*/
		expect(Object.isFrozen(parseXml('<A x="1"/>').root.attributes)).toBe(false);
	});
});


/******************* Rejections *******************/

describe('parseXml - rejections', () =>
{
	it('rejects mismatched closing tags and says where', () =>
	{
		const error = parseError('<A>\n  <B>\n  </C>\n</A>');

		expect(error.line).toBe(3);
		expect(error.column).toBe(3);
		expect(error.message).toContain('</C> doesn\'t match the open <B>');
	});


	it('rejects an element that is never closed, pointing at where it opened', () =>
	{
		const error = parseError('<A>\n<B>text');

		expect(error.line).toBe(2);
		expect(error.message).toContain('<B> is never closed');
	});


	it('rejects DOCTYPE', () =>
	{
		expect(parseError('<!DOCTYPE A><A/>').message).toContain('DOCTYPE');
	});


	it('rejects a non-UTF-8 encoding (TPS_ASR_00004)', () =>
	{
		expect(parseError('<?xml version="1.0" encoding="ISO-8859-1"?><A/>').message).toContain('TPS_ASR_00004');
	});


	it('rejects an XML version other than 1.0 (TPS_ASR_00007)', () =>
	{
		expect(parseError('<?xml version="1.1" encoding="UTF-8"?><A/>').message).toContain('TPS_ASR_00007');
	});


	it('rejects an XML declaration that is not at the very start', () =>
	{
		expect(parseError(`\n${DECL}<A/>`).message).toContain('very first thing');
	});


	it('rejects unknown entities', () =>
	{
		const error = parseError('<A>&nbsp;</A>');

		expect(error.column).toBe(4);
		expect(error.message).toContain('&nbsp;');
	});


	it('rejects a bare ampersand', () =>
	{
		expect(parseError('<A>salt & pepper</A>').message).toContain('&amp;');
	});


	it('rejects invalid numeric references', () =>
	{
		expect(parseError('<A>&#xZZ;</A>').message).toContain('&#xZZ;');
	});


	it('rejects content after the root element', () =>
	{
		expect(parseError('<A/><B/>').message).toContain('after the root element');
	});


	it('rejects text before the root element', () =>
	{
		expect(parseError('hello<A/>').message).toContain('before the root element');
	});


	it('rejects a document without a root element', () =>
	{
		expect(parseError(DECL).message).toContain('no root element');
	});


	it('rejects duplicate attributes', () =>
	{
		expect(parseError('<A x="1" x="2"/>').message).toContain('appears twice');
	});


	it('rejects unquoted attribute values', () =>
	{
		expect(parseError('<A x=1/>').message).toContain('quotes');
	});


	it('rejects "<" inside an attribute value', () =>
	{
		expect(parseError('<A x="a<b"/>').message).toContain('<');
	});


	it('rejects unterminated comments, CDATA and tags', () =>
	{
		expect(parseError('<A><!-- open</A>').message).toContain('-->');
		expect(parseError('<A><![CDATA[ open</A>').message).toContain(']]>');
		expect(parseError('<A><B x="1"').message).toContain('never finished');
	});


	it('rejects invalid element names', () =>
	{
		expect(parseError('<1A/>').message).toContain('isn\'t a valid XML name');
	});
});
