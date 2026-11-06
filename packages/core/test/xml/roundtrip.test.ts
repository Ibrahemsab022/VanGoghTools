/***************************************************************************************************
 * @file:           roundtrip.test.ts
 * @brief:          Byte-identical round trip and edit isolation, the whole point of the lossless tree
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     04:52 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { parseXml } from '../../src/xml/parse.js';
import { childElements, findChild, serializeXml, setText, textOf } from '../../src/xml/serialize.js';
import type { XmlElement } from '../../src/xml/types.js';


/******************* Helpers *******************/

const FIXTURES = ['swc-sender-receiver.arxml', 'ecuc-can.arxml', 'formatting-zoo.arxml'];


function readFixture(name: string): string
{
	return readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
}


/*walks the whole tree and returns the first element whose SHORT-NAME is shortName*/
function findByShortName(root: XmlElement, shortName: string): XmlElement
{
	const pending = [root];

	for (let el = pending.pop(); el !== undefined; el = pending.pop())
	{
		const name = findChild(el, 'SHORT-NAME');

		if ((name !== undefined) && (textOf(name) === shortName))
		{
			return el;
		}

		pending.push(...childElements(el));
	}

	throw new Error(`no element with SHORT-NAME ${shortName}`);
}


/*first descendant with that tag name, depth-first*/
function findDeep(root: XmlElement, tag: string, nth = 0): XmlElement
{
	const found: XmlElement[] = [];
	const pending = [root];

	for (let el = pending.pop(); el !== undefined; el = pending.pop())
	{
		if (el.name === tag)
		{
			found.push(el);
		}

		pending.push(...childElements(el).reverse());
	}

	const hit = found[nth];

	if (hit === undefined)
	{
		throw new Error(`no <${tag}> number ${nth}`);
	}

	return hit;
}


/*replaces exactly one span of the original, this is what an edit is allowed to change*/
function spliceOnce(src: string, before: string, after: string): string
{
	const at = src.indexOf(before);

	expect(at).toBeGreaterThanOrEqual(0);
	expect(src.indexOf(before, at + 1)).toBe(-1);

	return src.slice(0, at) + after + src.slice(at + before.length);
}


/******************* Round trip *******************/

describe('serializeXml(parseXml(s)) === s', () =>
{
	it.each(FIXTURES)('%s comes back byte-identical', (name) =>
	{
		const src = readFixture(name);

		expect(serializeXml(parseXml(src))).toBe(src);
	});


	it.each(FIXTURES)('%s with CRLF line endings comes back byte-identical', (name) =>
	{
		const src = readFixture(name).replace(/\n/g, '\r\n');

		expect(serializeXml(parseXml(src))).toBe(src);
	});


	it('keeps a BOM, mixed line endings and a missing final newline', () =>
	{
		const src = `﻿${readFixture('swc-sender-receiver.arxml').replace('<AR-PACKAGES>\n', '<AR-PACKAGES>\r\n').replace('</AR-PACKAGE>\n', '</AR-PACKAGE>\r').trimEnd()}`;

		expect(serializeXml(parseXml(src))).toBe(src);
	});
});


/******************* Edits *******************/

describe('setText', () =>
{
	it('changes only the edited span', () =>
	{
		const src = readFixture('swc-sender-receiver.arxml');
		const doc = parseXml(src);
		const shortName = findChild(findByShortName(doc.root, 'SpeedSensor'), 'SHORT-NAME');

		if (shortName === undefined)
		{
			throw new Error('fixture lost its SHORT-NAME');
		}

		setText(shortName, 'WheelSpeedSensor');

		expect(serializeXml(doc)).toBe(spliceOnce(src, '<SHORT-NAME>SpeedSensor</SHORT-NAME>', '<SHORT-NAME>WheelSpeedSensor</SHORT-NAME>'));
	});


	it('escapes markup characters and survives a re-parse', () =>
	{
		const doc = parseXml('<A><B>x</B></A>');
		const b = findDeep(doc.root, 'B');

		setText(b, 'a < b & c > d');

		expect(serializeXml(doc)).toBe('<A><B>a &lt; b &amp; c &gt; d</B></A>');
		expect(textOf(findDeep(parseXml(serializeXml(doc)).root, 'B'))).toBe('a < b & c > d');
	});


	it('keeps a carriage return in a value as &#13; so it survives the re-parse', () =>
	{
		const doc = parseXml('<A><B/></A>');

		setText(findDeep(doc.root, 'B'), 'one\r\ntwo');

		expect(textOf(findDeep(parseXml(serializeXml(doc)).root, 'B'))).toBe('one\r\ntwo');
	});


	it('turns <VALUE/> and <VALUE /> into start/end pairs when given text (TPS_ASR_00015)', () =>
	{
		const src = readFixture('formatting-zoo.arxml');
		const doc = parseXml(src);

		setText(findDeep(doc.root, 'VALUE', 0), '5');
		setText(findDeep(doc.root, 'VALUE', 1), '6');

		const expected = spliceOnce(spliceOnce(src, '<VALUE/>', '<VALUE>5</VALUE>'), '<VALUE />', '<VALUE>6</VALUE>');
		expect(serializeXml(doc)).toBe(expected);
	});


	it('can empty an element', () =>
	{
		const doc = parseXml('<A><B>x</B></A>');

		setText(findDeep(doc.root, 'B'), '');

		expect(serializeXml(doc)).toBe('<A><B></B></A>');
	});


	it('refuses elements that have child elements, it would throw them away', () =>
	{
		const doc = parseXml('<A><B>x</B></A>');

		expect(() => setText(doc.root, 'boom')).toThrow('<A> has child elements');
	});
});


/******************* Navigation *******************/

describe('navigation helpers', () =>
{
	it('childElements skips text and comments, findChild and textOf read values', () =>
	{
		const doc = parseXml('<A>\n  <!-- c --><B>one</B>\n  <C><![CDATA[two]]> &amp; three</C>\n</A>');

		expect(childElements(doc.root).map((el) => el.name)).toEqual(['B', 'C']);
		expect(findChild(doc.root, 'Z')).toBeUndefined();

		const c = findChild(doc.root, 'C');
		expect(c === undefined ? undefined : textOf(c)).toBe('two & three');
	});
});
