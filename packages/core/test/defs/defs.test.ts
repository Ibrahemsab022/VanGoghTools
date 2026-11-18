/***************************************************************************************************
 * @file:           defs.test.ts
 * @brief:          Tests for our ECUC definitions: an ID on every definition, sorting, and references that resolve
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           11-11-2026
 * Last Update:     10:14 PM, Wednesday, November 18, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { loadModel } from '../../src/model/load.js';
import { checkReferences } from '../../src/model/references.js';
import { definitionFiles, definitionsOf, MODULES, siblingNames } from './helpers.js';


/******************* Tests *******************/

describe('our ECUC definitions (packages/core/defs/R22-11)', () =>
{
	const files = definitionFiles();
	const all = files.flatMap((file) => definitionsOf(file.name.replace('.arxml', ''), file.text));

	it('puts each module at /VanGoghTools/EcucDefs/<Module> as a vendor specific definition [TPS_ECUC_02130, TPS_ECUC_06043]', () =>
	{
		const { model, issues } = loadModel(files);

		expect(issues).toEqual([]);

		for (const module of MODULES)
		{
			const entry = model.byPath.get(`/VanGoghTools/EcucDefs/${module}`)?.[0];

			expect(entry?.element.name, module).toBe('ECUC-MODULE-DEF');
			expect(entry?.file.name).toBe(`${module}.arxml`);
			expect(entry?.file.text).toContain('<CATEGORY>VENDOR_SPECIFIC_MODULE_DEFINITION</CATEGORY>');
		}
	});


	it('has an ID comment of the module whose SWS defines it on every definition (only the EcuC module has none in public)', () =>
	{
		expect(all.length).toBeGreaterThan(150);
		expect(all.filter((item) => item.id === undefined).map((item) => `${item.module}/${item.name}`)).toEqual([]);
		expect(all.filter((item) => item.id === 'none').map((item) => `${item.module}/${item.name}`)).toEqual(['EcuC/EcuC']);
		expect(all.filter((item) => (item.id !== 'none') && !item.id?.startsWith(`ECUC_${item.specModule}_`)).map((item) => `${item.module}/${item.name} ${item.id ?? ''}`)).toEqual([]);
	});


	it('uses an ID for one name only (the SWS reuses some for the same parameter in another container)', () =>
	{
		const names = new Map<string, Set<string>>();

		for (const item of all)
		{
			names.set(item.id ?? '', (names.get(item.id ?? '') ?? new Set()).add(item.name));
		}

		expect([...names].filter(([, set]) => set.size > 1)).toEqual([]);
	});


	it('sorts the definitions of each container alphabetically [TPS_ECUC_06070]', () =>
	{
		for (const item of all)
		{
			for (const names of siblingNames(item.element))
			{
				expect(names, `${item.module}/${item.name}`).toEqual([...names].sort());
			}
		}
	});


	it('resolves every DESTINATION-REF inside our own definitions', () =>
	{
		expect(checkReferences(loadModel(files).model)).toEqual([]);
	});
});
