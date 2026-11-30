/***************************************************************************************************
 * @file:           rte-apis.test.ts
 * @brief:          Tests for readRteApis: the same APIs as the contract headers, explained refusals
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     12:52 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { readRteApis } from '../../src/generate/contract.js';


/******************* Helpers *******************/

/*every .arxml of an example, and the SWCs its gen/ folder has a contract header for*/
function example(name: string): { inputs: { name: string; text: string }[]; swcs: string[]; folder: URL }
{
	const folder = new URL(`../../../../examples/${name}/`, import.meta.url);
	const inputs = readdirSync(folder).filter((file) => file.endsWith('.arxml')).sort().map((file) => ({ name: file, text: readFileSync(new URL(file, folder), 'utf8') }));
	const swcs = readdirSync(new URL('gen/', folder)).map((file) => /^Rte_(\w+)\.h$/.exec(file)?.[1]).filter((swc): swc is string => (swc !== undefined) && !swc.endsWith('Type'));

	return { inputs, swcs, folder };
}


/******************* Tests *******************/

describe('readRteApis', () =>
{
	/*[SWS_Rte_01274] golden: exactly the names the committed contract header maps for the component*/
	for (const name of ['vehicle-speed', 'interior-light'])
	{
		it(`gives every ${name} SWC the APIs its gen/Rte_<Swc>.h defines`, () =>
		{
			const { inputs, swcs, folder } = example(name);
			expect(swcs.length).toBeGreaterThan(1);

			for (const swc of swcs)
			{
				const header = readFileSync(new URL(`gen/Rte_${swc}.h`, folder), 'utf8');
				const defined = [...header.matchAll(/^#define (Rte_(?:Read|Write)_\w+) /gm)].map((match) => match[1]);
				const result = readRteApis(inputs, swc);

				expect(result.issues).toEqual([]);
				expect(result.apis.map((api) => api.name)).toEqual(defined);
			}
		});
	}

	it('gives each API the prototype and doc block fields of the header', () =>
	{
		const { inputs, folder } = example('interior-light');
		const header = readFileSync(new URL('gen/Rte_InteriorLight.h', folder), 'utf8');
		const { apis } = readRteApis(inputs, 'InteriorLight');
		const read = apis.find((api) => api.name === 'Rte_Read_DoorsIn_FrontLeft');
		const write = apis.find((api) => api.name.startsWith('Rte_Write_'));

		expect(read?.prototype).toBe('Std_ReturnType Rte_Read_DoorsIn_FrontLeft(DoorState_T *Copy_pData)');
		expect(read?.doc[0]).toContain('read the last received FrontLeft from port DoorsIn');
		expect(read?.doc.join('\n')).toContain('[SWS_Rte_01019]');
		expect(write?.doc.join('\n')).toContain('[SWS_Rte_01017]');

		/*every field is a line of the header's doc block, so hover and header can't drift apart*/
		for (const line of [...(read?.doc ?? []), ...(write?.doc ?? [])])
		{
			expect(header).toContain(` * \t${line}\n`);
		}
	});

	it('explains an unknown SWC and lists the known ones', () =>
	{
		const { inputs } = example('interior-light');

		expect(() => readRteApis(inputs, 'Wiper')).toThrow(/no SWC type called "Wiper".*InteriorLight.*\[SWS_Rte_01003\]/);
	});

	it('picks the atomic SWC when a composition has the same name', () =>
	{
		const { inputs } = example('interior-light');

		expect(readRteApis(inputs, 'InteriorLight').apis.length).toBeGreaterThan(0);
	});

	it('explains that a composition has no RTE API', () =>
	{
		const { inputs: speed } = example('vehicle-speed');

		expect(() => readRteApis(speed, 'VehicleSpeed')).toThrow(/no code of its own.*\[TPS_SWCT_01097, SWS_Rte_01000\]/);
	});

	it('gives the model errors instead of APIs', () =>
	{
		const { inputs } = example('interior-light');
		const broken = inputs.map((file) => ((file.name === 'InteriorLight.arxml') ? { ...file, text: file.text.replace('/Interfaces/', '/Missing/') } : file));
		const result = readRteApis(broken, 'InteriorLight');

		expect(result.apis).toEqual([]);
		expect(result.issues.length).toBeGreaterThan(0);
	});
});
