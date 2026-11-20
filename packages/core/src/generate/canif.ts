/***************************************************************************************************
 * @file:           canif.ts
 * @brief:          Generates CanIf_Cfg.c, the const tables the runtime's CanIf reads (Tx and Rx L-PDUs with their Can and PduR ids)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { issueAt } from '../model/load.js';
import type { EcucContainerValue, EcucModuleValues, ModelFile, ModelIssue } from '../model/types.js';
import { lastName } from '../model/views.js';
import { fileHeader } from './templates.js';
import { checkConsecutive, definitionName, hex, numberOf, referenceOf, textOf } from './values.js';


/******************* Types *******************/

/*one row of the Tx or Rx L-PDU table, before formatting*/
interface PduRow
{
	id: number;
	name: string;
	canId: number;
	extended: boolean;
	hoh: number;
	controller: number;
	length: number;
	flag: boolean;
	upper: number;
	upperName: string;
}


/******************* Constants *******************/

/*the table sizes runtime/CanIf/CanIf_Prv.h reserves state for*/
export const CANIF_MAX_CONTROLLERS = 8;
export const CANIF_MAX_TX_PDUS = 64;

/*public switches whose APIs VanGoghTools' CanIf doesn't have: on means a configuration it can't run*/
const UNSUPPORTED_PUBLIC = [
	'CanIfBusMirroringSupport', 'CanIfPublicPnSupport', 'CanIfPublicReadRxPduDataApi', 'CanIfPublicReadRxPduNotifyStatusApi',
	'CanIfPublicReadTxPduNotifyStatusApi', 'CanIfPublicSetDynamicTxIdApi', 'CanIfPublicTxBuffering', 'CanIfPublicWakeupCheckValidSupport',
	'CanIfTriggerTransmitSupport', 'CanIfTxOfflineActiveSupport', 'CanIfWakeupSupport',
];


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to write CanIf_Cfg.c, the pre-compile configuration source of CanIf
 * 								(SWS_BSWGeneral Table 5.1): the Tx and Rx L-PDU tables and the config set CanIf_Config
 * 	Parameters:                 - module: the CanIf module configuration
 * 								- modules: every module configuration of the package (Can, EcuC and PduR are looked up)
 * 								- file: the file CanIf is in, for the issues
 * 								- version: the tool version, written into the header
 * 	Returns:                    - { text, issues }: the file, or undefined with the reasons it can't be written
 * 	Preconditions:              - checkEcucValues found no errors, so every value is there and of its type
 * 	Side effects:               No side effects
 * 	Post Conditions:            The same configuration gives a byte-identical file (rule 11)
 * 	Synch/Asynch:               Synch.
 */
export function canIfConfigSource(module: EcucModuleValues, modules: readonly EcucModuleValues[], file: ModelFile, version: string): { text: string | undefined; issues: ModelIssue[] }
{
	const issues: ModelIssue[] = [];
	const byPath = new Map<string, EcucContainerValue>();
	const error = (element: EcucContainerValue | EcucModuleValues, message: string): void => { issues.push(issueAt(file, element.element, 'error', message)); };

	/*every container of the package by path, to follow the references into Can, EcuC and PduR*/
	const index = (container: EcucContainerValue): void =>
	{
		byPath.set(container.path, container);
		container.subContainers.forEach(index);
	};

	modules.forEach((item) => { item.containers.forEach(index); });

	const ofDefinition = (name: string): EcucContainerValue[] => [...byPath.values()].filter((container) => container.path.startsWith(`${module.path}/`) && (definitionName(container) === name));
	const controllers = ofDefinition('CanIfCtrlCfg');
	const txPdus = ofDefinition('CanIfTxPduCfg');
	const rxPdus = ofDefinition('CanIfRxPduCfg');
	const pdurDestinations = [...byPath.values()].filter((container) => definitionName(container) === 'PduRDestPdu');
	const pdurSources = [...byPath.values()].filter((container) => definitionName(container) === 'PduRSrcPdu');

	/*[ECUC_CanIf_00647, 00591, 00597] CanIf's ids index its tables*/
	checkConsecutive(controllers, 'CanIfCtrlId', 'ECUC_CanIf_00647', 'CanIf', error);
	checkConsecutive(txPdus, 'CanIfTxPduId', 'ECUC_CanIf_00591', 'CanIf', error);
	checkConsecutive(rxPdus, 'CanIfRxPduId', 'ECUC_CanIf_00597', 'CanIf', error);

	if (controllers.length > CANIF_MAX_CONTROLLERS)
	{
		error(module, `${module.path} has ${controllers.length} CanIfCtrlCfgs, but the runtime's CanIf keeps state for ${CANIF_MAX_CONTROLLERS} (CANIF_MAX_CONTROLLERS in runtime/CanIf/CanIf_Prv.h).`);
	}

	if (txPdus.length > CANIF_MAX_TX_PDUS)
	{
		error(module, `${module.path} has ${txPdus.length} CanIfTxPduCfgs, but the runtime's CanIf keeps state for ${CANIF_MAX_TX_PDUS} (CANIF_MAX_TX_PDUS in runtime/CanIf/CanIf_Prv.h).`);
	}

	/*the APIs behind these switches aren't there*/
	for (const container of ofDefinition('CanIfPublicCfg'))
	{
		for (const name of UNSUPPORTED_PUBLIC.filter((item) => textOf(container, item) === 'true'))
		{
			error(container, `${container.path}: ${name} = true, but VanGoghTools' CanIf doesn't implement what it switches on (see the scope in runtime/CanIf/CanIf.h). Set it to false.`);
		}
	}

	/*one Can driver: CanIf's controller id is the Can controller's id, so the Can callbacks need no translation*/
	for (const controller of controllers)
	{
		const canController = byPath.get(referenceOf(controller, 'CanIfCtrlCanCtrlRef') ?? '');
		const canId = numberOf(canController, 'CanControllerId');

		if (numberOf(controller, 'CanIfCtrlId') !== canId)
		{
			error(controller, `${controller.path}: CanIfCtrlId = ${numberOf(controller, 'CanIfCtrlId') ?? '?'}, but its Can controller has CanControllerId = ${canId ?? '?'}. With one Can driver VanGoghTools' CanIf needs them equal, the Can driver reports its own ids [SWS_CANIF_00699].`);
		}
	}

	/*a hardware object handle (HTH/HRH) of CanIf: its Can CanObjectId and the CanIf controller it's on*/
	const handle = (hohPath: string | undefined, idRef: string, controllerRef: string): { hoh: number; controller: number } =>
	{
		const hoh = byPath.get(hohPath ?? '');

		return { hoh: numberOf(byPath.get(referenceOf(hoh, idRef) ?? ''), 'CanObjectId') ?? -1, controller: numberOf(byPath.get(referenceOf(hoh, controllerRef) ?? ''), 'CanIfCtrlId') ?? -1 };
	};

	/*the PduR id of the routing path end that uses this EcuC Pdu*/
	const pdurId = (pdu: EcucContainerValue, ownRef: string, candidates: readonly EcucContainerValue[], pduRef: string, idName: string, what: string): { upper: number; upperName: string } =>
	{
		const pduPath = referenceOf(pdu, ownRef);
		const end = candidates.find((candidate) => referenceOf(candidate, pduRef) === pduPath);
		const upper = numberOf(end, idName);

		if (upper === undefined)
		{
			error(pdu, `${pdu.path}: no PduR ${what} with ${idName} uses its EcuC Pdu ${pduPath ?? '(none)'}, so CanIf has no id to give PduR [ECUC_PduR_00322, ECUC_PduR_00311]. "vgt config derive" writes one routing path per Pdu.`);
		}

		return { upper: upper ?? 0, upperName: (end === undefined) ? '' : lastName(end.path) };
	};

	/*[ECUC_CanIf_00527, 00529] PduR is the only upper layer VanGoghTools' CanIf calls*/
	const checkUpper = (pdu: EcucContainerValue, name: string): void =>
	{
		if (textOf(pdu, name) !== 'PDUR')
		{
			error(pdu, `${pdu.path}: ${name} = ${textOf(pdu, name) ?? '(not set)'}, but VanGoghTools' CanIf only passes L-PDUs to PduR (no CanTp, CanNm, J1939, XCP or CDD yet). Set it to PDUR.`);
		}
	};

	const txRows: PduRow[] = txPdus.map((pdu) =>
	{
		const idType = textOf(pdu, 'CanIfTxPduCanIdType');
		const hth = handle(referenceOf(byPath.get(referenceOf(pdu, 'CanIfTxPduBufferRef') ?? ''), 'CanIfBufferHthRef'), 'CanIfHthIdSymRef', 'CanIfHthCanCtrlIdRef');

		checkUpper(pdu, 'CanIfTxPduUserTxConfirmationUL');

		/*[ECUC_CanIf_00590] classic CAN only; [ECUC_CanIf_00593] the id is fixed*/
		if ((idType !== 'STANDARD_CAN') && (idType !== 'EXTENDED_CAN'))
		{
			error(pdu, `${pdu.path}: CanIfTxPduCanIdType = ${idType ?? '(not set)'}, but the virtual bus carries classic CAN frames only [ECUC_CanIf_00590]. Use STANDARD_CAN or EXTENDED_CAN.`);
		}

		if (textOf(pdu, 'CanIfTxPduType') === 'DYNAMIC')
		{
			error(pdu, `${pdu.path}: CanIfTxPduType = DYNAMIC, but VanGoghTools' CanIf has no CanIf_SetDynamicTxId [ECUC_CanIf_00593]. Use STATIC.`);
		}

		return {
			id: numberOf(pdu, 'CanIfTxPduId') ?? -1,
			name: pdu.shortName,
			canId: numberOf(pdu, 'CanIfTxPduCanId') ?? 0,
			extended: idType === 'EXTENDED_CAN',
			...hth,
			length: numberOf(byPath.get(referenceOf(pdu, 'CanIfTxPduRef') ?? ''), 'PduLength') ?? 0,
			flag: textOf(pdu, 'CanIfTxPduTruncation') !== 'false',
			...pdurId(pdu, 'CanIfTxPduRef', pdurDestinations, 'PduRDestPduRef', 'PduRDestPduHandleId', 'destination Pdu'),
		};
	});

	const rxRows: PduRow[] = rxPdus.map((pdu) =>
	{
		const idType = textOf(pdu, 'CanIfRxPduCanIdType') ?? '';
		const hrh = handle(referenceOf(pdu, 'CanIfRxPduHrhIdRef'), 'CanIfHrhIdSymRef', 'CanIfHrhCanCtrlIdRef');

		checkUpper(pdu, 'CanIfRxPduUserRxIndicationUL');

		/*[ECUC_CanIf_00596] classic CAN only*/
		if (['STANDARD_FD_CAN', 'EXTENDED_FD_CAN'].includes(idType))
		{
			error(pdu, `${pdu.path}: CanIfRxPduCanIdType = ${idType}, but the virtual bus carries classic CAN frames only [ECUC_CanIf_00596]. Use STANDARD_NO_FD_CAN or EXTENDED_NO_FD_CAN.`);
		}

		/*[ECUC_CanIf_00600, 00595] reading the data or the status back needs APIs that aren't there*/
		for (const name of ['CanIfRxPduReadData', 'CanIfRxPduReadNotifyStatus'].filter((item) => textOf(pdu, item) === 'true'))
		{
			error(pdu, `${pdu.path}: ${name} = true, but VanGoghTools' CanIf has no CanIf_ReadRxPduData/CanIf_ReadRxNotifStatus. Set it to false.`);
		}

		return {
			id: numberOf(pdu, 'CanIfRxPduId') ?? -1,
			name: pdu.shortName,
			canId: numberOf(pdu, 'CanIfRxPduCanId') ?? 0,
			extended: idType.startsWith('EXTENDED'),
			...hrh,
			length: numberOf(pdu, 'CanIfRxPduDataLength') ?? 0,
			flag: textOf(pdu, 'CanIfRxPduDataLengthCheck') === 'true',
			...pdurId(pdu, 'CanIfRxPduRef', pdurSources, 'PduRSrcPduRef', 'PduRSourcePduHandleId', 'source Pdu'),
		};
	});

	if (issues.length > 0)
	{
		return { text: undefined, issues };
	}

	return { text: sourceText(module.path, controllers.length, txRows.sort((a, b) => a.id - b.id), rxRows.sort((a, b) => a.id - b.id), version), issues: [] };
}


/******************* Helpers *******************/

/*one table: its rows, or "none" and no array (C has no empty arrays)*/
function table(type: string, name: string, intro: string, rows: readonly PduRow[], last: string, cells: (row: PduRow) => string): string
{
	const lines = rows.map((row) => `\t/*${row.id}: ${row.name}, PduR ${last} ${row.upperName}*/\n\t{ ${cells(row)} }`);

	return (rows.length === 0) ? '/*none in this configuration*/' : `${intro}\nstatic const ${type} ${name}[${rows.length}] =\n{\n${lines.join(',\n')}\n};`;
}


/*the whole CanIf_Cfg.c*/
function sourceText(modulePath: string, controllerCount: number, txRows: readonly PduRow[], rxRows: readonly PduRow[], version: string): string
{
	const row = (item: PduRow): string => `${hex(item.canId)}, ${item.extended ? 'TRUE' : 'FALSE'}, ${item.hoh}u, ${item.controller}u, ${item.length}u, ${item.flag ? 'TRUE' : 'FALSE'}, ${item.upper}u`;
	const tx = table('CanIf_TxPdu_t', 'CanIf_astTxPdus', '/*[ECUC_CanIf_00248] index = CanIfTxPduId: CAN id, extended, HTH (CanObjectId), controller, length, truncation [ECUC_CanIf_00845], PduRDestPduHandleId [ECUC_PduR_00322]*/', txRows, 'destination', row);
	const rx = table('CanIf_RxPdu_t', 'CanIf_astRxPdus', '/*[ECUC_CanIf_00249] index = CanIfRxPduId: CAN id, extended, HRH (CanObjectId), controller, length, length check [ECUC_CanIf_00846], PduRSourcePduHandleId [ECUC_PduR_00311]*/', rxRows, 'source', row);

	return `${fileHeader('CanIf_Cfg.c', version)}/*the pre-compile configuration source of ${modulePath} (SWS_BSWGeneral Table 5.1)*/

/******************* Includes *******************/

/*CanIf_ConfigType, CanIf_TxPdu_t and CanIf_RxPdu_t*/
#include "CanIf.h"


/******************* Tx L-PDUs *******************/

${tx}


/******************* Rx L-PDUs *******************/

${rx}


/******************* Config set *******************/

/*[SWS_CANIF_00144] what CanIf works with; CanIf_Init may also get NULL_PTR, everything here is pre-compile*/
const CanIf_ConfigType CanIf_Config =
{
	${controllerCount}u, /* CanIfCtrlCfgs [ECUC_CanIf_00546] */
	${txRows.length}u, /* Tx L-PDUs */
	${(txRows.length === 0) ? 'NULL_PTR' : 'CanIf_astTxPdus'},
	${rxRows.length}u, /* Rx L-PDUs */
	${(rxRows.length === 0) ? 'NULL_PTR' : 'CanIf_astRxPdus'}
};
`;
}
