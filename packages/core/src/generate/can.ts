/***************************************************************************************************
 * @file:           can.ts
 * @brief:          Generates Can_Cfg.c, the const tables the runtime's Can driver reads (controllers, hardware objects, filters)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:40 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { issueAt } from '../model/load.js';
import { parseInteger } from '../model/system.js';
import type { EcucContainerValue, EcucModuleValues, ModelFile, ModelIssue } from '../model/types.js';
import { lastName } from '../model/views.js';
import { fileHeader } from './templates.js';


/******************* Types *******************/

/*one row of the hardware object table, before formatting*/
interface HardwareObjectRow
{
	objectId: number;
	name: string;
	controllerId: number;
	controllerName: string;
	transmit: boolean;
	extended: boolean;
	filterCode: number;
	filterMask: number;
}


/******************* Constants *******************/

/*the table sizes runtime/Can/Can_Prv.h reserves state for*/
export const CAN_MAX_CONTROLLERS = 8;
export const CAN_MAX_HARDWARE_OBJECTS = 64;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to write Can_Cfg.c, the pre-compile configuration source of Can
 * 								(SWS_BSWGeneral Table 5.1): the hardware object table and the config set Can_Config
 * 	Parameters:                 - module: the Can module configuration
 * 								- file: the file it's in, for the issues
 * 								- version: the tool version, written into the header
 * 	Returns:                    - { text, issues }: the file, or undefined with the reasons it can't be written
 * 	Preconditions:              - checkEcucValues found no errors, so every value is there and of its type
 * 	Side effects:               No side effects
 * 	Post Conditions:            The same configuration gives a byte-identical file (rule 11)
 * 	Synch/Asynch:               Synch.
 */
export function canConfigSource(module: EcucModuleValues, file: ModelFile, version: string): { text: string | undefined; issues: ModelIssue[] }
{
	const issues: ModelIssue[] = [];
	const configSets = module.containers.filter((container) => definitionName(container) === 'CanConfigSet');
	const configSet = configSets[0];

	if (configSet === undefined)
	{
		return { text: undefined, issues: [] };
	}

	const controllers = configSet.subContainers.filter((container) => definitionName(container) === 'CanController');
	const objects = configSet.subContainers.filter((container) => definitionName(container) === 'CanHardwareObject');
	const controllerIds = new Map(controllers.map((controller) => [controller.path, numberOf(controller, 'CanControllerId') ?? -1]));
	const error = (element: EcucContainerValue | EcucModuleValues, message: string): void => { issues.push(issueAt(file, element.element, 'error', message)); };

	/*[ECUC_Can_00316, ECUC_Can_00326] both id ranges start at 0 and have no gaps, they index the driver's tables*/
	checkConsecutive(controllers, 'CanControllerId', 'ECUC_Can_00316', error);
	checkConsecutive(objects, 'CanObjectId', 'ECUC_Can_00326', error);

	if (controllers.length > CAN_MAX_CONTROLLERS)
	{
		error(configSet, `${configSet.path} has ${controllers.length} CanControllers, but the runtime's Can driver keeps state for ${CAN_MAX_CONTROLLERS} (CAN_MAX_CONTROLLERS in runtime/Can/Can_Prv.h).`);
	}

	if (objects.length > CAN_MAX_HARDWARE_OBJECTS)
	{
		error(configSet, `${configSet.path} has ${objects.length} CanHardwareObjects, but the runtime's Can driver keeps state for ${CAN_MAX_HARDWARE_OBJECTS} (CAN_MAX_HARDWARE_OBJECTS in runtime/Can/Can_Prv.h).`);
	}

	/*the virtual bus has no interrupts: the main functions poll [SWS_Can_00031, SWS_Can_00108]*/
	for (const controller of controllers)
	{
		for (const name of ['CanRxProcessing', 'CanTxProcessing'])
		{
			const value = textOf(controller, name);

			if ((value !== undefined) && (value !== 'POLLING'))
			{
				error(controller, `${controller.path}: ${name} = ${value}, but the virtual ECU has no CAN interrupts, so its Can driver only polls in Can_MainFunction_Read/Write [SWS_Can_00031, SWS_Can_00108]. Set it to POLLING.`);
			}
		}
	}

	const rows = objects.map((object) => objectRow(object, controllerIds, error)).sort((a, b) => a.objectId - b.objectId);

	if ((issues.length > 0) || (configSets.length > 1))
	{
		if (configSets.length > 1)
		{
			error(module, `${module.path} has ${configSets.length} CanConfigSets, but Can_Cfg.c holds one config set, Can_Config [SWS_Can_00413]. Keep one.`);
		}

		return { text: undefined, issues };
	}

	return { text: sourceText(module.path, configSet.path, controllers.length, rows, version), issues: [] };
}


/******************* Helpers *******************/

/**
 * 	Description:                This Function is used to check one hardware object and turn it into its table row
 * 	Parameters:                 - object: the CanHardwareObject
 * 								- controllerIds: CanControllerId of each controller, by path
 * 								- error: reports a reason the file can't be written
 * 	Returns:                    - HardwareObjectRow: the row (with placeholders where something was wrong)
 * 	Preconditions:              - None
 * 	Side effects:               Reports through error
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function objectRow(object: EcucContainerValue, controllerIds: ReadonlyMap<string, number>, error: (element: EcucContainerValue, message: string) => void): HardwareObjectRow
{
	const transmit = textOf(object, 'CanObjectType') === 'TRANSMIT';
	const idType = textOf(object, 'CanIdType');
	const filters = object.subContainers.filter((container) => definitionName(container) === 'CanHwFilter');
	const controllerPath = object.references.find((reference) => lastName(reference.definitionPath ?? '') === 'CanControllerRef')?.valuePath ?? '';
	const extended = idType === 'EXTENDED';

	/*[ECUC_Can_00323] BASIC objects queue several frames; the virtual driver has one frame per object*/
	if (textOf(object, 'CanHandleType') === 'BASIC')
	{
		error(object, `${object.path}: CanHandleType = BASIC, but VanGoghTools' Can driver only has FULL objects, one frame each [ECUC_Can_00323]. Set it to FULL.`);
	}

	/*[ECUC_Can_00065] one object takes either 11 or 29 bit ids*/
	if (idType === 'MIXED')
	{
		error(object, `${object.path}: CanIdType = MIXED, but VanGoghTools' Can driver handles one id type per object [ECUC_Can_00065]. Use STANDARD or EXTENDED, with one object for each.`);
	}

	/*[ECUC_Can_00468] the filter is only for receive objects, and the driver compares one per object*/
	if (transmit && (filters.length > 0))
	{
		error(object, `${object.path} is a TRANSMIT object, but CanHwFilter is only valid for receive objects (HRHs) [ECUC_Can_00468]. Remove it.`);
	}

	if (!transmit && (filters.length !== 1))
	{
		error(object, `${object.path} is a RECEIVE object with ${filters.length} CanHwFilters, but VanGoghTools' Can driver needs exactly one to know which CAN ids it takes [ECUC_Can_00468]. "vgt config derive" writes one per received frame.`);
	}

	return {
		objectId: numberOf(object, 'CanObjectId') ?? -1,
		name: object.shortName,
		controllerId: controllerIds.get(controllerPath) ?? 0,
		controllerName: lastName(controllerPath),
		transmit,
		extended,
		filterCode: transmit ? 0 : (numberOf(filters[0], 'CanHwFilterCode') ?? 0),
		filterMask: transmit ? 0 : (numberOf(filters[0], 'CanHwFilterMask') ?? 0),
	};
}


/*reports values of one id parameter that don't run 0, 1, 2, ... without gaps*/
function checkConsecutive(containers: readonly EcucContainerValue[], name: string, id: string, error: (element: EcucContainerValue, message: string) => void): void
{
	const values = containers.map((container) => numberOf(container, name) ?? -1).sort((a, b) => a - b);

	values.forEach((value, index) =>
	{
		const container = containers.find((item) => numberOf(item, name) === value);

		if ((value !== index) && (container !== undefined))
		{
			error(container, `${container.path}: ${name} = ${value}, but the ${name}s of a Can driver start at 0 and continue without gaps (expected ${index}) [${id}]; the driver uses them as table indexes.`);
		}
	});
}


/*the short name of a container's definition*/
function definitionName(container: EcucContainerValue | undefined): string
{
	return lastName(container?.definitionPath ?? '');
}


/*the text of one parameter value of a container*/
function textOf(container: EcucContainerValue | undefined, name: string): string | undefined
{
	return container?.parameters.find((parameter) => lastName(parameter.definitionPath ?? '') === name)?.value;
}


/*the integer value of one parameter of a container (hex and the like accepted, like checkEcucValues)*/
function numberOf(container: EcucContainerValue | undefined, name: string): number | undefined
{
	const text = textOf(container, name);

	return (text === undefined) ? undefined : parseInteger(text.startsWith('+') ? text.slice(1) : text);
}


/*a C hex constant: 0x7FFu*/
function hex(value: number): string
{
	return `0x${value.toString(16).toUpperCase()}u`;
}


/*the whole Can_Cfg.c*/
function sourceText(modulePath: string, setPath: string, controllerCount: number, rows: readonly HardwareObjectRow[], version: string): string
{
	const lines = rows.map((row) => `\t/*${row.objectId}: ${row.name}, ${row.transmit ? 'TRANSMIT' : 'RECEIVE'} ${row.extended ? 'EXTENDED' : 'STANDARD'} on ${row.controllerName}*/
	{ ${row.controllerId}u, ${row.transmit ? 'TRUE' : 'FALSE'}, ${row.extended ? 'TRUE' : 'FALSE'}, ${hex(row.filterCode)}, ${hex(row.filterMask)} }`);
	const table = (rows.length === 0) ? '/*none in this configuration*/' : `/*[ECUC_Can_00324, ECUC_Can_00326] the hardware objects of ${setPath}, index = CanObjectId; filter code/mask [ECUC_Can_00469, 00470]*/
static const Can_HardwareObject_t Can_astHardwareObjects[${rows.length}] =
{
${lines.join(',\n')}
};`;

	return `${fileHeader('Can_Cfg.c', version)}/*the pre-compile configuration source of ${modulePath} (SWS_BSWGeneral Table 5.1)*/

/******************* Includes *******************/

/*Can_ConfigType and Can_HardwareObject_t*/
#include "Can.h"


/******************* Hardware objects *******************/

${table}


/******************* Config set *******************/

/*[SWS_Can_00413] what the driver works with; Can_Init may also get NULL_PTR, everything here is pre-compile*/
const Can_ConfigType Can_Config =
{
	${controllerCount}u, /* CanControllers [ECUC_Can_00316] */
	${rows.length}u, /* CanHardwareObjects */
	${(rows.length === 0) ? 'NULL_PTR' : 'Can_astHardwareObjects'}
};
`;
}
