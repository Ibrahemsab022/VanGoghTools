/***************************************************************************************************
 * @file:           Com.h
 * @brief:          This file contains the interface of the COM module of the virtual ECU
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     10:49 AM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Scope (SWS_COM R22-11): NORMAL I-PDUs, BOOLEAN and (U|S)INT8..64 signals, little and big endian, transmission
 * mode DIRECT or NONE, every transfer property (sent once, there are no repetitions), IMMEDIATE and DEFERRED
 * signal processing, COM_RX_ACK callbacks. Not here: I-PDU groups (every I-PDU is started by Com_Init), signal
 * groups, update bits, filters, deadline monitoring, PERIODIC/MIXED, TP, gateway, Com_TriggerTransmit.
 * "vgt generate config" refuses configurations that need any of these.
 */

/*protected against multiple inclusion [SWS_BSW_00249]*/
#ifndef COM_H
#define COM_H


/******************* Includes *******************/

/*PduIdType, PduInfoType, CbkHandleIdType and with them Std_Types.h*/
#include "ComStack_Types.h"

/*the pre-compile configuration of this ECU's Com and the ComConf_ComSignal_<name> handles [TPS_ECUC_02108]*/
#include "Com_Cfg.h"


/******************* Published information *******************/

/*[SWS_BSW_00059, SWS_BSW_00161] VanGoghTools isn't on the AUTOSAR vendor list, so the vendor id is 0 for now*/
#define COM_VENDOR_ID 0u
#define COM_MODULE_ID 50u /* Com in the AUTOSAR BSW module list, SWS_Com_00442 */

/*based on AUTOSAR Classic R22-11, release 4.8.0*/
#define COM_AR_RELEASE_MAJOR_VERSION 4u
#define COM_AR_RELEASE_MINOR_VERSION 8u
#define COM_AR_RELEASE_REVISION_VERSION 0u

/*this implementation*/
#define COM_SW_MAJOR_VERSION 1u
#define COM_SW_MINOR_VERSION 0u
#define COM_SW_PATCH_VERSION 0u


/******************* Return codes *******************/

/*[SWS_Com_00865] the codes Com returns on top of E_OK*/
#define COM_SERVICE_NOT_AVAILABLE ((uint8)0x80u)
#define COM_BUSY ((uint8)0x81u)


/******************* Error codes *******************/

/*[SWS_Com_91014] the development errors*/
#define COM_E_PARAM ((uint8)0x01u)
#define COM_E_UNINIT ((uint8)0x02u)
#define COM_E_PARAM_POINTER ((uint8)0x03u)
#define COM_E_INIT_FAILED ((uint8)0x04u)


/******************* Table values *******************/

/*[ECUC_Com_00493] the direction of an I-PDU*/
#define COM_SEND ((uint8)0u)
#define COM_RECEIVE ((uint8)1u)

/*[ECUC_Com_00137] the transmission modes this Com knows*/
#define COM_TX_NONE ((uint8)0u)
#define COM_TX_DIRECT ((uint8)1u)

/*[ECUC_Com_00119] when a received I-PDU is unpacked and notified*/
#define COM_IMMEDIATE ((uint8)0u)
#define COM_DEFERRED ((uint8)1u)

/*[ECUC_Com_00157] the byte order of a signal*/
#define COM_LITTLE_ENDIAN ((uint8)0u)
#define COM_BIG_ENDIAN ((uint8)1u)

/*[ECUC_Com_00127, SWS_Com_00675] the signal types this Com packs*/
#define COM_BOOLEAN ((uint8)0u)
#define COM_UINT8 ((uint8)1u)
#define COM_UINT16 ((uint8)2u)
#define COM_UINT32 ((uint8)3u)
#define COM_UINT64 ((uint8)4u)
#define COM_SINT8 ((uint8)5u)
#define COM_SINT16 ((uint8)6u)
#define COM_SINT32 ((uint8)7u)
#define COM_SINT64 ((uint8)8u)

/*[ECUC_Com_00232] whether writing a signal sends its I-PDU*/
#define COM_PENDING ((uint8)0u)
#define COM_TRIGGERED ((uint8)1u)
#define COM_TRIGGERED_ON_CHANGE ((uint8)2u)
#define COM_TRIGGERED_ON_CHANGE_WITHOUT_REPETITION ((uint8)3u)
#define COM_TRIGGERED_WITHOUT_REPETITION ((uint8)4u)


/******************* Types *******************/

/*[SWS_Com_00819] what Com_GetStatus returns, COM_UNINIT is 0*/
typedef enum
{
	COM_UNINIT = 0,
	COM_INIT
} Com_StatusType;

/*[SWS_Com_00820] the signal object identifier, ComHandleId*/
typedef uint16 Com_SignalIdType;

/*[SWS_Com_91019] (draft) a COM_RX_ACK callback of a ComUser, e.g. Rte_COMCbk*/
typedef void (*Com_RxAckCallback_t)(CbkHandleIdType Copy_ComUserCbkHandleId);

/*one signal, index = ComHandleId; the position is the LSB for little endian and the MSB for big endian
  (TPS_SystemTemplate startPosition), counted 0..7 in byte 0, 8..15 in byte 1 and so on*/
typedef struct
{
	PduIdType IPdu;
	uint32 u32BitPosition;
	uint8 u8BitSize;
	uint8 u8Endianness;
	uint8 u8Type;
	uint8 u8TransferProperty;
	uint8 u8Callback;
	CbkHandleIdType CbkHandleId;
} Com_Signal_t;

/*what Com remembers about one I-PDU between calls*/
typedef struct
{
	boolean bSendRequest;
	boolean bDeferredPending;
	PduLengthType ReceivedLength;
} Com_IPduState_t;

/*one I-PDU, index = ComIPduHandleId: its buffer is the I-PDU as it goes on the bus*/
typedef struct
{
	uint8 u8Direction;
	uint8 u8TxMode;
	uint8 u8Processing;
	uint8 u8UnusedAreasDefault;
	uint8 u8MainFunction;
	PduLengthType Length;
	uint8 *pu8Buffer;
	uint8 *pu8Deferred;
	PduIdType PduRId;
} Com_IPdu_t;

/*[SWS_Com_00825] the configuration Com_Init works with; the generated Com_Cfg.c defines the one config set*/
typedef struct
{
	Com_SignalIdType SignalCount;
	const Com_Signal_t *pSignals;
	PduIdType IPduCount;
	const Com_IPdu_t *pIPdus;
	Com_IPduState_t *pStates;
	uint8 u8CallbackCount;
	const Com_RxAckCallback_t *pCallbacks;
} Com_ConfigType;


/******************* Globals *******************/

/*[SWS_BSW_00160] the config set of this ECU, in Com_Cfg.c*/
extern const Com_ConfigType Com_Config;


/******************* Function Prototypes *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to initialize Com [SWS_Com_00432]: every I-PDU is filled with its
 * 								unused-area byte, every signal with its init value, and every I-PDU is started, because
 * 								none is in an I-PDU group [SWS_Com_00217, 00840]
 * 	Parameters:                 - const Com_ConfigType *Copy_pConfig: NULL_PTR or &Com_Config (pre-compile)
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            COM_INIT
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Com_Init(const Com_ConfigType *Copy_pConfig);


/**************************************************************************************************************
 * 	Description:                This Function is used to stop Com [SWS_Com_00130]: no I-PDU is sent or received
 * 								until the next Com_Init [SWS_Com_00129]
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - Com_Init was called
 * 	Side effects:               No side effects
 * 	Post Conditions:            COM_UNINIT
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Com_DeInit(void);


/**************************************************************************************************************
 * 	Description:                This Function is used to read whether Com is initialized [SWS_Com_00194]
 * 	Parameters:                 - void
 * 	Returns:                    - Com_StatusType: COM_INIT or COM_UNINIT
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
Com_StatusType Com_GetStatus(void);


#if (ComVersionInfoApi == STD_ON)
/**************************************************************************************************************
 * 	Description:                This Function is used to read the version of this Com [SWS_Com_00426]
 * 	Parameters:                 - Std_VersionInfoType *Copy_pVersionInfo: where the version is written
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Writes *Copy_pVersionInfo
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void Com_GetVersionInfo(Std_VersionInfoType *Copy_pVersionInfo);
#endif


/**************************************************************************************************************
 * 	Description:                This Function is used to write a signal into its I-PDU [SWS_Com_00197, 00624]; a
 * 								triggering transfer property sends the DIRECT I-PDU in the next main function [SWS_Com_00625]
 * 	Parameters:                 - Com_SignalIdType Copy_SignalId: the ComHandleId of a sent signal
 * 								- const void *Copy_pSignalData: the value, of the signal's ComSignalType
 * 	Returns:                    - uint8: E_OK, or COM_SERVICE_NOT_AVAILABLE when Com isn't initialized or the call is wrong
 * 	Preconditions:              - Com_Init was called
 * 	Side effects:               Updates the I-PDU buffer
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch. (the I-PDU goes out in the next Com_MainFunctionTx)
 * 	Reentrant/NonReentrant:     Reentrant for different signals
 *************************************************************************************************************/
uint8 Com_SendSignal(Com_SignalIdType Copy_SignalId, const void *Copy_pSignalData);


/**************************************************************************************************************
 * 	Description:                This Function is used to read a received signal [SWS_Com_00198, 00631], sign
 * 								extended to its ComSignalType [SWS_Com_00008]
 * 	Parameters:                 - Com_SignalIdType Copy_SignalId: the ComHandleId of a received signal
 * 								- void *Copy_pSignalData: where the value goes, of the signal's ComSignalType
 * 	Returns:                    - uint8: E_OK, or COM_SERVICE_NOT_AVAILABLE when Com isn't initialized or the call is wrong
 * 	Preconditions:              - Com_Init was called
 * 	Side effects:               Writes *Copy_pSignalData
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant for different signals
 *************************************************************************************************************/
uint8 Com_ReceiveSignal(Com_SignalIdType Copy_SignalId, void *Copy_pSignalData);


/**************************************************************************************************************
 * 	Description:                This Function is used by PduR to pass a received I-PDU [SWS_Com_00123]: only completely
 * 								received signals are stored and notified [SWS_Com_00574], IMMEDIATE here [SWS_Com_00300],
 * 								DEFERRED in the next Com_MainFunctionRx [SWS_Com_00301]
 * 	Parameters:                 - PduIdType Copy_RxPduId: the ComIPduHandleId of a received I-PDU
 * 								- const PduInfoType *Copy_pPduInfo: data and length
 * 	Returns:                    - void
 * 	Preconditions:              - Com_Init was called
 * 	Side effects:               Updates the I-PDU buffer, calls the COM_RX_ACK callbacks
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant for different PduIds
 *************************************************************************************************************/
void Com_RxIndication(PduIdType Copy_RxPduId, const PduInfoType *Copy_pPduInfo);


/**************************************************************************************************************
 * 	Description:                This Function is used by PduR to confirm a sent I-PDU [SWS_Com_00124]; there are no
 * 								transmission callbacks in this Com, so only the call is checked
 * 	Parameters:                 - PduIdType Copy_TxPduId: the ComIPduHandleId of a sent I-PDU
 * 								- Std_ReturnType Copy_u8Result: E_OK when it was sent, E_NOT_OK when it failed
 * 	Returns:                    - void
 * 	Preconditions:              - Com_Init was called
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant for different PduIds
 *************************************************************************************************************/
void Com_TxConfirmation(PduIdType Copy_TxPduId, Std_ReturnType Copy_u8Result);


#endif /* COM_H */
