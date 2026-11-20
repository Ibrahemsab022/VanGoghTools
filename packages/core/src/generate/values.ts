/***************************************************************************************************
 * @file:           values.ts
 * @brief:          Small readers of ECUC container values, shared by the table generators (Can_Cfg.c, CanIf_Cfg.c)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     03:40 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { parseInteger } from '../model/system.js';
import type { EcucContainerValue } from '../model/types.js';
import { lastName } from '../model/views.js';


/******************* Helpers *******************/

/*reports values of one id parameter that don't run 0, 1, 2, ... without gaps; owner says whose tables they index ("Can", "CanIf")*/
export function checkConsecutive(containers: readonly EcucContainerValue[], name: string, id: string, owner: string, error: (element: EcucContainerValue, message: string) => void): void
{
	const values = containers.map((container) => numberOf(container, name) ?? -1).sort((a, b) => a - b);

	values.forEach((value, index) =>
	{
		const container = containers.find((item) => numberOf(item, name) === value);

		if ((value !== index) && (container !== undefined))
		{
			error(container, `${container.path}: ${name} = ${value}, but the ${name}s of ${owner} start at 0 and continue without gaps (expected ${index}) [${id}]; ${owner} uses them as table indexes.`);
		}
	});
}


/*the short name of a container's definition*/
export function definitionName(container: EcucContainerValue | undefined): string
{
	return lastName(container?.definitionPath ?? '');
}


/*the text of one parameter value of a container*/
export function textOf(container: EcucContainerValue | undefined, name: string): string | undefined
{
	return container?.parameters.find((parameter) => lastName(parameter.definitionPath ?? '') === name)?.value;
}


/*the integer value of one parameter of a container (hex and the like accepted, like checkEcucValues)*/
export function numberOf(container: EcucContainerValue | undefined, name: string): number | undefined
{
	const text = textOf(container, name);

	return (text === undefined) ? undefined : parseInteger(text.startsWith('+') ? text.slice(1) : text);
}


/*the target path of one reference value of a container*/
export function referenceOf(container: EcucContainerValue | undefined, name: string): string | undefined
{
	return container?.references.find((reference) => lastName(reference.definitionPath ?? '') === name)?.valuePath;
}


/*a C hex constant: 0x7FFu*/
export function hex(value: number): string
{
	return `0x${value.toString(16).toUpperCase()}u`;
}
