/***************************************************************************************************
 * @file:           subtypes.test.ts
 * @brief:          Tests for reading the "which classes count as X" lists out of an XSD
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:33 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { loadSubtypes, readSubtypes } from '../../src/schema/subtypes.js';


/******************* Helpers *******************/

/*hand-written, shaped like the real schema's --SUBTYPES-ENUM types (not copied from it)*/
const XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema">
   <xsd:simpleType name="SHAPE--SUBTYPES-ENUM">
      <xsd:restriction base="xsd:string">
         <xsd:enumeration value="CIRCLE"/>
         <xsd:enumeration value="POLYGON">
            <xsd:annotation><xsd:documentation>has a note, like some real ones</xsd:documentation></xsd:annotation>
         </xsd:enumeration>
         <xsd:enumeration value="SHAPE"/>
         <xsd:enumeration value="SQUARE"/>
      </xsd:restriction>
   </xsd:simpleType>
   <xsd:simpleType name="SQUARE--SUBTYPES-ENUM">
      <xsd:restriction base="xsd:string">
         <xsd:enumeration value="SQUARE"/>
      </xsd:restriction>
   </xsd:simpleType>
   <xsd:simpleType name="COLOR--SIMPLE">
      <xsd:restriction base="xsd:string"/>
   </xsd:simpleType>
</xsd:schema>`;


/******************* Tests *******************/

describe('readSubtypes', () =>
{
	it('reads every class list, including the class itself', () =>
	{
		const table = readSubtypes(XSD);

		expect([...table.keys()]).toEqual(['SHAPE', 'SQUARE']);
		expect([...(table.get('SHAPE') ?? [])]).toEqual(['CIRCLE', 'POLYGON', 'SHAPE', 'SQUARE']);
		expect([...(table.get('SQUARE') ?? [])]).toEqual(['SQUARE']);
	});


	it('ignores simple types that aren\'t subtype lists', () =>
	{
		expect(readSubtypes(XSD).has('COLOR')).toBe(false);
	});
});


describe('loadSubtypes', () =>
{
	it('explains a schema file that can\'t be read', () =>
	{
		expect(() => loadSubtypes('/nope/AUTOSAR_00051.xsd')).toThrow(/can't read the schema[\s\S]*vgt schema fetch/);
	});
});
