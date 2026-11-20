/***************************************************************************************************
 * @file:           pdur.ts
 * @brief:          Generates PduR_Cfg.c, the routing tables the runtime's PduR reads (Com <-> CanIf, interface routing 1:1)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:47 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { issueAt } from '../model/load.js';
import type { EcucContainerValue, EcucModuleValues, ModelFile, ModelIssue } from '../model/types.js';
import { fileHeader } from './templates.js';
import { checkConsecutive, definitionName, numberOf, referenceOf, textOf } from './values.js';


/******************* Types *******************/

/*one end of a routing path: the module that owns the PDU there and that module's id for it*/
interface End
{
	module: 'COM' | 'CANIF';
	id: number;
	name: string;
}

/*one row of the source table, index = PduRSourcePduHandleId*/
interface SourceRow
{
	id: number;
	name: string;
	from: End;
	to: End;
}

/*one row of the destination table, index = PduRDestPduHandleId*/
interface DestinationRow
{
	id: number;
	name: string;
	confirm: boolean;
	upper: number;
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to write PduR_Cfg.c, the pre-compile configuration source of PduR
 * 								(SWS_BSWGeneral Table 5.1; SWS_PduR_00241 names PduR_PBcfg.c for post-build data, this
 * 								configuration is pre-compile): the source and destination tables and the config set PduR_Config
 * 	Parameters:                 - module: the PduR module configuration
 * 								- modules: every module configuration of the package (Com, CanIf and EcuC are looked up)
 * 								- file: the file PduR is in, for the issues
 * 								- version: the tool version, written into the header
 * 	Returns:                    - { text, issues }: the file, or undefined with the reasons it can't be written
 * 	Preconditions:              - checkEcucValues found no errors, so every value is there and of its type
 * 	Side effects:               No side effects
 * 	Post Conditions:            The same configuration gives a byte-identical file (rule 11)
 * 	Synch/Asynch:               Synch.
 */
export function pdurConfigSource(module: EcucModuleValues, modules: readonly EcucModuleValues[], file: ModelFile, version: string): { text: string | undefined; issues: ModelIssue[] }
{
	const issues: ModelIssue[] = [];
	const byPath = new Map<string, EcucContainerValue>();
	const error = (element: EcucContainerValue | EcucModuleValues, message: string): void => { issues.push(issueAt(file, element.element, 'error', message)); };

	/*every container of the package by path, to see which Com I-PDU or CanIf L-PDU sits on each end*/
	const index = (container: EcucContainerValue): void =>
	{
		byPath.set(container.path, container);
		container.subContainers.forEach(index);
	};

	modules.forEach((item) => { item.containers.forEach(index); });

	const all = (name: string, inside = ''): EcucContainerValue[] => [...byPath.values()].filter((container) => (definitionName(container) === name) && container.path.startsWith(inside));
	const sources = all('PduRSrcPdu', `${module.path}/`);
	const destinations = all('PduRDestPdu', `${module.path}/`);
	const paths = all('PduRRoutingPath', `${module.path}/`);
	const comIPdus = all('ComIPdu');

	/*[ECUC_PduR_00311, 00322] both ids index PduR's tables*/
	checkConsecutive(sources, 'PduRSourcePduHandleId', 'ECUC_PduR_00311', 'PduR', error);
	checkConsecutive(destinations, 'PduRDestPduHandleId', 'ECUC_PduR_00322', 'PduR', error);

	/*[ECUC_PduR_00295] only interface routing: no transport protocol module*/
	for (const bsw of all('PduRBswModules', `${module.path}/`).filter((container) => textOf(container, 'PduRTransportProtocol') === 'true'))
	{
		error(bsw, `${bsw.path}: PduRTransportProtocol = true, but VanGoghTools' PduR only routes communication interface I-PDUs between Com and CanIf (no CanTp yet). Set it to false.`);
	}

	/*the module that owns the EcuC Pdu on one end: CanIf's L-PDU, or Com's I-PDU in the right direction*/
	const endOf = (container: EcucContainerValue, pduRef: string, canIf: string, canIfRef: string, canIfId: string, comDirection: string): End | undefined =>
	{
		const pdu = referenceOf(container, pduRef);
		const lpdu = all(canIf).find((item) => referenceOf(item, canIfRef) === pdu);
		const ipdu = comIPdus.find((item) => (referenceOf(item, 'ComPduIdRef') === pdu) && (textOf(item, 'ComIPduDirection') === comDirection));

		if (lpdu !== undefined)
		{
			return { module: 'CANIF', id: numberOf(lpdu, canIfId) ?? -1, name: lpdu.shortName };
		}

		if (ipdu !== undefined)
		{
			return { module: 'COM', id: numberOf(ipdu, 'ComIPduHandleId') ?? -1, name: ipdu.shortName };
		}

		error(container, `${container.path}: no ${(canIf === 'CanIfRxPduCfg') ? 'CanIf Rx L-PDU or Com SEND I-PDU' : 'CanIf Tx L-PDU or Com RECEIVE I-PDU'} uses its EcuC Pdu ${pdu ?? '(none)'}, so PduR doesn't know whom to call. "vgt config derive" writes the I-PDUs and L-PDUs of every Pdu.`);
		return undefined;
	};

	const sourceRows: SourceRow[] = [];
	const destinationRows: DestinationRow[] = [];

	for (const source of sources)
	{
		const routes = paths.filter((path) => referenceOf(path, 'PduRSrcPduRRef') === source.path);
		const from = endOf(source, 'PduRSrcPduRef', 'CanIfRxPduCfg', 'CanIfRxPduRef', 'CanIfRxPduId', 'SEND');

		/*[SWS_PduR_00164, 00625] 1:n routing isn't here, every source has exactly one destination*/
		if (routes.length !== 1)
		{
			error(source, `${source.path} is the source of ${routes.length} PduRRoutingPaths, but VanGoghTools' PduR routes each source I-PDU to exactly one destination (no 1:n fan-out yet).`);
			continue;
		}

		const destination = byPath.get(referenceOf(routes[0], 'PduRDestPduRRef') ?? '');
		const to = (destination === undefined) ? undefined : endOf(destination, 'PduRDestPduRef', 'CanIfTxPduCfg', 'CanIfTxPduRef', 'CanIfTxPduId', 'RECEIVE');

		if ((from === undefined) || (to === undefined) || (destination === undefined))
		{
			continue;
		}

		/*interface routing between Com and CanIf only: no gateway (CanIf to CanIf), no Com to Com*/
		if (from.module === to.module)
		{
			error(source, `${source.path} routes ${from.module === 'COM' ? 'Com' : 'CanIf'} to ${to.module === 'COM' ? 'Com' : 'CanIf'}, but VanGoghTools' PduR only routes between Com and CanIf (no gateway yet) [SWS_PduR_00621, 00625].`);
			continue;
		}

		sourceRows.push({ id: numberOf(source, 'PduRSourcePduHandleId') ?? -1, name: source.shortName, from, to });

		/*[ECUC_PduR_00339, SWS_PduR_00627] a sent I-PDU's confirmation goes back to its Com I-PDU*/
		destinationRows.push({ id: numberOf(destination, 'PduRDestPduHandleId') ?? -1, name: destination.shortName, confirm: (textOf(destination, 'PduRTransmissionConfirmation') === 'true') && (from.module === 'COM'), upper: (from.module === 'COM') ? from.id : 0 });
	}

	/*every destination needs its row, the table is indexed by PduRDestPduHandleId*/
	for (const destination of destinations.filter((item) => !destinationRows.some((row) => row.name === item.shortName)))
	{
		error(destination, `${destination.path} isn't the destination of any PduRRoutingPath, so PduR has nothing to do with it. Remove it or route a source to it.`);
	}

	if (issues.length > 0)
	{
		return { text: undefined, issues };
	}

	const configurationId = numberOf(all('PduRRoutingPaths', `${module.path}/`)[0], 'PduRConfigurationId') ?? 0;

	return { text: sourceText(module.path, configurationId, sourceRows.sort((a, b) => a.id - b.id), destinationRows.sort((a, b) => a.id - b.id), version), issues: [] };
}


/******************* Helpers *******************/

/*the whole PduR_Cfg.c*/
function sourceText(modulePath: string, configurationId: number, sources: readonly SourceRow[], destinations: readonly DestinationRow[], version: string): string
{
	const sourceLines = sources.map((row) => `\t/*${row.id}: ${row.name}, from ${row.from.module === 'COM' ? 'Com' : 'CanIf'} ${row.from.name} to ${row.to.module === 'COM' ? 'Com I-PDU' : 'CanIf Tx L-PDU'} ${row.to.name}*/\n\t{ PDUR_MODULE_${row.from.module}, PDUR_MODULE_${row.to.module}, ${row.to.id}u }`);
	const destinationLines = destinations.map((row) => `\t/*${row.id}: ${row.name}*/\n\t{ ${row.confirm ? 'TRUE' : 'FALSE'}, ${row.upper}u }`);
	const table = (type: string, name: string, intro: string, lines: readonly string[]): string => ((lines.length === 0) ? '/*none in this configuration*/' : `${intro}\nstatic const ${type} ${name}[${lines.length}] =\n{\n${lines.join(',\n')}\n};`);

	return `${fileHeader('PduR_Cfg.c', version)}/*the pre-compile configuration source of ${modulePath} (SWS_BSWGeneral Table 5.1); SWS_PduR_00241 names PduR_PBcfg.c, which is
  for post-build data, and this configuration is VARIANT-PRE-COMPILE*/

/******************* Includes *******************/

/*PduR_PBConfigType, PduR_Source_t, PduR_Destination_t, PDUR_MODULE_COM/CANIF*/
#include "PduR.h"


/******************* Sources *******************/

${table('PduR_Source_t', 'PduR_astSources', '/*[ECUC_PduR_00311] index = PduRSourcePduHandleId: the module the I-PDU comes from, the one it goes to and that module\'s id (CanIfTxPduId or ComIPduHandleId)*/', sourceLines)}


/******************* Destinations *******************/

${table('PduR_Destination_t', 'PduR_astDestinations', '/*[ECUC_PduR_00322] index = PduRDestPduHandleId: whether its confirmation goes up [ECUC_PduR_00339], and the ComIPduHandleId it goes to*/', destinationLines)}


/******************* Config set *******************/

/*[SWS_PduR_00654] what PduR works with; PduR_Init may also get NULL_PTR, everything here is pre-compile*/
const PduR_PBConfigType PduR_Config =
{
	${configurationId}u, /* PduRConfigurationId [ECUC_PduR_00327] */
	${sources.length}u, /* sources */
	${(sources.length === 0) ? 'NULL_PTR' : 'PduR_astSources'},
	${destinations.length}u, /* destinations */
	${(destinations.length === 0) ? 'NULL_PTR' : 'PduR_astDestinations'}
};
`;
}
