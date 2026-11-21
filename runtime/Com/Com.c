/***************************************************************************************************
 * @file:           Com.c
 * @brief:          This file contains the implementation of the COM module of the virtual ECU
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     10:49 AM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

/*the public API, Com_Cfg.h, the table types*/
#include "Com.h"

/*the Det instance, service ids and Com_vidMainTx/Com_vidMainRx*/
#include "Com_Prv.h"

/*[SWS_Com_00138] Com sends through PduR*/
#include "PduR_Com.h"

/*[SWS_Com_00442]*/
#include "Det.h"


/******************* Defines *******************/

/*the bits of one byte, and the highest bit number in it*/
#define COM_BITS_PER_BYTE               8u
#define COM_MSB_IN_BYTE                 7u


/******************* Globals *******************/

/*[SWS_Com_00819] COM_UNINIT after reset*/
static Com_StatusType Com_enuStatus = COM_UNINIT;


/******************* Function Prototypes *******************/

static boolean Com_bFails(boolean Copy_bFailed, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId);
static uint64 Com_u64Mask(uint8 Copy_u8BitSize);
static uint32 Com_u32LastByte(const Com_Signal_t *Copy_pSignal);
static void Com_vidPack(const Com_Signal_t *Copy_pSignal, uint8 *Copy_pu8Pdu, uint64 Copy_u64Value);
static uint64 Com_u64Unpack(const Com_Signal_t *Copy_pSignal, const uint8 *Copy_pu8Pdu);
static uint64 Com_u64Read(uint8 Copy_u8Type, const void *Copy_pData);
static void Com_vidWrite(const Com_Signal_t *Copy_pSignal, uint64 Copy_u64Raw, void *Copy_pData);
static void Com_vidStore(PduIdType Copy_IPdu, const uint8 *Copy_pu8Data, PduLengthType Copy_Length);


/******************* Implementations *******************/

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
void Com_Init(const Com_ConfigType *Copy_pConfig)
{
	PduIdType Local_IPdu;
	PduLengthType Local_Byte;
	Com_SignalIdType Local_Signal;

	/*[SWS_BSW_00050] there's one config set: NULL_PTR or Com_Config*/
	if (Com_bFails((boolean)((Copy_pConfig != NULL_PTR) && (Copy_pConfig != &Com_Config)), COM_SID_INIT, COM_E_INIT_FAILED) == TRUE)
	{
		/*not a config set of this Com*/
	}

	else
	{
		/*[SWS_Com_00128, 00015] every byte gets the unused-area value first, then no request is open*/
		for (Local_IPdu = 0u; Local_IPdu < Com_Config.IPduCount; Local_IPdu++)
		{
			for (Local_Byte = 0u; Local_Byte < Com_Config.pIPdus[Local_IPdu].Length; Local_Byte++)
			{
				Com_Config.pIPdus[Local_IPdu].pu8Buffer[Local_Byte] = Com_Config.pIPdus[Local_IPdu].u8UnusedAreasDefault;
			}

			Com_Config.pStates[Local_IPdu].bSendRequest = FALSE;
			Com_Config.pStates[Local_IPdu].bDeferredPending = FALSE;
			Com_Config.pStates[Local_IPdu].ReceivedLength = 0u;
		}

		/*[SWS_Com_00217, 00098] then the signals' init values; ComSignalInitValue isn't in VanGoghTools' definitions yet, so it's 0*/
		for (Local_Signal = 0u; Local_Signal < Com_Config.SignalCount; Local_Signal++)
		{
			Com_vidPack(&Com_Config.pSignals[Local_Signal], Com_Config.pIPdus[Com_Config.pSignals[Local_Signal].IPdu].pu8Buffer, 0u);
		}

		/*[SWS_Com_00840] no I-PDU groups, so every I-PDU is started now and stays started*/
		Com_enuStatus = COM_INIT;
	}
}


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
void Com_DeInit(void)
{
	/*[SWS_Com_91014]*/
	if (Com_bFails((boolean)(Com_enuStatus != COM_INIT), COM_SID_DEINIT, COM_E_UNINIT) == FALSE)
	{
		Com_enuStatus = COM_UNINIT;
	}
}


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
Com_StatusType Com_GetStatus(void)
{
	/*[SWS_Com_91014] no COM_E_UNINIT here, that's what it asks*/
	return Com_enuStatus;
}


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
void Com_GetVersionInfo(Std_VersionInfoType *Copy_pVersionInfo)
{
	/*[SWS_BSW_00212] a NULL pointer is a development error*/
	if (Com_bFails((boolean)(Copy_pVersionInfo == NULL_PTR), COM_SID_GET_VERSION_INFO, COM_E_PARAM_POINTER) == FALSE)
	{
		/*[SWS_BSW_00059] the published information of Com.h*/
		Copy_pVersionInfo->vendorID = (uint16)COM_VENDOR_ID;
		Copy_pVersionInfo->moduleID = (uint16)COM_MODULE_ID;
		Copy_pVersionInfo->sw_major_version = (uint8)COM_SW_MAJOR_VERSION;
		Copy_pVersionInfo->sw_minor_version = (uint8)COM_SW_MINOR_VERSION;
		Copy_pVersionInfo->sw_patch_version = (uint8)COM_SW_PATCH_VERSION;
	}
}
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
uint8 Com_SendSignal(Com_SignalIdType Copy_SignalId, const void *Copy_pSignalData)
{
	uint8 Local_u8ErrorState = COM_SERVICE_NOT_AVAILABLE;
	const Com_Signal_t *Local_pSignal;
	const Com_IPdu_t *Local_pIPdu;
	uint64 Local_u64New;
	uint64 Local_u64Old;
	boolean Local_bTrigger;

	/*[SWS_Com_91014]*/
	if (Com_bFails((boolean)(Com_enuStatus != COM_INIT), COM_SID_SEND_SIGNAL, COM_E_UNINIT) == TRUE)
	{
		/*not initialized: nothing is sent*/
	}

	/*a ComHandleId of this table, and one of a sent I-PDU*/
	else if (Com_bFails((boolean)((Copy_SignalId >= Com_Config.SignalCount) || (Com_Config.pIPdus[Com_Config.pSignals[Copy_SignalId].IPdu].u8Direction != COM_SEND)), COM_SID_SEND_SIGNAL, COM_E_PARAM) == TRUE)
	{
		/*not a signal this ECU sends*/
	}

	/*NULL pointer checking [SWS_BSW_00212]*/
	else if (Com_bFails((boolean)(Copy_pSignalData == NULL_PTR), COM_SID_SEND_SIGNAL, COM_E_PARAM_POINTER) == TRUE)
	{
		/*no value*/
	}

	else
	{
		Local_pSignal = &Com_Config.pSignals[Copy_SignalId];
		Local_pIPdu = &Com_Config.pIPdus[Local_pSignal->IPdu];

		/*[SWS_Com_00098] the n-bit signal is the lower n bits of the value; [SWS_Com_00734] the stored one for "on change"*/
		Local_u64New = Com_u64Read(Local_pSignal->u8Type, Copy_pSignalData) & Com_u64Mask(Local_pSignal->u8BitSize);
		Local_u64Old = Com_u64Unpack(Local_pSignal, Local_pIPdu->pu8Buffer);

		/*[SWS_Com_00624]*/
		Com_vidPack(Local_pSignal, Local_pIPdu->pu8Buffer, Local_u64New);

		switch (Local_pSignal->u8TransferProperty)
		{
			case COM_TRIGGERED:
			case COM_TRIGGERED_WITHOUT_REPETITION:
			{
				/*[SWS_Com_00330, 00767] every write; no ComTxModeNumberOfRepetitions, so both send once*/
				Local_bTrigger = TRUE;
				break;
			}

			case COM_TRIGGERED_ON_CHANGE:
			case COM_TRIGGERED_ON_CHANGE_WITHOUT_REPETITION:
			{
				/*[SWS_Com_00734, 00768] only a new value*/
				Local_bTrigger = (Local_u64New != Local_u64Old) ? TRUE : FALSE;
				break;
			}

			default:
			{
				/*PENDING: the value goes out with the next transmission of its I-PDU*/
				Local_bTrigger = FALSE;
				break;
			}
		}

		/*[SWS_Com_00625] DIRECT: in the next main function; [SWS_Com_00135] never for NONE*/
		if ((Local_bTrigger == TRUE) && (Local_pIPdu->u8TxMode == COM_TX_DIRECT))
		{
			Com_Config.pStates[Local_pSignal->IPdu].bSendRequest = TRUE;
		}

		Local_u8ErrorState = E_OK;
	}

	return Local_u8ErrorState;
}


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
uint8 Com_ReceiveSignal(Com_SignalIdType Copy_SignalId, void *Copy_pSignalData)
{
	uint8 Local_u8ErrorState = COM_SERVICE_NOT_AVAILABLE;
	const Com_Signal_t *Local_pSignal;

	/*[SWS_Com_91014]*/
	if (Com_bFails((boolean)(Com_enuStatus != COM_INIT), COM_SID_RECEIVE_SIGNAL, COM_E_UNINIT) == TRUE)
	{
		/*not initialized*/
	}

	/*a ComHandleId of this table, and one of a received I-PDU*/
	else if (Com_bFails((boolean)((Copy_SignalId >= Com_Config.SignalCount) || (Com_Config.pIPdus[Com_Config.pSignals[Copy_SignalId].IPdu].u8Direction != COM_RECEIVE)), COM_SID_RECEIVE_SIGNAL, COM_E_PARAM) == TRUE)
	{
		/*not a signal this ECU receives*/
	}

	/*NULL pointer checking [SWS_BSW_00212]*/
	else if (Com_bFails((boolean)(Copy_pSignalData == NULL_PTR), COM_SID_RECEIVE_SIGNAL, COM_E_PARAM_POINTER) == TRUE)
	{
		/*nowhere to write*/
	}

	else
	{
		/*[SWS_Com_00631] the last received value, or the init value*/
		Local_pSignal = &Com_Config.pSignals[Copy_SignalId];
		Com_vidWrite(Local_pSignal, Com_u64Unpack(Local_pSignal, Com_Config.pIPdus[Local_pSignal->IPdu].pu8Buffer), Copy_pSignalData);
		Local_u8ErrorState = E_OK;
	}

	return Local_u8ErrorState;
}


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
void Com_RxIndication(PduIdType Copy_RxPduId, const PduInfoType *Copy_pPduInfo)
{
	const Com_IPdu_t *Local_pIPdu;
	PduLengthType Local_Length;
	PduLengthType Local_Byte;

	/*[SWS_Com_91014]*/
	if (Com_bFails((boolean)(Com_enuStatus != COM_INIT), COM_SID_RX_INDICATION, COM_E_UNINIT) == TRUE)
	{
		/*not initialized: the I-PDU isn't stored*/
	}

	/*a ComIPduHandleId of this table, and a received I-PDU*/
	else if (Com_bFails((boolean)((Copy_RxPduId >= Com_Config.IPduCount) || (Com_Config.pIPdus[Copy_RxPduId].u8Direction != COM_RECEIVE)), COM_SID_RX_INDICATION, COM_E_PARAM) == TRUE)
	{
		/*not an I-PDU this ECU receives*/
	}

	/*NULL pointer checking [SWS_BSW_00212], the data too*/
	else if (Com_bFails((boolean)((Copy_pPduInfo == NULL_PTR) || (Copy_pPduInfo->SduDataPtr == NULL_PTR)), COM_SID_RX_INDICATION, COM_E_PARAM_POINTER) == TRUE)
	{
		/*no data*/
	}

	else
	{
		Local_pIPdu = &Com_Config.pIPdus[Copy_RxPduId];

		/*data beyond the configured length isn't needed (SWS_COM 7.3.5.4)*/
		Local_Length = (Copy_pPduInfo->SduLength < Local_pIPdu->Length) ? Copy_pPduInfo->SduLength : Local_pIPdu->Length;

		if (Local_pIPdu->u8Processing == COM_DEFERRED)
		{
			/*[SWS_Com_00301] copied now, unpacked and notified in the next Com_MainFunctionRx; until then the old values stay*/
			for (Local_Byte = 0u; Local_Byte < Local_Length; Local_Byte++)
			{
				Local_pIPdu->pu8Deferred[Local_Byte] = Copy_pPduInfo->SduDataPtr[Local_Byte];
			}

			Com_Config.pStates[Copy_RxPduId].ReceivedLength = Local_Length;
			Com_Config.pStates[Copy_RxPduId].bDeferredPending = TRUE;
		}

		else
		{
			/*[SWS_Com_00300] IMMEDIATE*/
			Com_vidStore(Copy_RxPduId, Copy_pPduInfo->SduDataPtr, Local_Length);
		}
	}
}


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
void Com_TxConfirmation(PduIdType Copy_TxPduId, Std_ReturnType Copy_u8Result)
{
	/*no COM_TX_ACK/COM_TX_ERR callbacks yet, so the result has nobody to go to*/
	(void)Copy_u8Result;

	/*[SWS_Com_91014]*/
	if (Com_bFails((boolean)(Com_enuStatus != COM_INIT), COM_SID_TX_CONFIRMATION, COM_E_UNINIT) == TRUE)
	{
		/*not initialized*/
	}

	/*a ComIPduHandleId of this table, and a sent I-PDU*/
	else if (Com_bFails((boolean)((Copy_TxPduId >= Com_Config.IPduCount) || (Com_Config.pIPdus[Copy_TxPduId].u8Direction != COM_SEND)), COM_SID_TX_CONFIRMATION, COM_E_PARAM) == TRUE)
	{
		/*not an I-PDU this ECU sends*/
	}

	else
	{
		/*confirmed: nothing else to do*/
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used by the generated Com_MainFunctionTx_<name> to send the DIRECT
 * 								I-PDUs a signal asked for [SWS_Com_00399, 00625], through PduR_ComTransmit [SWS_Com_00138]
 * 	Parameters:                 - uint8 Copy_u8Instance: the index of the ComMainFunctionTx (by short name)
 * 	Returns:                    - void
 * 	Preconditions:              - None; before Com_Init it simply returns [SWS_Com_00665]
 * 	Side effects:               Calls PduR_ComTransmit
 * 	Post Conditions:            No send request left; a failed one isn't retried (no ComRetryFailedTransmitRequests, SWS_Com_00773)
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non for the same instance
 *************************************************************************************************************/
void Com_vidMainTx(uint8 Copy_u8Instance)
{
	PduIdType Local_IPdu;
	PduInfoType Local_stPdu;

	/*[SWS_Com_00665] no Det report, it simply returns*/
	if (Com_enuStatus == COM_INIT)
	{
		for (Local_IPdu = 0u; Local_IPdu < Com_Config.IPduCount; Local_IPdu++)
		{
			if ((Com_Config.pIPdus[Local_IPdu].u8Direction == COM_SEND) && (Com_Config.pIPdus[Local_IPdu].u8MainFunction == Copy_u8Instance) && (Com_Config.pStates[Local_IPdu].bSendRequest == TRUE))
			{
				/*[SWS_Com_00773] the request is used up either way: without ComRetryFailedTransmitRequests there's no retry*/
				Com_Config.pStates[Local_IPdu].bSendRequest = FALSE;

				/*[SWS_Com_00138] the whole I-PDU, with its PduR id*/
				Local_stPdu.SduDataPtr = Com_Config.pIPdus[Local_IPdu].pu8Buffer;
				Local_stPdu.MetaDataPtr = NULL_PTR;
				Local_stPdu.SduLength = Com_Config.pIPdus[Local_IPdu].Length;
				(void)PduR_ComTransmit(Com_Config.pIPdus[Local_IPdu].PduRId, &Local_stPdu);
			}
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used by the generated Com_MainFunctionRx_<name> to unpack and notify
 * 								the DEFERRED I-PDUs received since the last call [SWS_Com_00398, 00301]
 * 	Parameters:                 - uint8 Copy_u8Instance: the index of the ComMainFunctionRx (by short name)
 * 	Returns:                    - void
 * 	Preconditions:              - None; before Com_Init it simply returns [SWS_Com_00664]
 * 	Side effects:               Updates the I-PDU buffers, calls the COM_RX_ACK callbacks
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non for the same instance
 *************************************************************************************************************/
void Com_vidMainRx(uint8 Copy_u8Instance)
{
	PduIdType Local_IPdu;

	/*[SWS_Com_00664] no Det report, it simply returns*/
	if (Com_enuStatus == COM_INIT)
	{
		for (Local_IPdu = 0u; Local_IPdu < Com_Config.IPduCount; Local_IPdu++)
		{
			if ((Com_Config.pIPdus[Local_IPdu].u8MainFunction == Copy_u8Instance) && (Com_Config.pStates[Local_IPdu].bDeferredPending == TRUE))
			{
				/*[SWS_Com_00301] the copy Com_RxIndication made*/
				Com_Config.pStates[Local_IPdu].bDeferredPending = FALSE;
				Com_vidStore(Local_IPdu, Com_Config.pIPdus[Local_IPdu].pu8Deferred, Com_Config.pStates[Local_IPdu].ReceivedLength);
			}
		}
	}
}


/******************* Helpers *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to report a failed check to Det [SWS_Com_00442]: module 50,
 * 								instance 0; VanGoghTools' definitions have no ComConfigurationUseDet yet, so it's always on
 * 	Parameters:                 - boolean Copy_bFailed: TRUE when the check failed
 * 								- uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId: what Det gets
 * 	Returns:                    - boolean: Copy_bFailed
 * 	Preconditions:              - None
 * 	Side effects:               Calls Det_ReportError (which stops the ECU, SWS_Det_00026)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static boolean Com_bFails(boolean Copy_bFailed, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	if (Copy_bFailed == TRUE)
	{
		(void)Det_ReportError((uint16)COM_MODULE_ID, COM_INSTANCE_ID, Copy_u8ApiId, Copy_u8ErrorId);
	}

	return Copy_bFailed;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to get the mask of the lower n bits
 * 	Parameters:                 - uint8 Copy_u8BitSize: n, 1..64
 * 	Returns:                    - uint64: the mask
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static uint64 Com_u64Mask(uint8 Copy_u8BitSize)
{
	/*a shift by 64 isn't defined in C, so the full mask is its own case*/
	return (Copy_u8BitSize >= 64u) ? (~(uint64)0u) : ((((uint64)1u) << Copy_u8BitSize) - 1u);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to find the last byte a signal uses, to see whether a shorter
 * 								received I-PDU holds all of it [SWS_Com_00574]
 * 	Parameters:                 - const Com_Signal_t *Copy_pSignal: the signal
 * 	Returns:                    - uint32: the index of its last byte
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static uint32 Com_u32LastByte(const Com_Signal_t *Copy_pSignal)
{
	uint32 Local_u32LastByte;
	uint32 Local_u32InFirstByte;

	if (Copy_pSignal->u8Endianness == COM_BIG_ENDIAN)
	{
		/*from the MSB down to bit 0 of its byte, the rest goes on in the next bytes*/
		Local_u32InFirstByte = (Copy_pSignal->u32BitPosition % COM_BITS_PER_BYTE) + 1u;
		Local_u32LastByte = Copy_pSignal->u32BitPosition / COM_BITS_PER_BYTE;

		if (Copy_pSignal->u8BitSize > Local_u32InFirstByte)
		{
			Local_u32LastByte += ((Copy_pSignal->u8BitSize - Local_u32InFirstByte) + (COM_BITS_PER_BYTE - 1u)) / COM_BITS_PER_BYTE;
		}
	}

	else
	{
		/*from the LSB up*/
		Local_u32LastByte = (Copy_pSignal->u32BitPosition + Copy_pSignal->u8BitSize - 1u) / COM_BITS_PER_BYTE;
	}

	return Local_u32LastByte;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to put a value into its bits of an I-PDU, one bit at a time. The bit
 * 								numbers are "sawtooth": byte 0 has bits 0..7 (7 is its MSB), byte 1 bits 8..15 and so on
 * 								(TPS_SystemTemplate startPosition). Little endian starts at the LSB and goes up; big
 * 								endian starts at the MSB and goes down, and after bit 0 of a byte it goes on at bit 7 of the
 * 								next byte [SWS_Com_00007]
 * 	Parameters:                 - const Com_Signal_t *Copy_pSignal: where the signal is
 * 								- uint8 *Copy_pu8Pdu: the I-PDU
 * 								- uint64 Copy_u64Value: the value, its lower ComBitSize bits are used
 * 	Returns:                    - void
 * 	Preconditions:              - The generator checked that the signal fits in the I-PDU
 * 	Side effects:               Changes only the signal's bits of *Copy_pu8Pdu
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static void Com_vidPack(const Com_Signal_t *Copy_pSignal, uint8 *Copy_pu8Pdu, uint64 Copy_u64Value)
{
	uint32 Local_u32PduBit = Copy_pSignal->u32BitPosition;
	uint8 Local_u8Step;
	uint8 Local_u8ValueBit;
	uint8 Local_u8Mask;

	for (Local_u8Step = 0u; Local_u8Step < Copy_pSignal->u8BitSize; Local_u8Step++)
	{
		/*little endian walks from the value's bit 0 up, big endian from its top bit down*/
		Local_u8ValueBit = (Copy_pSignal->u8Endianness == COM_BIG_ENDIAN) ? (uint8)(Copy_pSignal->u8BitSize - 1u - Local_u8Step) : Local_u8Step;
		Local_u8Mask = (uint8)(1u << (Local_u32PduBit % COM_BITS_PER_BYTE));

		if (((Copy_u64Value >> Local_u8ValueBit) & 1u) == 1u)
		{
			Copy_pu8Pdu[Local_u32PduBit / COM_BITS_PER_BYTE] |= Local_u8Mask;
		}

		else
		{
			Copy_pu8Pdu[Local_u32PduBit / COM_BITS_PER_BYTE] &= (uint8)(~Local_u8Mask);
		}

		/*the next bit of the I-PDU*/
		if (Copy_pSignal->u8Endianness == COM_BIG_ENDIAN)
		{
			Local_u32PduBit = ((Local_u32PduBit % COM_BITS_PER_BYTE) == 0u) ? (Local_u32PduBit + COM_BITS_PER_BYTE + COM_MSB_IN_BYTE) : (Local_u32PduBit - 1u);
		}

		else
		{
			Local_u32PduBit++;
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to take a signal's bits out of an I-PDU, the same walk as
 * 								Com_vidPack [SWS_Com_00007]
 * 	Parameters:                 - const Com_Signal_t *Copy_pSignal: where the signal is
 * 								- const uint8 *Copy_pu8Pdu: the I-PDU
 * 	Returns:                    - uint64: the signal's ComBitSize bits, not sign extended
 * 	Preconditions:              - The generator checked that the signal fits in the I-PDU
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static uint64 Com_u64Unpack(const Com_Signal_t *Copy_pSignal, const uint8 *Copy_pu8Pdu)
{
	uint64 Local_u64Value = 0u;
	uint32 Local_u32PduBit = Copy_pSignal->u32BitPosition;
	uint8 Local_u8Step;
	uint8 Local_u8ValueBit;

	for (Local_u8Step = 0u; Local_u8Step < Copy_pSignal->u8BitSize; Local_u8Step++)
	{
		Local_u8ValueBit = (Copy_pSignal->u8Endianness == COM_BIG_ENDIAN) ? (uint8)(Copy_pSignal->u8BitSize - 1u - Local_u8Step) : Local_u8Step;

		if (((Copy_pu8Pdu[Local_u32PduBit / COM_BITS_PER_BYTE] >> (Local_u32PduBit % COM_BITS_PER_BYTE)) & 1u) == 1u)
		{
			Local_u64Value |= ((uint64)1u) << Local_u8ValueBit;
		}

		if (Copy_pSignal->u8Endianness == COM_BIG_ENDIAN)
		{
			Local_u32PduBit = ((Local_u32PduBit % COM_BITS_PER_BYTE) == 0u) ? (Local_u32PduBit + COM_BITS_PER_BYTE + COM_MSB_IN_BYTE) : (Local_u32PduBit - 1u);
		}

		else
		{
			Local_u32PduBit++;
		}
	}

	return Local_u64Value;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read the caller's value as the signal's ComSignalType; a negative
 * 								value keeps its two's complement bits, the sender side is already sign extended (SWS_Com_00723)
 * 	Parameters:                 - uint8 Copy_u8Type: COM_BOOLEAN .. COM_SINT64
 * 								- const void *Copy_pData: the value
 * 	Returns:                    - uint64: its bits
 * 	Preconditions:              - Copy_pData points at that type, aligned (SWS_COM, caveats of Com_SendSignal)
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static uint64 Com_u64Read(uint8 Copy_u8Type, const void *Copy_pData)
{
	uint64 Local_u64Value;

	switch (Copy_u8Type)
	{
		case COM_BOOLEAN:
		{
			Local_u64Value = (*(const boolean *)Copy_pData == TRUE) ? 1u : 0u;
			break;
		}

		case COM_UINT8:
		{
			Local_u64Value = (uint64)*(const uint8 *)Copy_pData;
			break;
		}

		case COM_UINT16:
		{
			Local_u64Value = (uint64)*(const uint16 *)Copy_pData;
			break;
		}

		case COM_UINT32:
		{
			Local_u64Value = (uint64)*(const uint32 *)Copy_pData;
			break;
		}

		case COM_SINT8:
		{
			Local_u64Value = (uint64)(sint64)*(const sint8 *)Copy_pData;
			break;
		}

		case COM_SINT16:
		{
			Local_u64Value = (uint64)(sint64)*(const sint16 *)Copy_pData;
			break;
		}

		case COM_SINT32:
		{
			Local_u64Value = (uint64)(sint64)*(const sint32 *)Copy_pData;
			break;
		}

		case COM_SINT64:
		{
			Local_u64Value = (uint64)*(const sint64 *)Copy_pData;
			break;
		}

		default:
		{
			/*COM_UINT64*/
			Local_u64Value = *(const uint64 *)Copy_pData;
			break;
		}
	}

	return Local_u64Value;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to give a received signal to the caller as its ComSignalType; a
 * 								signed signal whose top bit is set is negative and gets sign extended [SWS_Com_00008, 00674]
 * 	Parameters:                 - const Com_Signal_t *Copy_pSignal: the signal (type, size)
 * 								- uint64 Copy_u64Raw: its ComBitSize bits from the I-PDU
 * 								- void *Copy_pData: where the value goes
 * 	Returns:                    - void
 * 	Preconditions:              - Copy_pData points at that type, aligned (SWS_COM, caveats of Com_ReceiveSignal)
 * 	Side effects:               Writes *Copy_pData
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static void Com_vidWrite(const Com_Signal_t *Copy_pSignal, uint64 Copy_u64Raw, void *Copy_pData)
{
	sint64 Local_s64Value = 0;

	/*[SWS_Com_00008] a signed signal with its top bit set is negative, e.g. 10 bits 1111111101b are -3: minus the
	  inverted bits, minus 1 (no overflow, even for 64 bits)*/
	if ((Copy_pSignal->u8Type >= COM_SINT8) && (((Copy_u64Raw >> (Copy_pSignal->u8BitSize - 1u)) & 1u) == 1u))
	{
		Local_s64Value = -((sint64)((~Copy_u64Raw) & Com_u64Mask(Copy_pSignal->u8BitSize))) - 1;
	}

	else if (Copy_pSignal->u8Type >= COM_SINT8)
	{
		Local_s64Value = (sint64)Copy_u64Raw;
	}

	else
	{
		/*unsigned and boolean signals use the bits as they are*/
	}

	switch (Copy_pSignal->u8Type)
	{
		case COM_BOOLEAN:
		{
			*(boolean *)Copy_pData = (Copy_u64Raw != 0u) ? TRUE : FALSE;
			break;
		}

		case COM_UINT8:
		{
			*(uint8 *)Copy_pData = (uint8)Copy_u64Raw;
			break;
		}

		case COM_UINT16:
		{
			*(uint16 *)Copy_pData = (uint16)Copy_u64Raw;
			break;
		}

		case COM_UINT32:
		{
			*(uint32 *)Copy_pData = (uint32)Copy_u64Raw;
			break;
		}

		case COM_SINT8:
		{
			*(sint8 *)Copy_pData = (sint8)Local_s64Value;
			break;
		}

		case COM_SINT16:
		{
			*(sint16 *)Copy_pData = (sint16)Local_s64Value;
			break;
		}

		case COM_SINT32:
		{
			*(sint32 *)Copy_pData = (sint32)Local_s64Value;
			break;
		}

		case COM_SINT64:
		{
			*(sint64 *)Copy_pData = Local_s64Value;
			break;
		}

		default:
		{
			/*COM_UINT64*/
			*(uint64 *)Copy_pData = Copy_u64Raw;
			break;
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to store the completely received signals of an I-PDU and call
 * 								their COM_RX_ACK callbacks [SWS_Com_00574, 00300, 91019]; a signal cut off by a short
 * 								I-PDU keeps its old value and isn't notified
 * 	Parameters:                 - PduIdType Copy_IPdu: the ComIPduHandleId
 * 								- const uint8 *Copy_pu8Data: the received bytes
 * 								- PduLengthType Copy_Length: how many there are
 * 	Returns:                    - void
 * 	Preconditions:              - Copy_Length is at most the configured length
 * 	Side effects:               Updates the I-PDU buffer, calls the callbacks
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non for the same I-PDU
 *************************************************************************************************************/
static void Com_vidStore(PduIdType Copy_IPdu, const uint8 *Copy_pu8Data, PduLengthType Copy_Length)
{
	Com_SignalIdType Local_Signal;
	const Com_Signal_t *Local_pSignal;

	for (Local_Signal = 0u; Local_Signal < Com_Config.SignalCount; Local_Signal++)
	{
		Local_pSignal = &Com_Config.pSignals[Local_Signal];

		/*[SWS_Com_00574] only a signal whose last byte came*/
		if ((Local_pSignal->IPdu == Copy_IPdu) && (Com_u32LastByte(Local_pSignal) < (uint32)Copy_Length))
		{
			Com_vidPack(Local_pSignal, Com_Config.pIPdus[Copy_IPdu].pu8Buffer, Com_u64Unpack(Local_pSignal, Copy_pu8Data));

			/*[SWS_Com_00883, 91019] the ComUser hears of it with its own handle*/
			if (Local_pSignal->u8Callback != COM_NO_CALLBACK)
			{
				Com_Config.pCallbacks[Local_pSignal->u8Callback](Local_pSignal->CbkHandleId);
			}
		}
	}
}
