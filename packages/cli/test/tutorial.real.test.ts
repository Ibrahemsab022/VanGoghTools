/***************************************************************************************************
 * @file:           tutorial.real.test.ts
 * @brief:          Replays the vgt blocks of the tutorials (docs/tutorials/) and compares with the seatbelt example
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           30-11-2026
 * Last Update:     09:13 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { commandsOf, replayExample, xsdPath } from './replay.js';
import type { Step } from './replay.js';


/******************* Setup *******************/

const SEATBELT = new URL('../../../examples/seatbelt/', import.meta.url);

/*the tutorials that build the seatbelt example, in order; 04 tours interior-light and has no blocks to replay*/
const TUTORIALS = ['01-model-a-swc.md', '02-network-and-config.md', '03-build-run-test.md'].map((name) => new URL(`../../../docs/tutorials/${name}`, import.meta.url));


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to read the steps of a tutorial: the vgt lines of its ```sh blocks, and
 * 								of its ```sh mistake blocks with the ```text block after each one, the output it must give.
 * 								Other blocks (bash, c, text alone) need tools the test doesn't run and are left out
 * 	Parameters:                 - url: the tutorial
 * 	Returns:                    - Step[]: in the order they appear
 * 	Synch/Asynch:               Synch.
 */
function stepsOf(url: URL): Step[]
{
	const blocks: { info: string; lines: string[] }[] = [];
	let open: { info: string; lines: string[] } | null = null;

	for (const line of readFileSync(url, 'utf8').replace(/\r\n/g, '\n').split('\n'))
	{
		if (line.startsWith('```'))
		{
			if (open === null)
			{
				open = { info: line.slice(3).trim(), lines: [] };
			}

			else
			{
				blocks.push(open);
				open = null;
			}
		}

		else if (open !== null)
		{
			open.lines.push(line);
		}
	}

	return blocks.flatMap((block, index): Step[] =>
	{
		const commands = block.lines.map((line) => line.trim()).filter((line) => line.startsWith('vgt ')).map((line) => line.split(/\s+/).slice(1));

		if (block.info === 'sh')
		{
			return commands.map((args) => ({ args }));
		}

		if (block.info === 'sh mistake')
		{
			const output = blocks[index + 1];

			if ((output?.info !== 'text') || (commands.length !== 1))
			{
				throw new Error(`${url.pathname}: a "sh mistake" block holds one vgt command and is followed by a "text" block with its output`);
			}

			return [{ args: commands[0] ?? [], fails: output.lines.join('\n').trim() }];
		}

		return [];
	});
}


/******************* Tests *******************/

/*30 s: the replay takes a few seconds here, more on a Windows runner*/
describe.skipIf(xsdPath === undefined)('docs/tutorials 01-03 - real R22-11 schema', () =>
{
	const steps = TUTORIALS.flatMap(stepsOf);

	it('give exactly the commands of examples/seatbelt/commands.txt, in its order', () =>
	{
		const commands = steps.filter((step) => step.fails === undefined).map((step) => step.args.join(' '));

		expect(commands).toEqual(commandsOf(new URL('commands.txt', SEATBELT)).map((args) => args.join(' ')));
	});

	it('build exactly the committed seatbelt example, and each mistake they show is refused with the output they show', async () =>
	{
		expect(steps.filter((step) => step.fails !== undefined).length).toBeGreaterThanOrEqual(4);
		await replayExample(SEATBELT, steps);
	});
}, 30_000);
