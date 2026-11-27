/***************************************************************************************************
 * @file:           check.test.ts
 * @brief:          Tests for checkModel: every model check runs, files that didn't load are left out of cleanFiles
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           27-11-2026
 * Last Update:     04:27 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { describe, expect, it } from 'vitest';

import { checkModel } from '../../src/model/check.js';
import { loadModel } from '../../src/model/load.js';
import { checkReferences } from '../../src/model/references.js';
import { fixture } from './helpers.js';


/******************* checkModel *******************/

describe('checkModel', () =>
{
	it('finds nothing wrong in a clean model, and every file loaded', () =>
	{
		const { issues, cleanFiles, model } = checkModel([fixture('split-a.arxml'), fixture('split-b.arxml')]);

		expect(issues).toEqual([]);
		expect(cleanFiles).toEqual(['split-a.arxml', 'split-b.arxml']);
		expect(model.byPath.has('/Interfaces/Rpm_If')).toBe(true);
	});


	it('reports the reference problems vgt check always reported (TPS_GST_00169)', () =>
	{
		const input = fixture('broken-refs.arxml');
		const { issues } = checkModel([input]);

		expect(issues.length).toBeGreaterThan(0);
		expect(issues).toEqual(expect.arrayContaining(checkReferences(loadModel([input]).model)));
	});


	it('reports a file that isn\'t XML and leaves it out of cleanFiles', () =>
	{
		const { issues, cleanFiles } = checkModel([fixture('split-a.arxml'), { name: 'broken.arxml', text: '<AUTOSAR' }]);

		expect(cleanFiles).toEqual(['split-a.arxml']);
		expect(issues.map((issue) => issue.file)).toContain('broken.arxml');
	});
});
