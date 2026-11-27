/***************************************************************************************************
 * @file:           derive.ts
 * @brief:          Derives one ECU's EcuC, Com, PduR, CanIf, Can, Det, Os, Rte and EcuM configuration from its ECU extract
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           14-11-2026
 * Last Update:     03:21 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { childElements } from '../xml/serialize.js';
import type { Applied, AuthorAction, Builder } from './author.js';
import { readInternalBehaviors } from './behavior.js';
import { configAdd, configSet } from './config.js';
import { extractEcu } from './extract.js';
import type { ArModel, EcuView, EcuViewFrame, EcuViewPdu, EcuViewSignal, RteEvent } from './types.js';
import { lastName, readImplementationDataTypes, readSenderReceiverInterfaces, readSwComponentTypes } from './views.js';


/******************* Types *******************/

/*one PDU of the ECU with the frame that carries it*/
interface PduOnBus
{
	name: string;
	sent: boolean;
	frame: EcuViewFrame;
	pdu: EcuViewPdu;
}


/******************* Constants *******************/

/*the virtual-ECU profile: values the extract can't know (hardware and driver choices), why we picked them*/
const POLLING = 'the virtual ECU polls, it has no interrupts';
const PERIOD = 'main functions run every 10 ms on the virtual ECU';
const OFF = 'not used by the virtual ECU';
const TICK_SECONDS = 0.001;

/*[ECUC_Com_00127] the ComSignalType of each platform type Com packs [SWS_Com_00675]; floats need FLOAT32/64 packing, not there yet*/
const COM_SIGNAL_TYPES: Readonly<Record<string, string>> = {
	boolean: 'BOOLEAN', uint8: 'UINT8', uint16: 'UINT16', uint32: 'UINT32', uint64: 'UINT64', sint8: 'SINT8', sint16: 'SINT16', sint32: 'SINT32', sint64: 'SINT64',
};
const APP_MODE = 'OSDEFAULTAPPMODE';

/*the task that runs the BSW main functions, every 10 ms like their configured periods (PERIOD); a stand-in until BSW
  events are mapped onto tasks*/
export const BSW_TASK = 'Task_Bsw';
const BSW_PERIOD_MS = 10;

/*the autostart task that calls EcuM_StartupTwo [SWS_EcuM_02806]; the generators find both tasks by name*/
export const STARTUP_TASK = 'Task_Startup';

/*PduR's view of the two modules around it [ECUC_PduR_00295]: which APIs each one has, the rest is false*/
const PDUR_APIS: Readonly<Record<'Com' | 'CanIf', readonly string[]>> = {
	Com: ['PduRCommunicationInterface', 'PduRRxIndication', 'PduRTransmit', 'PduRTxConfirmation', 'PduRUpperModule'],
	CanIf: ['PduRCommunicationInterface', 'PduRLowerModule', 'PduRRxIndication', 'PduRTransmit', 'PduRTxConfirmation'],
};

const PDUR_ALL_APIS = [
	'PduRCancelReceive', 'PduRCancelTransmit', 'PduRCommunicationInterface', 'PduRCopyRxData', 'PduRCopyTxData', 'PduRLowerModule',
	'PduRRetransmission', 'PduRRxIndication', 'PduRStartOfReception', 'PduRTpRxIndication', 'PduRTpTransmit', 'PduRTpTxConfirmation',
	'PduRTransmit', 'PduRTransportProtocol', 'PduRTriggertransmit', 'PduRTxConfirmation', 'PduRUpperModule',
];


/*one OS task of the virtual-ECU layout and the events it runs*/
interface TaskPlan
{
	name: string;
	periodMs: number | undefined;
	events: { instance: string; event: RteEvent }[];
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to write one ECU's whole BSW configuration into a new file: the
 * 								communication stack (EcuC, Com, PduR, CanIf, Can) from what its ECU extract sends and
 * 								receives, Os + Rte from the events of its software components, Det, and EcuM
 * 	Parameters:                 - builder: lookups and insertion for the (empty) target file
 * 								- action: the ECU-INSTANCE
 * 	Returns:                    - Applied: the package /<Ecu>_Bsw, verb Derived
 * 	Preconditions:              - The target file is new
 * 	Side effects:               Writes the configuration; profile values go to builder.written with their reason
 * 	Post Conditions:            Containers first, then values, everything numbered in path order, so the same model
 * 								gives the same file; the after-check of author() validates it against C3
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error when the file isn't new, the ECU is unknown or has no frames, or an event can't be
 * 								mapped by the virtual-ECU layout
 */
export function deriveConfig(builder: Builder, action: Extract<AuthorAction, { kind: 'configDerive' }>): Applied
{
	if (childElements(builder.file.doc.root).length > 0)
	{
		throw new Error(`${builder.file.name} already exists. "vgt config derive" writes a new file so it never overwrites your edits; delete it or pick another name.`);
	}

	const view = extractEcu(builder.model, action.ecuPath);
	const ecu = lastName(action.ecuPath);
	const pkg = `/${ecu}_Bsw`;

	if (view.frames.length === 0)
	{
		throw new Error(`"${action.ecuPath}" sends and receives no frames, so there's no communication stack to configure. Its frames come from "vgt frame new ... --sender / --receivers" [TPS_SystemTemplate 14.4.1].`);
	}

	const adds: Extract<AuthorAction, { kind: 'configAdd' }>[] = [];
	const sets: { action: Extract<AuthorAction, { kind: 'configSet' }>; note?: string }[] = [];
	const add = (path: string, definition: string, index?: number): void => { adds.push((index === undefined) ? { kind: 'configAdd', path, definition } : { kind: 'configAdd', path, definition, index }); };
	const set = (containerPath: string, name: string, value: string | number | undefined, note?: string, append = false): void =>
	{
		/*a value the model doesn't have stays missing, C3 reports it as a warning*/
		if (value !== undefined)
		{
			sets.push({ action: { kind: 'configSet', containerPath, name, value: String(value), append }, ...((note === undefined) ? {} : { note }) });
		}
	};

	const pdus = pdusOf(view.frames);
	const channels = [...new Set(view.frames.map((frame) => frame.channelPath))].sort();
	const anySent = pdus.some((item) => item.sent);
	const anyReceived = pdus.some((item) => !item.sent);

	const ecuc = `${pkg}/EcuC/EcucConfigSet/EcucPduCollection`;
	const com = `${pkg}/Com/ComConfig`;
	const routing = `${pkg}/PduR/PduRRoutingPaths`;
	const canIfInit = `${pkg}/CanIf/CanIfInitCfg`;
	const hoh = `${canIfInit}/Hoh`;
	const canSet = `${pkg}/Can/CanConfigSet`;
	const pduPath = (item: PduOnBus): string => `${ecuc}/${item.name}`;
	const hwObject = (item: PduOnBus): string => `${canSet}/${lastName(item.frame.framePath)}_${item.sent ? 'Tx' : 'Rx'}`;
	const controller = (item: PduOnBus): string => `${pkg}/CanIf/Can/${lastName(item.frame.channelPath)}`;

	/*EcuC: one global PDU per I-PDU, every layer refers to it [ECUC_EcuC_00001, ECUC_EcuC_00003]*/
	add(`${pkg}/EcuC`, 'EcuC');
	add(`${pkg}/EcuC/EcucConfigSet`, 'EcucConfigSet');
	add(ecuc, 'EcucPduCollection');

	for (const item of pdus)
	{
		add(pduPath(item), 'Pdu');
		set(pduPath(item), 'PduLength', item.pdu.length);
	}

	/*[SWS_Comtype_00030] the base types of PduIdType and PduLengthType: no module handles more Pdus than the ECU has
	  [SWS_Comtype_00014], and the longest Pdu sets the length type [SWS_Comtype_00017]*/
	const longest = Math.max(0, ...pdus.map((item) => item.pdu.length ?? 0));

	set(ecuc, 'PduIdTypeEnum', (pdus.length <= 256) ? 'UINT8' : 'UINT16');
	set(ecuc, 'PduLengthTypeEnum', (longest <= 255) ? 'UINT8' : (longest <= 65535) ? 'UINT16' : 'UINT32');

	/*Com: the I-PDUs and signals, a main function per direction [ECUC_Com_00340, ECUC_Com_00344]*/
	add(`${pkg}/Com`, 'Com');
	add(`${pkg}/Com/ComGeneral`, 'ComGeneral');
	add(com, 'ComConfig');

	/*[ECUC_Com_00710] the extract has no I-PDU groups*/
	set(`${pkg}/Com/ComGeneral`, 'ComSupportedIPduGroups', 0);

	if (anySent)
	{
		add(`${com}/MainTx`, 'ComMainFunctionTx');
		set(`${com}/MainTx`, 'ComMainTxTimeBase', '0.01', PERIOD);
	}

	if (anyReceived)
	{
		add(`${com}/MainRx`, 'ComMainFunctionRx');
		set(`${com}/MainRx`, 'ComMainRxTimeBase', '0.01', PERIOD);
	}

	let signalId = 0;

	pdus.forEach((item, ipduId) =>
	{
		const ipdu = `${com}/${item.name}`;

		add(ipdu, 'ComIPdu');

		/*[ECUC_Com_00175] numbered in path order, the id PduR calls Com_RxIndication/Com_TxConfirmation with*/
		set(ipdu, 'ComIPduHandleId', ipduId);

		/*[ECUC_Com_00493] the frame's direction; [ECUC_Com_00761] a CAN I-PDU, not a TP one*/
		set(ipdu, 'ComIPduDirection', item.sent ? 'SEND' : 'RECEIVE');
		set(ipdu, 'ComIPduSignalProcessing', 'IMMEDIATE', 'signals are handled at once, no deferred notifications');
		set(ipdu, 'ComIPduType', 'NORMAL');

		/*[ECUC_Com_10012, ECUC_Com_00518, ECUC_Com_00711]*/
		set(ipdu, 'ComIPduMainFunctionRef', `${com}/${item.sent ? 'MainTx' : 'MainRx'}`);
		set(ipdu, 'ComPduIdRef', pduPath(item));

		for (const signal of item.pdu.signals)
		{
			const name = lastName(signal.signalPath);
			const container = `${com}/${name}`;

			add(container, 'ComSignal');
			set(ipdu, 'ComIPduSignalRef', container, undefined, true);

			/*[ECUC_Com_00259, ECUC_Com_00158] position and size in the I-PDU, as the system's mapping places it*/
			set(container, 'ComBitPosition', signal.startPosition);
			set(container, 'ComBitSize', signal.length);

			/*[ECUC_Com_00157] the mapping's packing byte order*/
			const endianness = (signal.byteOrder === 'MOST-SIGNIFICANT-BYTE-FIRST') ? 'BIG_ENDIAN' : (signal.byteOrder === 'OPAQUE') ? 'OPAQUE' : 'LITTLE_ENDIAN';
			set(container, 'ComSignalEndianness', endianness, (signal.byteOrder === undefined) ? 'the system gives no byte order, little endian assumed' : undefined);

			/*[ECUC_Com_00127, TPS_SystemTemplate ISignal.length] the type of the data the signal carries; with no SWC data
			  on this ECU, the smallest unsigned type that holds the signal's bits*/
			const dataType = comTypeOf(builder.model, view, signal);
			set(container, 'ComSignalType', dataType ?? ((signal.length === undefined) ? undefined : unsignedType(signal.length)));

			/*[ECUC_Com_00232, SWS_Com_00767] a sent signal triggers its DIRECT I-PDU once per write*/
			if (item.sent)
			{
				set(container, 'ComTransferProperty', 'TRIGGERED_WITHOUT_REPETITION', 'sent once when the SWC writes it; the network model has no transfer property yet');
			}

			/*[ECUC_Com_00002] the link back to the system description*/
			set(container, 'ComSystemTemplateSystemSignalRef', signal.mappingPath);

			/*[ECUC_Com_00165] numbered in path order, the handle the RTE calls Com with [SWS_Rte_03007]*/
			set(container, 'ComHandleId', signalId++);
		}

		if (item.sent)
		{
			const tx = `${ipdu}/${item.name}_Tx`;

			add(tx, 'ComTxIPdu');
			add(`${tx}/ComTxModeTrue`, 'ComTxModeTrue');
			add(`${tx}/ComTxModeTrue/ComTxMode`, 'ComTxMode');
			set(tx, 'ComTxIPduUnusedAreasDefault', 0, 'unused bits of the I-PDU are sent as 0');
			set(`${tx}/ComTxModeTrue/ComTxMode`, 'ComTxModeMode', 'DIRECT', 'sent when the SWC writes it; the network model has no I-PDU timing yet');
		}
	});

	/*PduR: Com above, CanIf below, one routing path per I-PDU [ECUC_PduR_00248]*/
	add(`${pkg}/PduR`, 'PduR');
	add(`${pkg}/PduR/PduRGeneral`, 'PduRGeneral');
	set(`${pkg}/PduR/PduRGeneral`, 'PduRZeroCostOperation', 'false', 'routing tables are kept, so they can be inspected');

	for (const module of ['CanIf', 'Com'] as const)
	{
		const container = `${pkg}/PduR/${module}`;

		add(container, 'PduRBswModules');

		/*[ECUC_PduR_00294] the module's configuration; the APIs follow from its role (upper or lower IF module)*/
		set(container, 'PduRBswModuleRef', `${pkg}/${module}`);

		for (const api of PDUR_ALL_APIS)
		{
			set(container, api, String(PDUR_APIS[module].includes(api)));
		}
	}

	add(routing, 'PduRRoutingPaths');
	set(routing, 'PduRConfigurationId', 0, 'one routing configuration');

	pdus.forEach((item, index) =>
	{
		const [from, to] = item.sent ? ['Com', 'CanIf'] : ['CanIf', 'Com'];
		const source = `${routing}/${item.name}_From${from}`;
		const destination = `${routing}/${item.name}_To${to}`;
		const route = `${routing}/${item.name}_Route`;

		add(source, 'PduRSrcPdu');
		add(destination, 'PduRDestPdu');
		add(route, 'PduRRoutingPath');

		/*[ECUC_PduR_00311] numbered in path order; [ECUC_PduR_00339] only a sent PDU gets a confirmation*/
		set(source, 'PduRSourcePduHandleId', index);
		set(source, 'PduRSrcPduRef', pduPath(item));
		set(destination, 'PduRTransmissionConfirmation', String(item.sent));
		set(destination, 'PduRDestPduRef', pduPath(item));

		/*[ECUC_PduR_00322] the id CanIf gives back in PduR_CanIfTxConfirmation, numbered in path order*/
		set(destination, 'PduRDestPduHandleId', index);
		set(route, 'PduRSrcPduRRef', source);
		set(route, 'PduRDestPduRRef', destination);
	});

	/*CanIf: one controller per CAN channel, a hardware object handle per frame, a Tx or Rx PDU per I-PDU*/
	add(`${pkg}/CanIf`, 'CanIf');
	add(`${pkg}/CanIf/CanIfPublicCfg`, 'CanIfPublicCfg');
	add(`${pkg}/CanIf/CanIfPrivateCfg`, 'CanIfPrivateCfg');
	add(`${pkg}/CanIf/CanIfDispatchCfg`, 'CanIfDispatchCfg');
	add(canIfInit, 'CanIfInitCfg');
	add(hoh, 'CanIfInitHohCfg');
	add(`${pkg}/CanIf/Can`, 'CanIfCtrlDrvCfg');

	set(`${pkg}/CanIf/CanIfPublicCfg`, 'CanIfGlobalTimeSupport', 'false', OFF);
	set(`${pkg}/CanIf/CanIfPublicCfg`, 'CanIfPublicHandleTypeEnum', 'UINT8', 'fewer than 256 hardware objects');
	set(`${pkg}/CanIf/CanIfPublicCfg`, 'CanIfPublicTxConfirmPollingSupport', 'false', OFF);
	set(`${pkg}/CanIf/CanIfPublicCfg`, 'CanIfPublicMultipleDrvSupport', 'false', 'the virtual ECU has one CAN driver');
	set(`${pkg}/CanIf/CanIfPublicCfg`, 'CanIfTriggerTransmitSupport', 'false', OFF);
	set(`${pkg}/CanIf/CanIfPublicCfg`, 'CanIfWakeupSupport', 'false', OFF);
	set(`${pkg}/CanIf/CanIfPrivateCfg`, 'CanIfPrivateSoftwareFilterType', 'LINEAR', 'a plain search, enough for a few frames');
	set(`${pkg}/CanIf/CanIfDispatchCfg`, 'CanIfDispatchUserCtrlBusOffUL', 'CAN_SM', 'the standard CAN state manager gets bus-off');
	set(`${pkg}/CanIf/CanIfDispatchCfg`, 'CanIfDispatchUserCtrlModeIndicationUL', 'CAN_SM', 'the standard CAN state manager gets mode changes');
	set(canIfInit, 'CanIfInitCfgSet', `${ecu}_CanIfInit`, 'the name of the init structure');

	/*[ECUC_CanIf_00638, ECUC_CanIf_00642] the driver and its hardware object handles*/
	set(`${pkg}/CanIf/Can`, 'CanIfCtrlDrvNameRef', `${pkg}/Can/CanGeneral`);
	set(`${pkg}/CanIf/Can`, 'CanIfCtrlDrvInitHohConfigRef', hoh);

	channels.forEach((channel, index) =>
	{
		const container = `${pkg}/CanIf/Can/${lastName(channel)}`;

		/*[ECUC_CanIf_00647, ECUC_CanIf_00636] numbered in path order, on the Can controller of the same channel*/
		add(container, 'CanIfCtrlCfg');
		set(container, 'CanIfCtrlId', index);
		set(container, 'CanIfCtrlCanCtrlRef', `${canSet}/${lastName(channel)}`);
	});

	let txId = 0;
	let rxId = 0;

	for (const item of pdus)
	{
		const frame = lastName(item.frame.framePath);
		const container = `${canIfInit}/${item.name}`;

		if (item.sent)
		{
			const hth = `${hoh}/${frame}_Hth`;
			const buffer = `${canIfInit}/${item.name}_Buffer`;

			add(hth, 'CanIfHthCfg');
			add(buffer, 'CanIfBufferCfg');
			add(container, 'CanIfTxPduCfg');

			/*[ECUC_CanIf_00625, ECUC_CanIf_00627, ECUC_CanIf_00833]*/
			set(hth, 'CanIfHthCanCtrlIdRef', controller(item));
			set(hth, 'CanIfHthIdSymRef', hwObject(item));
			set(buffer, 'CanIfBufferHthRef', hth);

			/*[ECUC_CanIf_00592] the frame's CAN id, [ECUC_CanIf_00591] numbered in path order*/
			set(container, 'CanIfTxPduCanId', item.frame.identifier);

			/*[ECUC_CanIf_00590] the id type of the frame; [ECUC_CanIf_00527] PduR gets the confirmation*/
			set(container, 'CanIfTxPduCanIdType', `${idType(item.frame)}${item.frame.canFd ? '_FD' : ''}_CAN`);
			set(container, 'CanIfTxPduUserTxConfirmationUL', 'PDUR');
			set(container, 'CanIfTxPduId', txId++);
			set(container, 'CanIfTxPduType', 'STATIC', 'the CAN id is fixed by the system description');
			set(container, 'CanIfTxPduBufferRef', buffer);
			set(container, 'CanIfTxPduRef', pduPath(item));
		}

		else
		{
			const hrh = `${hoh}/${frame}_Hrh`;

			add(hrh, 'CanIfHrhCfg');
			add(container, 'CanIfRxPduCfg');

			/*[ECUC_CanIf_00631, ECUC_CanIf_00634]*/
			set(hrh, 'CanIfHrhCanCtrlIdRef', controller(item));
			set(hrh, 'CanIfHrhIdSymRef', hwObject(item));

			/*[ECUC_CanIf_00598, ECUC_CanIf_00596] id and its type from the frame triggering, [ECUC_CanIf_00599] the PDU's length*/
			set(container, 'CanIfRxPduCanId', item.frame.identifier);
			set(container, 'CanIfRxPduCanIdType', `${idType(item.frame)}_${item.frame.canFd ? 'FD' : 'NO_FD'}_CAN`);
			set(container, 'CanIfRxPduDataLength', item.pdu.length);
			set(container, 'CanIfRxPduId', rxId++);

			/*[ECUC_CanIf_00529] PduR gets the received PDU*/
			set(container, 'CanIfRxPduUserRxIndicationUL', 'PDUR');
			set(container, 'CanIfRxPduHrhIdRef', hrh);
			set(container, 'CanIfRxPduRef', pduPath(item));
		}
	}

	/*Can: the controllers with their baudrate, one hardware object per frame*/
	add(`${pkg}/Can`, 'Can');
	add(`${pkg}/Can/CanGeneral`, 'CanGeneral');
	add(canSet, 'CanConfigSet');

	set(`${pkg}/Can/CanGeneral`, 'CanGlobalTimeSupport', 'false', OFF);
	set(`${pkg}/Can/CanGeneral`, 'CanIndex', 0, 'the only CAN driver of the ECU');
	set(`${pkg}/Can/CanGeneral`, 'CanMainFunctionModePeriod', '0.01', PERIOD);
	set(`${pkg}/Can/CanGeneral`, 'CanMultiplexedTransmission', 'false', OFF);
	set(`${pkg}/Can/CanGeneral`, 'CanTimeoutDuration', '0.01', 'a mode change may take one main function period');

	/*[ECUC_Can_00430] our definition links the driver to CanIf's private configuration*/
	set(`${pkg}/Can/CanGeneral`, 'CanSupportTTCANRef', `${pkg}/CanIf/CanIfPrivateCfg`);

	channels.forEach((channel, index) =>
	{
		const container = `${canSet}/${lastName(channel)}`;
		const baudrate = view.frames.find((frame) => frame.channelPath === channel)?.baudrate;
		const kbps = (baudrate === undefined) ? undefined : baudrate / 1000;
		const config = `${container}/Baudrate_${kbps ?? 'Default'}k`;

		add(container, 'CanController');
		add(config, 'CanControllerBaudrateConfig');

		/*[ECUC_Can_00316] numbered in path order, the same order CanIf uses*/
		set(container, 'CanControllerId', index);

		for (const name of ['CanBusoffProcessing', 'CanRxProcessing', 'CanTxProcessing', 'CanWakeupProcessing'])
		{
			set(container, name, 'POLLING', POLLING);
		}

		set(container, 'CanControllerActivation', 'true', 'the controller is used');
		set(container, 'CanControllerBaseAddress', 0, 'the virtual controller has no registers');
		set(container, 'CanWakeupSupport', 'false', OFF);
		set(container, 'CanControllerDefaultBaudrate', config);

		/*[ECUC_Can_00005] the cluster's baudrate, in kbit/s*/
		set(config, 'CanControllerBaudRate', kbps);

		/*16 time quanta: sync 1 + prop 5 + seg1 8 = 14 before the sample point (87.5 %), seg2 2*/
		set(config, 'CanControllerPropSeg', 5, 'bit timing: 16 time quanta, sample point at 87.5 %');
		set(config, 'CanControllerSeg1', 8, 'bit timing: 16 time quanta, sample point at 87.5 %');
		set(config, 'CanControllerSeg2', 2, 'bit timing: 16 time quanta, sample point at 87.5 %');
		set(config, 'CanControllerSyncJumpWidth', 1, 'bit timing: resynchronize by one time quantum');
	});

	/*receive objects first, then transmit, each in path order, numbered [ECUC_Can_00326]*/
	[...pdus.filter((item) => !item.sent), ...pdus.filter((item) => item.sent)].forEach((item, index) =>
	{
		const container = hwObject(item);

		add(container, 'CanHardwareObject');

		/*[ECUC_Can_00323] one frame per object, [ECUC_Can_00065] the triggering's addressing mode, [ECUC_Can_00327] its direction*/
		set(container, 'CanHandleType', 'FULL');
		set(container, 'CanIdType', idType(item.frame));
		set(container, 'CanObjectId', index);
		set(container, 'CanObjectType', item.sent ? 'TRANSMIT' : 'RECEIVE');
		set(container, 'CanControllerRef', `${canSet}/${lastName(item.frame.channelPath)}`);

		/*[ECUC_Can_00468, 00469, 00470] a receive object lets exactly its frame's id through: all 11 or 29 bits compared*/
		if (!item.sent)
		{
			add(`${container}/Filter`, 'CanHwFilter');
			set(`${container}/Filter`, 'CanHwFilterCode', item.frame.identifier);
			set(`${container}/Filter`, 'CanHwFilterMask', (idType(item.frame) === 'EXTENDED') ? 0x1FFFFFFF : 0x7FF);
		}
	});

	/*Det: every module reports its development errors there [ECUC_Det_00001]; no hooks until the user adds some*/
	add(`${pkg}/Det`, 'Det');
	add(`${pkg}/Det/DetGeneral`, 'DetGeneral');
	set(`${pkg}/Det/DetGeneral`, 'DetVersionInfoApi', 'false', OFF);

	deriveOsRte(builder, view, pkg, pdus.filter((item) => !item.sent).flatMap((item) => item.pdu.signals), add, set);
	deriveEcuM(pkg, add, set);

	/*every container first (parents come before children in the list), then the values, so references go either way*/
	for (const item of adds)
	{
		configAdd(builder, item);
	}

	for (const item of sets)
	{
		configSet(builder, item.action);

		if (item.note !== undefined)
		{
			builder.written.push({ tag: 'profile', path: `${item.action.containerPath}/${item.action.name}`, value: item.action.value, note: item.note });
		}
	}

	return { tag: 'AR-PACKAGE', path: pkg, verb: 'Derived' };
}


/******************* Os and Rte *******************/

/**
 * 	Description:                This Function is used to plan the ECU's Os tasks and alarms and map every RTE event onto them
 * 	Parameters:                 - builder: lookups (the model with the SWC types)
 * 								- view: the ECU's extract (its components)
 * 								- pkg: the target package, e.g. /SensorEcu_Bsw
 * 								- receivedSignals: the signals the ECU receives, COM tells the RTE about each one
 * 								- add, set: collect the containers and values, written by deriveConfig()
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Adds to the lists of deriveConfig()
 * 	Post Conditions:            Basic tasks only (BCC1): Task_Startup (highest, autostart, calls EcuM_StartupTwo [SWS_EcuM_02806]),
 * 								Task_Init (Rte_Start activates it [SWS_Rte_06761]), Task_Bsw (the BSW main functions, 10 ms),
 * 								one Task_<n>ms per timing period with a cyclic alarm (shorter period, higher priority),
 * 								Task_DataReceived (lowest)
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error for an event kind the layout doesn't cover, or a period that isn't a whole ms
 */
function deriveOsRte(builder: Builder, view: EcuView, pkg: string, receivedSignals: readonly EcuViewPdu['signals'][number][], add: (path: string, definition: string) => void, set: (containerPath: string, name: string, value: string | number | undefined, note?: string) => void): void
{
	const behaviors = readInternalBehaviors(builder.model);
	const components = [...view.components].sort((a, b) => ((a.path < b.path) ? -1 : 1));
	const startup: TaskPlan = { name: STARTUP_TASK, periodMs: undefined, events: [] };
	const init: TaskPlan = { name: 'Task_Init', periodMs: undefined, events: [] };
	const bsw: TaskPlan = { name: BSW_TASK, periodMs: BSW_PERIOD_MS, events: [] };
	const received: TaskPlan = { name: 'Task_DataReceived', periodMs: undefined, events: [] };
	const periodic = new Map<number, TaskPlan>();

	for (const component of components)
	{
		const events = behaviors.filter((behavior) => behavior.swcPath === component.typePath).flatMap((behavior) => behavior.events).filter((event) => event.startOnEventPath !== undefined);

		for (const event of events)
		{
			const entry = { instance: lastName(component.path), event };

			if (event.kind === 'init')
			{
				init.events.push(entry);
			}

			else if (event.kind === 'dataReceived')
			{
				received.events.push(entry);
			}

			else if (event.kind === 'timing')
			{
				const ms = Math.round((event.periodSeconds ?? 0) * 1000);

				/*[SWS_Rte_CONSTR_09123] the task's period has to divide the event's, the system tick is 1 ms*/
				if ((ms < 1) || (Math.abs(((event.periodSeconds ?? 0) * 1000) - ms) > 1e-6))
				{
					throw new Error(`"${event.path}" runs every ${event.periodSeconds ?? '?'} s, but the virtual ECU's system tick is 1 ms, so "vgt config derive" only makes tasks for whole milliseconds. Use a period like 0.005 or 0.01 [SWS_Rte_CONSTR_09123].`);
				}

				const plan = periodic.get(ms) ?? { name: `Task_${ms}ms`, periodMs: ms, events: [] };
				plan.events.push(entry);
				periodic.set(ms, plan);
			}

			else
			{
				throw new Error(`"${event.path}" is a ${event.tag}; "vgt config derive" maps init, timing and data-received events so far. Map it by hand with "vgt config add ... --def RteEventToTaskMapping" [SWS_Rte_02254].`);
			}
		}
	}

	/*highest priority first: startup, init, the BSW, then rate-monotonic (shorter period, higher priority), then data received;
	  startup and BSW have no RTE events, they always exist*/
	const tasks = [startup, init, bsw, ...[...periodic.values()].sort((a, b) => (a.periodMs ?? 0) - (b.periodMs ?? 0)), received].filter((plan) => (plan === startup) || (plan === bsw) || (plan.events.length > 0));
	const os = `${pkg}/Os`;
	const appMode = `${os}/${APP_MODE}`;
	const counter = `${os}/SystemTimer`;

	/*Os: OS-wide settings, one application mode, the 1 ms counter alarms count on [ECUC_Os_00044, ECUC_Os_00022, ECUC_Os_00026]*/
	add(os, 'Os');
	add(`${os}/OsOS`, 'OsOS');
	add(`${os}/OsOS/OsHooks`, 'OsHooks');
	add(appMode, 'OsAppMode');

	set(`${os}/OsOS`, 'OsStackMonitoring', 'false', OFF);
	set(`${os}/OsOS`, 'OsStatus', 'EXTENDED', 'extended status: every OS service checks its arguments, more help while learning');
	set(`${os}/OsOS`, 'OsUseArti', 'false', OFF);
	set(`${os}/OsOS`, 'OsUseGetServiceId', 'false', OFF);
	set(`${os}/OsOS`, 'OsUseParameterAccess', 'false', OFF);

	for (const hook of ['OsErrorHook', 'OsPostTaskHook', 'OsPreTaskHook', 'OsShutdownHook', 'OsStartupHook'])
	{
		set(`${os}/OsOS/OsHooks`, hook, 'false', OFF);
	}

	/*the BSW alarm always counts on it*/
	add(counter, 'OsCounter');
	set(counter, 'OsCounterMaxAllowedValue', 65535, 'a 16-bit tick counter');
	set(counter, 'OsCounterMinCycle', 1, 'alarms may cycle every tick');
	set(counter, 'OsCounterTicksPerBase', 1, 'one tick per counter unit');
	set(counter, 'OsCounterType', 'HARDWARE', 'the host\'s clock is the timer unit of the virtual ECU [ECUC_Os_00255]');
	set(counter, 'OsSecondsPerTick', String(TICK_SECONDS), '1 ms system tick of the virtual ECU');

	tasks.forEach((plan, index) =>
	{
		const task = `${os}/${plan.name}`;

		/*[ECUC_Os_00073] basic tasks, one activation at a time, preemptive; priority 0 is the lowest [ECUC_Os_00075]*/
		add(task, 'OsTask');
		set(task, 'OsTaskActivation', 1, 'basic task (BCC1): one activation at a time');
		set(task, 'OsTaskPriority', tasks.length - 1 - index, 'startup first, then init, the BSW, shorter periods, data received last');
		set(task, 'OsTaskSchedule', 'FULL', 'preemptive scheduling');

		/*[SWS_EcuM_02806, ECUC_Os_00080] the task that calls EcuM_StartupTwo starts by itself in the default application mode*/
		if (plan === startup)
		{
			add(`${task}/OsTaskAutostart`, 'OsTaskAutostart');
			set(`${task}/OsTaskAutostart`, 'OsTaskAppModeRef', appMode, 'STARTUP II runs right after StartOS [SWS_EcuM_02806]');
		}

		if (plan.periodMs !== undefined)
		{
			const alarm = `${os}/${alarmOf(plan)}`;
			const action = `${alarm}/OsAlarmAction/OsAlarmActivateTask`;

			/*[ECUC_Os_00404] the period is information for the RTE [SWS_Rte_CONSTR_09123]*/
			set(task, 'OsTaskPeriod', String(plan.periodMs * TICK_SECONDS));

			/*[ECUC_Os_00003, ECUC_Os_00006, ECUC_Os_00009] a cyclic alarm on the system tick activates the task*/
			add(alarm, 'OsAlarm');
			add(`${alarm}/OsAlarmAction`, 'OsAlarmAction');
			add(action, 'OsAlarmActivateTask');
			add(`${alarm}/OsAlarmAutostart`, 'OsAlarmAutostart');
			set(alarm, 'OsAlarmCounterRef', counter);
			set(action, 'OsAlarmActivateTaskRef', task);
			set(`${alarm}/OsAlarmAutostart`, 'OsAlarmAlarmTime', plan.periodMs, 'first expiry one period after start-up');
			set(`${alarm}/OsAlarmAutostart`, 'OsAlarmAutostartType', 'RELATIVE');
			set(`${alarm}/OsAlarmAutostart`, 'OsAlarmCycleTime', plan.periodMs);
			set(`${alarm}/OsAlarmAutostart`, 'OsAlarmAppModeRef', appMode);
		}
	});

	/*Rte: one instance per component on the ECU [ECUC_Rte_09005], each event mapped onto its task [ECUC_Rte_09020]*/
	add(`${pkg}/Rte`, 'Rte');

	for (const component of components)
	{
		const instance = `${pkg}/Rte/${lastName(component.path)}`;

		add(instance, 'RteSwComponentInstance');
		set(instance, 'RteSoftwareComponentInstanceRef', component.path);
	}

	/*[ECUC_Rte_09213, ECUC_Com_10030] the RTE as a COM user: COM calls Rte_COMCbk with the signal's handle when it
	  arrives [SWS_Rte_04616], that's what starts the data-received runnables [SWS_Rte_01292]*/
	if (receivedSignals.length > 0)
	{
		const user = `${pkg}/Rte/ComUser/ComUserModuleCnf`;
		const callback = `${user}/Rte_COMCbk`;

		add(`${pkg}/Rte/ComUser`, 'RteComUser');
		add(user, 'ComUserModuleCnf');
		add(callback, 'ComUserCallback');
		set(callback, 'ComUserCallbackName', 'Rte_COMCbk');
		set(callback, 'ComUserCallbackType', 'COM_RX_ACK');

		[...receivedSignals].sort((a, b) => ((a.signalPath < b.signalPath) ? -1 : 1)).forEach((signal, index) =>
		{
			const container = `${user}/${lastName(signal.signalPath)}`;

			/*[ECUC_Com_10033, ECUC_Com_10035, ECUC_Com_10025] numbered in path order*/
			add(container, 'ComUserSignal');
			set(container, 'ComUserCbkHandleId', index);
			set(container, 'ComUserCallbackRef', callback);
			set(container, 'ComUserSystemTemplateSystemSignalRef', signal.mappingPath);
		});
	}

	for (const plan of tasks)
	{
		plan.events.forEach((entry, position) =>
		{
			const mapping = `${pkg}/Rte/${entry.instance}/${entry.event.shortName}`;

			/*[ECUC_Rte_09019, ECUC_Rte_09021] the event and its task; [ECUC_Rte_09023] in component, then event order*/
			add(mapping, 'RteEventToTaskMapping');
			set(mapping, 'RteEventRef', entry.event.path);
			set(mapping, 'RteMappedToTaskRef', `${pkg}/Os/${plan.name}`);
			set(mapping, 'RtePositionInTask', position);

			/*[ECUC_Rte_09024] the alarm that activates a periodic task*/
			if (plan.periodMs !== undefined)
			{
				set(mapping, 'RteUsedOsAlarmRef', `${pkg}/Os/${alarmOf(plan)}`);
			}
		});
	}
}


/******************* EcuM *******************/

/**
 * 	Description:                This Function is used to configure the ECU State Manager: StartOS's application mode and
 * 								the driver init lists, Det in block 0 and the communication stack bottom up in block I
 * 	Parameters:                 - pkg: the target package, e.g. /SensorEcu_Bsw
 * 								- add, set: collect the containers and values, written by deriveConfig()
 * 	Returns:                    - void
 * 	Preconditions:              - deriveOsRte() added the OsAppMode, the other modules are in the same package
 * 	Side effects:               Adds to the lists of deriveConfig()
 * 	Post Conditions:            Every item has its INDEX [TPS_ECUC_06072]; Os isn't in a list, EcuM_Init starts it [SWS_EcuM_02411]
 * 	Synch/Asynch:               Synch.
 */
function deriveEcuM(pkg: string, add: (path: string, definition: string, index?: number) => void, set: (containerPath: string, name: string, value: string | number | undefined, note?: string) => void): void
{
	const common = `${pkg}/EcuM/EcuMConfiguration/EcuMCommonConfiguration`;

	/*[ECUC_EcuM_00103, ECUC_EcuM_00181, ECUC_EcuM_00104]*/
	add(`${pkg}/EcuM`, 'EcuM');
	add(`${pkg}/EcuM/EcuMConfiguration`, 'EcuMConfiguration');
	add(common, 'EcuMCommonConfiguration');
	set(common, 'EcuMDefaultAppMode', `${pkg}/Os/${APP_MODE}`);

	/*[SWS_EcuM_02559] Det first, so the others can report errors (SWS_EcuM Table 7.3); then the stack from the driver up*/
	for (const [list, modules] of [['EcuMDriverInitListZero', ['Det']], ['EcuMDriverInitListOne', ['Can', 'CanIf', 'PduR', 'Com']]] as const)
	{
		add(`${common}/${list}`, list);

		modules.forEach((module, index) =>
		{
			const item = `${common}/${list}/${module}`;

			/*[ECUC_EcuM_00110, ECUC_EcuM_00223, ECUC_EcuM_00224] <Mip>_Init(NULL_PTR): the pre-compile configuration needs no pointer*/
			add(item, 'EcuMDriverInitItem', index);
			set(item, 'EcuMModuleParameter', 'NULL_PTR', 'pre-compile configurations, the init functions get no pointer');
			set(item, 'EcuMModuleRef', `${pkg}/${module}`);
		});
	}
}


/******************* Helpers *******************/

/*the alarm of a periodic task: Task_10ms -> Alarm_10ms, Task_Bsw -> Alarm_Bsw*/
function alarmOf(plan: TaskPlan): string
{
	return plan.name.replace(/^Task_/, 'Alarm_');
}


/*every PDU of the ECU's frames, by PDU path; CanIf maps one PDU onto one CAN frame*/
function pdusOf(frames: readonly EcuViewFrame[]): PduOnBus[]
{
	return frames.flatMap((frame) =>
	{
		if (frame.pdus.length !== 1)
		{
			throw new Error(`"${frame.framePath}" carries ${frame.pdus.length} PDUs, but CanIf sends exactly one PDU per CAN frame. Map one I-PDU onto it with "vgt frame new ... --pdu".`);
		}

		return frame.pdus.map((pdu) => ({ name: lastName(pdu.pduPath), sent: frame.direction === 'sent', frame, pdu }));
	}).sort((a, b) => ((a.pdu.pduPath < b.pdu.pduPath) ? -1 : (a.pdu.pduPath > b.pdu.pduPath) ? 1 : 0));
}


/*STANDARD or EXTENDED from the frame triggering's addressing mode (standard when it isn't given)*/
function idType(frame: EcuViewFrame): string
{
	return (frame.addressingMode === 'EXTENDED') ? 'EXTENDED' : 'STANDARD';
}


/*the ComSignalType of the SWC data a signal carries on this ECU: Component/Port/Data -> its implementation data type,
  through TYPE_REFERENCEs down to a platform type; undefined when there's none, it doesn't resolve or the data disagree*/
function comTypeOf(model: ArModel, view: EcuView, signal: EcuViewSignal): string | undefined
{
	const swcs = readSwComponentTypes(model);
	const interfaces = readSenderReceiverInterfaces(model);
	const types = new Map(readImplementationDataTypes(model).map((type) => [type.path, type]));

	const typeOf = (name: string): string | undefined =>
	{
		const [component, port, data] = name.split('/');
		const typePath = view.components.find((item) => lastName(item.path) === component)?.typePath;
		const interfacePath = swcs.find((item) => item.path === typePath)?.ports.find((item) => item.shortName === port)?.interfacePath;
		let type = types.get(interfaces.find((item) => item.path === interfacePath)?.dataElements.find((item) => item.shortName === data)?.typePath ?? '');
		const seen = new Set<string>();

		/*a TYPE_REFERENCE redefines another type [TPS_SWCT_01442]; the seen set stops a cycle*/
		while ((type !== undefined) && (type.category === 'TYPE_REFERENCE') && !seen.has(type.path))
		{
			seen.add(type.path);
			type = types.get(type.typeReferencePath ?? '');
		}

		return ((type !== undefined) && (type.category === 'VALUE')) ? COM_SIGNAL_TYPES[type.shortName] : undefined;
	};

	const found = new Set(signal.data.map((item) => typeOf(item.name)));

	return (found.size === 1) ? [...found][0] : undefined;
}


/*the smallest of UINT8/16/32/64 that holds bits*/
function unsignedType(bits: number): string
{
	return (bits <= 8) ? 'UINT8' : (bits <= 16) ? 'UINT16' : (bits <= 32) ? 'UINT32' : 'UINT64';
}
