/***************************************************************************************************
 * @file:           com.ts
 * @brief:          Generates Com_Cfg.c (the signal and I-PDU tables of the runtime's Com) and SchM_Com.h (its main functions)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     10:58 AM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { issueAt } from '../model/load.js';
import type { EcucContainerValue, EcucModuleValues, ModelFile, ModelIssue } from '../model/types.js';
import { lastName } from '../model/views.js';
import { fileHeader } from './templates.js';
import { checkConsecutive, definitionName, hex, numberOf, referenceOf, textOf } from './values.js';


/******************* Types *******************/

/*one row of the signal table, index = ComHandleId*/
interface SignalRow
{
	id: number;
	name: string;
	ipdu: number;
	position: number;
	size: number;
	endianness: string;
	type: string;
	transfer: string;
	callback: number | undefined;
	handle: number;
}

/*one row of the I-PDU table, index = ComIPduHandleId*/
interface IPduRow
{
	id: number;
	name: string;
	send: boolean;
	length: number;
	pdur: number;
	unused: number;
	txMode: string;
	deferred: boolean;
	mainFunction: number;
}


/******************* Defines *******************/

/*[SWS_Com_00675] the signal types this Com packs, and their width in bits*/
const WIDTHS: Readonly<Record<string, number>> = {
	BOOLEAN: 1, UINT8: 8, UINT16: 16, UINT32: 32, UINT64: 64, SINT8: 8, SINT16: 16, SINT32: 32, SINT64: 64,
};

/*the signal table's "no ComUser callback"*/
const NO_CALLBACK = 0xFF;


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to write Com_Cfg.c, the pre-compile configuration source of Com
 * 								(SWS_BSWGeneral Table 5.1): one buffer per I-PDU, the signal and I-PDU tables, the ComUser
 * 								callbacks, the config set Com_Config and the main functions [SWS_Com_00398, 00399];
 * 								and SchM_Com.h, where the main functions are declared
 * 	Parameters:                 - module: the Com module configuration
 * 								- modules: every module configuration of the package (EcuC, PduR and Rte are looked up)
 * 								- file: the file Com is in, for the issues
 * 								- version: the tool version, written into the headers
 * 	Returns:                    - { files, issues }: Com_Cfg.c and SchM_Com.h, or none with the reasons they can't be written
 * 	Preconditions:              - checkEcucValues found no errors, so every value is there and of its type
 * 	Side effects:               No side effects
 * 	Post Conditions:            The same configuration gives byte-identical files (rule 11)
 * 	Synch/Asynch:               Synch.
 */
export function comConfigSource(module: EcucModuleValues, modules: readonly EcucModuleValues[], file: ModelFile, version: string): { files: { name: string; text: string }[]; issues: ModelIssue[] }
{
	const issues: ModelIssue[] = [];
	const byPath = new Map<string, EcucContainerValue>();
	const error = (element: EcucContainerValue | EcucModuleValues, message: string): void => { issues.push(issueAt(file, element.element, 'error', message)); };

	/*every container of the package by path: the EcuC Pdus, PduR's sources and the RTE's ComUser live in other modules*/
	const index = (container: EcucContainerValue): void =>
	{
		byPath.set(container.path, container);
		container.subContainers.forEach(index);
	};

	modules.forEach((item) => { item.containers.forEach(index); });

	const all = (name: string, inside = ''): EcucContainerValue[] => [...byPath.values()].filter((container) => (definitionName(container) === name) && container.path.startsWith(inside));
	const ipdus = all('ComIPdu', `${module.path}/`);
	const signals = all('ComSignal', `${module.path}/`);
	const txMains = all('ComMainFunctionTx', `${module.path}/`).sort(byName);
	const rxMains = all('ComMainFunctionRx', `${module.path}/`).sort(byName);
	const callbacks = all('ComUserCallback').sort((a, b) => ((a.path < b.path) ? -1 : 1));
	const users = all('ComUserSignal');

	/*[ECUC_Com_00165, 00175] both ids index Com's tables*/
	checkConsecutive(signals, 'ComHandleId', 'ECUC_Com_00165', 'Com', error);
	checkConsecutive(ipdus, 'ComIPduHandleId', 'ECUC_Com_00175', 'Com', error);

	/*[SWS_Com_91019] (draft) only the reception callback: COM calls it when a signal was stored [SWS_Rte_04616]*/
	for (const callback of callbacks.filter((item) => textOf(item, 'ComUserCallbackType') !== 'COM_RX_ACK'))
	{
		error(callback, `${callback.path}: ComUserCallbackType = ${textOf(callback, 'ComUserCallbackType') ?? '(none)'}, but VanGoghTools' Com only calls COM_RX_ACK callbacks (a signal was received) [SWS_Com_91019]; there's no timeout, invalidation or transmit notification yet.`);
	}

	const ipduRows: IPduRow[] = [];
	const signalRows: SignalRow[] = [];

	for (const ipdu of ipdus)
	{
		const send = textOf(ipdu, 'ComIPduDirection') === 'SEND';
		const pdu = byPath.get(referenceOf(ipdu, 'ComPduIdRef') ?? '');
		const length = numberOf(pdu, 'PduLength') ?? 0;
		const main = (send ? txMains : rxMains).findIndex((item) => item.path === referenceOf(ipdu, 'ComIPduMainFunctionRef'));
		const source = all('PduRSrcPdu').find((item) => referenceOf(item, 'PduRSrcPduRef') === pdu?.path);
		const tx = ipdu.subContainers.find((item) => definitionName(item) === 'ComTxIPdu');
		const txMode = textOf(tx?.subContainers.find((item) => definitionName(item) === 'ComTxModeTrue')?.subContainers[0], 'ComTxModeMode') ?? 'NONE';

		/*[SWS_Com_00760] TP I-PDUs go through PduR's TP API, which isn't here*/
		if (textOf(ipdu, 'ComIPduType') !== 'NORMAL')
		{
			error(ipdu, `${ipdu.path}: ComIPduType = ${textOf(ipdu, 'ComIPduType') ?? '(none)'}, but VanGoghTools' Com only handles NORMAL I-PDUs, which PduR passes in one piece [SWS_Com_00759]; large data types over a transport protocol [SWS_Com_00760] aren't there yet.`);
		}

		if (pdu === undefined)
		{
			error(ipdu, `${ipdu.path}: ComPduIdRef doesn't point at an EcuC Pdu of this package, so Com doesn't know how long the I-PDU is [ECUC_Com_00711].`);
			continue;
		}

		if (main < 0)
		{
			error(ipdu, `${ipdu.path}: ComIPduMainFunctionRef must point at a ${send ? 'ComMainFunctionTx' : 'ComMainFunctionRx'} of this Com, the main function that handles the I-PDU [ECUC_Com_10012].`);
			continue;
		}

		/*[SWS_Com_00138] Com sends with PduR_ComTransmit and PduR's id for the I-PDU*/
		if (send && (source === undefined))
		{
			error(ipdu, `${ipdu.path} is sent, but no PduRSrcPdu of this package uses its EcuC Pdu ${pdu.path}, so Com has no PduR id to call PduR_ComTransmit with [SWS_Com_00138, ECUC_PduR_00311]. "vgt config derive" writes the routing path.`);
			continue;
		}

		/*[SWS_Com_00135] DIRECT sends when a signal asks for it, NONE never; there's no Com timer for the rest yet*/
		if (send && (txMode !== 'DIRECT') && (txMode !== 'NONE'))
		{
			error(ipdu, `${ipdu.path}: ComTxModeMode = ${txMode}, but VanGoghTools' Com only sends DIRECT (when a signal is written [SWS_Com_00330]) or NONE [SWS_Com_00135]; PERIODIC and MIXED need the Com timers, which aren't there yet.`);
		}

		ipduRows.push({
			id: numberOf(ipdu, 'ComIPduHandleId') ?? -1,
			name: ipdu.shortName,
			send,
			length,
			pdur: send ? (numberOf(source, 'PduRSourcePduHandleId') ?? 0) : 0,
			unused: numberOf(tx, 'ComTxIPduUnusedAreasDefault') ?? 0,
			txMode,
			deferred: textOf(ipdu, 'ComIPduSignalProcessing') === 'DEFERRED',
			mainFunction: main,
		});
	}

	for (const signal of signals)
	{
		const ipdu = ipdus.find((item) => item.references.some((reference) => (lastName(reference.definitionPath ?? '') === 'ComIPduSignalRef') && (reference.valuePath === signal.path)));
		const row = ipduRows.find((item) => item.name === ipdu?.shortName);
		const type = textOf(signal, 'ComSignalType') ?? '(none)';
		const endianness = textOf(signal, 'ComSignalEndianness') ?? 'LITTLE_ENDIAN';
		const position = numberOf(signal, 'ComBitPosition') ?? 0;
		const size = numberOf(signal, 'ComBitSize') ?? 0;
		const transfer = textOf(signal, 'ComTransferProperty');
		const system = referenceOf(signal, 'ComSystemTemplateSystemSignalRef');
		const user = users.find((item) => (system !== undefined) && (referenceOf(item, 'ComUserSystemTemplateSystemSignalRef') === system));
		const width = WIDTHS[type];

		if ((ipdu === undefined) || (row === undefined))
		{
			error(signal, `${signal.path} isn't in any ComIPdu (ComIPduSignalRef), so Com has nowhere to pack it [ECUC_Com_00518].`);
			continue;
		}

		/*[SWS_Com_00675, 00810] integers and booleans; the other types need byte arrays or floats, which aren't there yet*/
		if (width === undefined)
		{
			error(signal, `${signal.path}: ComSignalType = ${type}, but VanGoghTools' Com only packs BOOLEAN and the (U|S)INT8..64 integers [SWS_Com_00675]; FLOAT32/64, UINT8_N and UINT8_DYN aren't there yet.`);
			continue;
		}

		/*[SWS_Com_00472] OPAQUE is for byte arrays*/
		if ((endianness !== 'LITTLE_ENDIAN') && (endianness !== 'BIG_ENDIAN'))
		{
			error(signal, `${signal.path}: ComSignalEndianness = ${endianness}, but OPAQUE is for uint8[n] signals [SWS_Com_00472], which VanGoghTools' Com doesn't pack yet. Use LITTLE_ENDIAN or BIG_ENDIAN.`);
			continue;
		}

		/*[SWS_Com_00098] an n-bit signal lives in the lower n bits of its type*/
		if ((size < 1) || (size > width))
		{
			error(signal, `${signal.path}: ComBitSize = ${size}, but a ${type} signal has 1 to ${width} bits [ECUC_Com_00158, SWS_Com_00098].`);
			continue;
		}

		/*[ECUC_Com_00259, TPS_SystemTemplate startPosition] the LSB (little endian) or MSB (big endian) must leave room for the rest*/
		if (!fits(position, size, endianness, row.length))
		{
			error(signal, `${signal.path}: ComBitPosition ${position} with ${size} bits doesn't fit in its ${row.length}-byte I-PDU ${row.name} (${endianness}: the position is the ${(endianness === 'BIG_ENDIAN') ? 'most' : 'least'} significant bit, counted 0..7 in byte 0, 8..15 in byte 1 and so on) [ECUC_Com_00259].`);
			continue;
		}

		/*[ECUC_Com_00232] the spec has no default, so a sent signal must say when it triggers its I-PDU*/
		if (row.send && (transfer === undefined))
		{
			error(signal, `${signal.path} is sent but has no ComTransferProperty, so it isn't clear whether writing it sends the I-PDU [ECUC_Com_00232, SWS_Com_00330]. Set it, e.g. TRIGGERED_WITHOUT_REPETITION ("vgt config derive" writes that).`);
			continue;
		}

		/*[SWS_Com_91019] a reception callback only makes sense for a received signal*/
		if ((user !== undefined) && row.send)
		{
			error(user, `${user.path} asks for a callback when ${signal.shortName} is received, but ${signal.path} is sent by this ECU [SWS_Com_91019].`);
			continue;
		}

		const callback = callbacks.findIndex((item) => item.path === referenceOf(user, 'ComUserCallbackRef'));

		signalRows.push({
			id: numberOf(signal, 'ComHandleId') ?? -1,
			name: signal.shortName,
			ipdu: row.id,
			position,
			size,
			endianness,
			type,
			transfer: transfer ?? 'PENDING',
			callback: (user === undefined) ? undefined : callback,
			handle: numberOf(user, 'ComUserCbkHandleId') ?? 0,
		});
	}

	/*a ComUserSignal must belong to a ComSignal, or COM never calls its callback*/
	for (const user of users.filter((item) => !signals.some((signal) => referenceOf(signal, 'ComSystemTemplateSystemSignalRef') === referenceOf(item, 'ComUserSystemTemplateSystemSignalRef'))))
	{
		error(user, `${user.path}: no ComSignal of this ECU has the system signal ${referenceOf(user, 'ComUserSystemTemplateSystemSignalRef') ?? '(none)'} (ComSystemTemplateSystemSignalRef), so COM never calls this callback [ECUC_Com_00002].`);
	}

	if (issues.length > 0)
	{
		return { files: [], issues };
	}

	const mains = { tx: txMains.map((item) => item.shortName), rx: rxMains.map((item) => item.shortName) };

	return {
		files: [
			{ name: 'Com_Cfg.c', text: sourceText(module.path, signalRows.sort((a, b) => a.id - b.id), ipduRows.sort((a, b) => a.id - b.id), callbacks.map((item) => textOf(item, 'ComUserCallbackName') ?? ''), mains, version) },
			{ name: 'SchM_Com.h', text: schmText(mains, version) },
		],
		issues: [],
	};
}


/******************* Helpers *******************/

/*containers sorted by short name, so a main function's index never depends on the file order*/
function byName(a: EcucContainerValue, b: EcucContainerValue): number
{
	return (a.shortName < b.shortName) ? -1 : 1;
}


/*whether a signal stays inside its I-PDU: little endian goes up from the LSB; big endian goes down from the MSB inside a byte,
  then on to bit 7 of the next byte*/
function fits(position: number, size: number, endianness: string, length: number): boolean
{
	const rest = size - ((position % 8) + 1);
	const lastByte = (endianness === 'BIG_ENDIAN') ? (Math.floor(position / 8) + ((rest > 0) ? Math.ceil(rest / 8) : 0)) : Math.floor((position + size - 1) / 8);

	return lastByte < length;
}


/*the declarations of the main functions, one per configured instance [SWS_Com_00398, 00399]*/
function mainPrototypes(mains: { tx: readonly string[]; rx: readonly string[] }): string[]
{
	return [...mains.rx.map((name) => `Com_MainFunctionRx_${name}`), ...mains.tx.map((name) => `Com_MainFunctionTx_${name}`)];
}


/*SchM_Com.h: the main functions the scheduler calls ("Available via SchM_Com.h", SWS_Com_00398, 00399)*/
function schmText(mains: { tx: readonly string[]; rx: readonly string[] }, version: string): string
{
	const prototypes = mainPrototypes(mains).map((name) => `/*[${name.startsWith('Com_MainFunctionRx') ? 'SWS_Com_00398' : 'SWS_Com_00399'}]*/\nvoid ${name}(void);`);

	return `${fileHeader('SchM_Com.h', version)}/*[SWS_BSW_00249] protected against multiple inclusion*/
#ifndef SCHM_COM_H
#define SCHM_COM_H


/******************* Function Prototypes *******************/

/*one main function per ComMainFunctionRx/ComMainFunctionTx container, named after it; the OS calls them (X4)*/
${(prototypes.length === 0) ? '/*none in this configuration*/' : prototypes.join('\n\n')}


#endif /* SCHM_COM_H */
`;
}


/*the whole Com_Cfg.c*/
function sourceText(modulePath: string, signals: readonly SignalRow[], ipdus: readonly IPduRow[], callbacks: readonly string[], mains: { tx: readonly string[]; rx: readonly string[] }, version: string): string
{
	const buffers = ipdus.flatMap((row) => [
		`/*${row.id}: ${row.name}, ${row.length} byte${(row.length === 1) ? '' : 's'}*/`,
		`static uint8 Com_au8Pdu_${row.name}[${Math.max(row.length, 1)}];`,
		...(row.deferred ? [`static uint8 Com_au8Deferred_${row.name}[${Math.max(row.length, 1)}]; /* received, unpacked in the next main function [SWS_Com_00301] */`] : []),
	]);
	const signalLines = signals.map((row) => `\t/*${row.id}: ${row.name}, in I-PDU ${row.ipdu}*/\n\t{ ${row.ipdu}u, ${row.position}u, ${row.size}u, COM_${row.endianness}, COM_${row.type}, COM_${row.transfer}, ${(row.callback === undefined) ? hex(NO_CALLBACK) : `${row.callback}u`}, ${row.handle}u }`);
	const ipduLines = ipdus.map((row) => `\t/*${row.id}: ${row.name}*/\n\t{ ${row.send ? 'COM_SEND' : 'COM_RECEIVE'}, ${row.send ? `COM_TX_${row.txMode}` : 'COM_TX_NONE'}, ${row.deferred ? 'COM_DEFERRED' : 'COM_IMMEDIATE'}, ${hex(row.unused)}, ${row.mainFunction}u, ${row.length}u, Com_au8Pdu_${row.name}, ${row.deferred ? `Com_au8Deferred_${row.name}` : 'NULL_PTR'}, ${row.pdur}u }`);
	const table = (type: string, name: string, intro: string, lines: readonly string[]): string => ((lines.length === 0) ? '/*none in this configuration*/' : `${intro}\nstatic const ${type} ${name}[${lines.length}] =\n{\n${lines.join(',\n')}\n};`);
	const wrappers = [
		...mains.rx.map((name, position) => ({ name: `Com_MainFunctionRx_${name}`, call: `Com_vidMainRx(${position}u)`, id: 'SWS_Com_00398', what: `the received I-PDUs of ${name}` })),
		...mains.tx.map((name, position) => ({ name: `Com_MainFunctionTx_${name}`, call: `Com_vidMainTx(${position}u)`, id: 'SWS_Com_00399', what: `the sent I-PDUs of ${name}` })),
	].map((item) => `/*[${item.id}] ${item.what}*/\nvoid ${item.name}(void)\n{\n\t${item.call};\n}`);

	return `${fileHeader('Com_Cfg.c', version)}/*the pre-compile configuration source of ${modulePath} (SWS_BSWGeneral Table 5.1)*/

/******************* Includes *******************/

/*Com_ConfigType, Com_Signal_t, Com_IPdu_t and the COM_* table values*/
#include "Com.h"

/*Com_vidMainTx, Com_vidMainRx: what the main functions below do*/
#include "Com_Prv.h"

/*the main functions of this configuration*/
#include "SchM_Com.h"
${(callbacks.length === 0) ? '' : `
/*[SWS_Rte_03796] the RTE's COM callbacks*/
#include "Rte_Cbk.h"
`}

/******************* Buffers *******************/

/*one buffer per I-PDU, the I-PDU as it goes on the bus; Com_Init fills it [SWS_Com_00217]*/
${(buffers.length === 0) ? '/*none in this configuration*/' : buffers.join('\n')}

/*what Com remembers about each I-PDU between calls*/
${(ipdus.length === 0) ? '/*none in this configuration*/' : `static Com_IPduState_t Com_astState[${ipdus.length}];`}


/******************* Signals *******************/

${table('Com_Signal_t', 'Com_astSignals', '/*[ECUC_Com_00165] index = ComHandleId: I-PDU, ComBitPosition (LSB for little endian, MSB for big endian), ComBitSize,\n  ComSignalEndianness, ComSignalType, ComTransferProperty, ComUser callback (0xFFu: none) and ComUserCbkHandleId*/', signalLines)}


/******************* I-PDUs *******************/

${table('Com_IPdu_t', 'Com_astIPdus', '/*[ECUC_Com_00175] index = ComIPduHandleId: direction, ComTxModeMode, ComIPduSignalProcessing, ComTxIPduUnusedAreasDefault,\n  main function, length (EcuC PduLength), buffers and the PduRSourcePduHandleId Com sends with [SWS_Com_00138]*/', ipduLines)}


/******************* Callbacks *******************/

${(callbacks.length === 0) ? '/*none in this configuration*/' : `/*[SWS_Com_91019] (draft) the COM_RX_ACK callbacks of the ComUsers, in path order*/\nstatic const Com_RxAckCallback_t Com_apfCallbacks[${callbacks.length}] =\n{\n${callbacks.map((name) => `\t${name}`).join(',\n')}\n};`}


/******************* Config set *******************/

/*[SWS_Com_00825] what Com works with; Com_Init may also get NULL_PTR, everything here is pre-compile*/
const Com_ConfigType Com_Config =
{
	${signals.length}u, /* signals */
	${(signals.length === 0) ? 'NULL_PTR' : 'Com_astSignals'},
	${ipdus.length}u, /* I-PDUs */
	${(ipdus.length === 0) ? 'NULL_PTR' : 'Com_astIPdus'},
	${(ipdus.length === 0) ? 'NULL_PTR' : 'Com_astState'},
	${callbacks.length}u, /* callbacks */
	${(callbacks.length === 0) ? 'NULL_PTR' : 'Com_apfCallbacks'}
};


/******************* Main functions *******************/

${(wrappers.length === 0) ? '/*none in this configuration*/' : wrappers.join('\n\n')}
`;
}
