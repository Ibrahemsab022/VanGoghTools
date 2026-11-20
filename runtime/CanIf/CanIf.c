/***************************************************************************************************
 * @file:           CanIf.c
 * @brief:          This file contains the implementation of the CAN Interface (CanIf) of the virtual ECU
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

/*the public API, CanIf_Cfg.h, Can_GeneralTypes.h*/
#include "CanIf.h"

/*the state values, table sizes and service ids*/
#include "CanIf_Prv.h"

/*[SWS_CANIF_00006 - 00699] the callbacks this file implements*/
#include "CanIf_Can.h"

/*Can_Write, Can_SetControllerMode, Can_GetControllerMode, Can_GetControllerErrorState*/
#include "Can.h"

/*[SWS_CANIF_00012, 00011] the upper layer of the L-PDUs*/
#include "PduR_CanIf.h"

/*[SWS_CANIF_00711, 00724] the upper layer of the controller notifications*/
#include "CanSM_CanIf.h"

/*runtime errors always go to Det [SWS_CANIF_91007]; development errors only with CanIfDevErrorDetect*/
#include "Det.h"


/******************* Globals *******************/

/*[SWS_CANIF_00661] nothing but CanIf_Init and CanIf_GetVersionInfo works before CanIf_Init*/
static uint8 CanIf_u8State = CANIF_UNINIT;

/*per controller: its state as Can last reported it, and its PDU channel mode [SWS_CANIF_00864]*/
static Can_ControllerStateType CanIf_aenuControllerMode[CANIF_MAX_CONTROLLERS];
static CanIf_PduModeType CanIf_aenuPduMode[CANIF_MAX_CONTROLLERS];

/*per Tx L-PDU: Can took it and the confirmation hasn't come yet [SWS_CANIF_00739]*/
static boolean CanIf_abTxPending[CANIF_MAX_TX_PDUS];


/******************* Function Prototypes *******************/

static boolean CanIf_bFails(boolean Copy_bFailed, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId);
static boolean CanIf_bChecks(uint8 Copy_u8ApiId, uint8 Copy_u8ControllerId, const void *Copy_pPointer);
static void CanIf_vidRuntimeError(uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId);


/******************* Implementations *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to initialize CanIf [SWS_CANIF_00001, SWS_CANIF_00085]: every
 * 								channel starts CANIF_OFFLINE [SWS_CANIF_00864]
 * 	Parameters:                 - const CanIf_ConfigType *Copy_pConfig: NULL_PTR or &CanIf_Config (pre-compile)
 * 	Returns:                    - void
 * 	Preconditions:              - Can_Init was called, every controller is STOPPED
 * 	Side effects:               No side effects
 * 	Post Conditions:            CanIf takes requests
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void CanIf_Init(const CanIf_ConfigType *Copy_pConfig)
{
	uint8 Local_u8Index;

	/*[SWS_BSW_00050] there's one config set, NULL_PTR or CanIf_Config, and it has to fit CanIf's tables*/
	if (CanIf_bFails((boolean)(((Copy_pConfig != NULL_PTR) && (Copy_pConfig != &CanIf_Config)) || (CanIf_Config.u8ControllerCount > CANIF_MAX_CONTROLLERS)
		|| (CanIf_Config.TxPduCount > CANIF_MAX_TX_PDUS)), CANIF_SID_INIT, CANIF_E_INIT_FAILED) == FALSE)
	{
		/*[SWS_CANIF_00085, SWS_CANIF_00864] Can_Init left every controller STOPPED; every channel OFFLINE*/
		for (Local_u8Index = 0u; Local_u8Index < CANIF_MAX_CONTROLLERS; Local_u8Index++)
		{
			CanIf_aenuControllerMode[Local_u8Index] = CAN_CS_STOPPED;
			CanIf_aenuPduMode[Local_u8Index] = CANIF_OFFLINE;
		}

		for (Local_u8Index = 0u; Local_u8Index < CANIF_MAX_TX_PDUS; Local_u8Index++)
		{
			CanIf_abTxPending[Local_u8Index] = FALSE;
		}

		CanIf_u8State = CANIF_INIT;
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to request a controller state transition through Can
 * 								[SWS_CANIF_00003, SWS_CANIF_00308]; SLEEP sets the channel OFFLINE, STOPPED TX_OFFLINE
 * 	Parameters:                 - uint8 Copy_u8ControllerId: the CanIf controller
 * 								- Can_ControllerStateType Copy_enuControllerMode: STARTED, STOPPED or SLEEP
 * 	Returns:                    - Std_ReturnType: what Can_SetControllerMode returned, E_NOT_OK on a development error
 * 	Preconditions:              - CanIf_Init was called
 * 	Side effects:               Can_MainFunction_Mode later reports the new state
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Asynch.
 * 	Reentrant/NonReentrant:     Reentrant (not for the same controller)
 *************************************************************************************************************/
Std_ReturnType CanIf_SetControllerMode(uint8 Copy_u8ControllerId, Can_ControllerStateType Copy_enuControllerMode)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;

	/*[SWS_CANIF_00661, 00311]*/
	if (CanIf_bChecks(CANIF_SID_SET_CONTROLLER_MODE, Copy_u8ControllerId, &Local_u8ErrorState) == FALSE)
	{
		/*not initialized, or no such controller*/
	}

	/*[SWS_CANIF_00774] only STARTED, SLEEP or STOPPED can be requested*/
	else if (CanIf_bFails((boolean)((Copy_enuControllerMode != CAN_CS_STARTED) && (Copy_enuControllerMode != CAN_CS_STOPPED) && (Copy_enuControllerMode != CAN_CS_SLEEP)),
		CANIF_SID_SET_CONTROLLER_MODE, CANIF_E_PARAM_CTRLMODE) == TRUE)
	{
		/*not a state to ask for*/
	}

	else
	{
		/*[SWS_CANIF_00308] one Can driver, the CanIf controller id is the Can controller id (CanIf_Cfg.c is generated that way)*/
		Local_u8ErrorState = Can_SetControllerMode(Copy_u8ControllerId, Copy_enuControllerMode);

		/*[SWS_CANIF_00865] SLEEP: nothing goes in or out; [SWS_CANIF_00866] STOPPED: receive only*/
		if (Copy_enuControllerMode == CAN_CS_SLEEP)
		{
			CanIf_aenuPduMode[Copy_u8ControllerId] = CANIF_OFFLINE;
		}

		else if (Copy_enuControllerMode == CAN_CS_STOPPED)
		{
			CanIf_aenuPduMode[Copy_u8ControllerId] = CANIF_TX_OFFLINE;
		}

		else
		{
			/*STARTED doesn't change the PDU mode: CanSM sets it to ONLINE afterwards*/
		}
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read a controller's state from Can [SWS_CANIF_00229]
 * 	Parameters:                 - uint8 Copy_u8ControllerId: the CanIf controller
 * 								- Can_ControllerStateType *Copy_penuControllerMode: where the state is written
 * 	Returns:                    - Std_ReturnType: E_OK, E_NOT_OK on a development error
 * 	Preconditions:              - CanIf_Init was called
 * 	Side effects:               Writes *Copy_penuControllerMode
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType CanIf_GetControllerMode(uint8 Copy_u8ControllerId, Can_ControllerStateType *Copy_penuControllerMode)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;

	/*[SWS_CANIF_00661, 00313, 00656]*/
	if (CanIf_bChecks(CANIF_SID_GET_CONTROLLER_MODE, Copy_u8ControllerId, Copy_penuControllerMode) == TRUE)
	{
		Local_u8ErrorState = Can_GetControllerMode(Copy_u8ControllerId, Copy_penuControllerMode);
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read a controller's error state from Can [SWS_CANIF_91001]
 * 	Parameters:                 - uint8 Copy_u8ControllerId: the CanIf controller
 * 								- Can_ErrorStateType *Copy_penuErrorState: where the state is written
 * 	Returns:                    - Std_ReturnType: E_OK, E_NOT_OK on a development error
 * 	Preconditions:              - CanIf_Init was called
 * 	Side effects:               Writes *Copy_penuErrorState
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType CanIf_GetControllerErrorState(uint8 Copy_u8ControllerId, Can_ErrorStateType *Copy_penuErrorState)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;

	/*[SWS_CANIF_00661, 00898, 00899]*/
	if (CanIf_bChecks(CANIF_SID_GET_ERROR_STATE, Copy_u8ControllerId, Copy_penuErrorState) == TRUE)
	{
		Local_u8ErrorState = Can_GetControllerErrorState(Copy_u8ControllerId, Copy_penuErrorState);
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to send an L-PDU through Can [SWS_CANIF_00005, SWS_CANIF_00318]
 * 	Parameters:                 - PduIdType Copy_TxPduId: the CanIfTxPduId
 * 								- const PduInfoType *Copy_pPduInfo: data and length
 * 	Returns:                    - Std_ReturnType: E_OK when Can took it, E_NOT_OK when the channel isn't ONLINE, the
 * 								  controller isn't STARTED, the length is wrong or Can is busy (no Tx buffering)
 * 	Preconditions:              - CanIf_Init was called
 * 	Side effects:               Calls Can_Write; PduR_CanIfTxConfirmation follows
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
Std_ReturnType CanIf_Transmit(PduIdType Copy_TxPduId, const PduInfoType *Copy_pPduInfo)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;
	const CanIf_TxPdu_t *Local_pPdu = NULL_PTR;
	Can_PduType Local_stCanPdu;

	/*[SWS_CANIF_00661]*/
	if (CanIf_bFails((boolean)(CanIf_u8State != CANIF_INIT), CANIF_SID_TRANSMIT, CANIF_E_UNINIT) == TRUE)
	{
		/*not initialized*/
	}

	/*[SWS_CANIF_00319]*/
	else if (CanIf_bFails((boolean)(Copy_TxPduId >= CanIf_Config.TxPduCount), CANIF_SID_TRANSMIT, CANIF_E_INVALID_TXPDUID) == TRUE)
	{
		/*no such Tx L-PDU*/
	}

	/*[SWS_CANIF_00320, 00882] there's no trigger transmit, so the data has to be there*/
	else if (CanIf_bFails((boolean)((Copy_pPduInfo == NULL_PTR) || (Copy_pPduInfo->SduDataPtr == NULL_PTR)), CANIF_SID_TRANSMIT, CANIF_E_PARAM_POINTER) == TRUE)
	{
		/*nothing to send*/
	}

	else
	{
		Local_pPdu = &CanIf_Config.pTxPdus[Copy_TxPduId];

		/*[SWS_CANIF_00382] an OFFLINE channel: a runtime error*/
		if (CanIf_aenuPduMode[Local_pPdu->u8ControllerId] == CANIF_OFFLINE)
		{
			CanIf_vidRuntimeError(CANIF_SID_TRANSMIT, CANIF_E_STOPPED);
		}

		/*[SWS_CANIF_00317, 00677, 00489] a controller that isn't STARTED, or a channel that only receives*/
		else if ((CanIf_aenuControllerMode[Local_pPdu->u8ControllerId] != CAN_CS_STARTED) || (CanIf_aenuPduMode[Local_pPdu->u8ControllerId] != CANIF_ONLINE))
		{
			/*refused, E_NOT_OK*/
		}

		/*[SWS_CANIF_00893] more than a classic CAN frame holds*/
		else if (Copy_pPduInfo->SduLength > CANIF_MAX_DATA_LENGTH)
		{
			CanIf_vidRuntimeError(CANIF_SID_TRANSMIT, CANIF_E_DATA_LENGTH_MISMATCH);
		}

		/*[SWS_CANIF_00900] longer than the Pdu and no truncation*/
		else if ((Copy_pPduInfo->SduLength > Local_pPdu->Length) && (Local_pPdu->bTruncate == FALSE))
		{
			CanIf_vidRuntimeError(CANIF_SID_TRANSMIT, CANIF_E_TXPDU_LENGTH_EXCEEDED);
		}

		else
		{
			/*[SWS_CANIF_00318] the CanIfTxPduId comes back in CanIf_TxConfirmation; [SWS_CANIF_00894] cut to the Pdu's length*/
			Local_stCanPdu.swPduHandle = Copy_TxPduId;
			Local_stCanPdu.length = (uint8)((Copy_pPduInfo->SduLength > Local_pPdu->Length) ? Local_pPdu->Length : Copy_pPduInfo->SduLength);
			Local_stCanPdu.sdu = Copy_pPduInfo->SduDataPtr;

			/*[SWS_CANIF_00243] the extended flag in the most significant bit, classic CAN only*/
			Local_stCanPdu.id = Local_pPdu->u32CanId | ((Local_pPdu->bExtended == TRUE) ? CAN_ID_EXTENDED_FLAG : 0uL);

			/*[SWS_CANIF_00162] E_OK when Can took it; CAN_BUSY is E_NOT_OK, there's no Tx buffering*/
			if (Can_Write(Local_pPdu->u16Hth, &Local_stCanPdu) == E_OK)
			{
				CanIf_abTxPending[Copy_TxPduId] = TRUE;
				Local_u8ErrorState = E_OK;
			}
		}
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to switch a channel's PDU mode [SWS_CANIF_00008]
 * 	Parameters:                 - uint8 Copy_u8ControllerId: the CanIf controller
 * 								- CanIf_PduModeType Copy_enuPduMode: CANIF_OFFLINE, CANIF_TX_OFFLINE or CANIF_ONLINE
 * 	Returns:                    - Std_ReturnType: E_OK, E_NOT_OK when the controller isn't STARTED [SWS_CANIF_00874] or
 * 								  on a development error
 * 	Preconditions:              - CanIf_Init was called
 * 	Side effects:               Changes what Transmit, the confirmations and the indications let through
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType CanIf_SetPduMode(uint8 Copy_u8ControllerId, CanIf_PduModeType Copy_enuPduMode)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;

	/*[SWS_CANIF_00661, 00341]*/
	if (CanIf_bChecks(CANIF_SID_SET_PDU_MODE, Copy_u8ControllerId, &Local_u8ErrorState) == FALSE)
	{
		/*not initialized, or no such controller*/
	}

	/*[SWS_CANIF_00860] TX_OFFLINE_ACTIVE needs CanIfTxOfflineActiveSupport, which this CanIf doesn't have*/
	else if (CanIf_bFails((boolean)((Copy_enuPduMode != CANIF_OFFLINE) && (Copy_enuPduMode != CANIF_TX_OFFLINE) && (Copy_enuPduMode != CANIF_ONLINE)),
		CANIF_SID_SET_PDU_MODE, CANIF_E_PARAM_PDU_MODE) == TRUE)
	{
		/*not a mode of this CanIf*/
	}

	/*[SWS_CANIF_00874] only on a STARTED controller*/
	else if (CanIf_aenuControllerMode[Copy_u8ControllerId] != CAN_CS_STARTED)
	{
		/*refused, E_NOT_OK*/
	}

	else
	{
		/*[SWS_CANIF_00073, 00489, 00075] what each mode lets through is checked where the L-PDUs pass*/
		CanIf_aenuPduMode[Copy_u8ControllerId] = Copy_enuPduMode;
		Local_u8ErrorState = E_OK;
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read a channel's PDU mode [SWS_CANIF_00009]
 * 	Parameters:                 - uint8 Copy_u8ControllerId: the CanIf controller
 * 								- CanIf_PduModeType *Copy_penuPduMode: where the mode is written
 * 	Returns:                    - Std_ReturnType: E_OK, E_NOT_OK on a development error
 * 	Preconditions:              - CanIf_Init was called
 * 	Side effects:               Writes *Copy_penuPduMode
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
Std_ReturnType CanIf_GetPduMode(uint8 Copy_u8ControllerId, CanIf_PduModeType *Copy_penuPduMode)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;

	/*[SWS_CANIF_00661, 00346, 00657]*/
	if (CanIf_bChecks(CANIF_SID_GET_PDU_MODE, Copy_u8ControllerId, Copy_penuPduMode) == TRUE)
	{
		*Copy_penuPduMode = CanIf_aenuPduMode[Copy_u8ControllerId];
		Local_u8ErrorState = E_OK;
	}

	return Local_u8ErrorState;
}


#if (CanIfVersionInfoApi == STD_ON)
/**************************************************************************************************************
 * 	Description:                This Function is used to read the version of this CanIf [SWS_CANIF_00158]
 * 	Parameters:                 - Std_VersionInfoType *Copy_pVersionInfo: where the version is written
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Writes *Copy_pVersionInfo
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void CanIf_GetVersionInfo(Std_VersionInfoType *Copy_pVersionInfo)
{
	/*[SWS_BSW_00212] a NULL pointer is a development error*/
	if (CanIf_bFails((boolean)(Copy_pVersionInfo == NULL_PTR), CANIF_SID_GET_VERSION_INFO, CANIF_E_PARAM_POINTER) == FALSE)
	{
		/*[SWS_BSW_00059] the published information of CanIf.h*/
		Copy_pVersionInfo->vendorID = (uint16)CANIF_VENDOR_ID;
		Copy_pVersionInfo->moduleID = (uint16)CANIF_MODULE_ID;
		Copy_pVersionInfo->sw_major_version = (uint8)CANIF_SW_MAJOR_VERSION;
		Copy_pVersionInfo->sw_minor_version = (uint8)CANIF_SW_MINOR_VERSION;
		Copy_pVersionInfo->sw_patch_version = (uint8)CANIF_SW_PATCH_VERSION;
	}
}
#endif


/******************* Callbacks for Can *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used by Can to report a received L-PDU [SWS_CANIF_00006]: CanIf finds
 * 								its Rx L-PDU, checks the length and passes it to PduR
 * 	Parameters:                 - const Can_HwType *Copy_pMailbox: CAN id, HRH and controller of the frame
 * 								- const PduInfoType *Copy_pPduInfo: its data and length
 * 	Returns:                    - void
 * 	Preconditions:              - CanIf_Init was called, otherwise nothing happens [SWS_CANIF_00421]
 * 	Side effects:               Calls PduR_CanIfRxIndication
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void CanIf_RxIndication(const Can_HwType *Copy_pMailbox, const PduInfoType *Copy_pPduInfo)
{
	const CanIf_RxPdu_t *Local_pPdu = NULL_PTR;
	PduIdType Local_Index;
	boolean Local_bHrhKnown = FALSE;
	boolean Local_bExtended;
	uint32 Local_u32CanId;

	/*[SWS_CANIF_00421] nothing before CanIf_Init; [SWS_CANIF_00419]*/
	if (CanIf_u8State != CANIF_INIT)
	{
		/*not initialized*/
	}

	else if (CanIf_bFails((boolean)((Copy_pMailbox == NULL_PTR) || (Copy_pPduInfo == NULL_PTR)), CANIF_SID_RX_INDICATION, CANIF_E_PARAM_POINTER) == TRUE)
	{
		/*nothing to look at*/
	}

	/*[SWS_CANIF_00417] only the extended and FD flags may sit above the 29 id bits*/
	else if (CanIf_bFails((boolean)((Copy_pMailbox->CanId & ~(CANIF_ID_FLAGS_MASK | CANIF_ID_BITS_MASK)) != 0uL), CANIF_SID_RX_INDICATION, CANIF_E_PARAM_CANID) == TRUE)
	{
		/*not a CAN id*/
	}

	else
	{
		Local_bExtended = ((Copy_pMailbox->CanId & CAN_ID_EXTENDED_FLAG) != 0uL) ? TRUE : FALSE;
		Local_u32CanId = Copy_pMailbox->CanId & CANIF_ID_BITS_MASK;

		/*[SWS_CANIF_00389] the software filter: the Rx L-PDU of this HRH with this id (a plain linear search)*/
		for (Local_Index = 0u; (Local_Index < CanIf_Config.RxPduCount) && (Local_pPdu == NULL_PTR); Local_Index++)
		{
			if (CanIf_Config.pRxPdus[Local_Index].u16Hrh == Copy_pMailbox->Hoh)
			{
				Local_bHrhKnown = TRUE;

				if ((CanIf_Config.pRxPdus[Local_Index].u32CanId == Local_u32CanId) && (CanIf_Config.pRxPdus[Local_Index].bExtended == Local_bExtended))
				{
					Local_pPdu = &CanIf_Config.pRxPdus[Local_Index];
				}
			}
		}

		/*[SWS_CANIF_00416] an HRH no Rx L-PDU uses*/
		if (CanIf_bFails((boolean)(Local_bHrhKnown == FALSE), CANIF_SID_RX_INDICATION, CANIF_E_PARAM_HOH) == TRUE)
		{
			/*not one of ours*/
		}

		else if (Local_pPdu == NULL_PTR)
		{
			/*[SWS_CANIF_00389] the software filter rejected it*/
		}

		/*[SWS_CANIF_00073] an OFFLINE channel passes nothing up*/
		else if (CanIf_aenuPduMode[Local_pPdu->u8ControllerId] == CANIF_OFFLINE)
		{
			/*dropped*/
		}

		/*[SWS_CANIF_00390, 00902, 00026, 00168] the data length check, when on globally and for this L-PDU*/
		else if ((CanIfPrivateDataLengthCheck == STD_ON) && (Local_pPdu->bLengthCheck == TRUE) && (Copy_pPduInfo->SduLength < Local_pPdu->Length))
		{
			CanIf_vidRuntimeError(CANIF_SID_RX_INDICATION, CANIF_E_INVALID_DATA_LENGTH);
		}

		else
		{
			/*[SWS_CANIF_00135, 00829] PduR gets it with the received length*/
			PduR_CanIfRxIndication(Local_pPdu->UpperId, Copy_pPduInfo);
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used by Can to confirm a sent L-PDU [SWS_CANIF_00007]
 * 	Parameters:                 - PduIdType Copy_TxPduId: the CanIfTxPduId Can got in Can_Write
 * 	Returns:                    - void
 * 	Preconditions:              - CanIf_Init was called, otherwise nothing happens [SWS_CANIF_00412]
 * 	Side effects:               Calls PduR_CanIfTxConfirmation
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void CanIf_TxConfirmation(PduIdType Copy_TxPduId)
{
	const CanIf_TxPdu_t *Local_pPdu;

	/*[SWS_CANIF_00412] nothing before CanIf_Init*/
	if (CanIf_u8State != CANIF_INIT)
	{
		/*not initialized*/
	}

	/*[SWS_CANIF_00410]*/
	else if (CanIf_bFails((boolean)(Copy_TxPduId >= CanIf_Config.TxPduCount), CANIF_SID_TX_CONFIRMATION, CANIF_E_PARAM_LPDU) == TRUE)
	{
		/*no such Tx L-PDU*/
	}

	else
	{
		Local_pPdu = &CanIf_Config.pTxPdus[Copy_TxPduId];
		CanIf_abTxPending[Copy_TxPduId] = FALSE;

		/*[SWS_CANIF_00383] PduR hears it, unless the channel stopped sending meanwhile [SWS_CANIF_00489, 00073]*/
		if (CanIf_aenuPduMode[Local_pPdu->u8ControllerId] == CANIF_ONLINE)
		{
			PduR_CanIfTxConfirmation(Local_pPdu->UpperId, E_OK);
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used by Can to report a finished controller state transition
 * 								[SWS_CANIF_00699]
 * 	Parameters:                 - uint8 Copy_u8ControllerId: the controller
 * 								- Can_ControllerStateType Copy_enuControllerMode: its new state
 * 	Returns:                    - void
 * 	Preconditions:              - CanIf_Init was called, otherwise nothing happens [SWS_CANIF_00702]
 * 	Side effects:               Calls CanSM_ControllerModeIndication
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void CanIf_ControllerModeIndication(uint8 Copy_u8ControllerId, Can_ControllerStateType Copy_enuControllerMode)
{
	PduIdType Local_Index;

	/*[SWS_CANIF_00702] nothing before CanIf_Init; [SWS_CANIF_00700]*/
	if (CanIf_u8State != CANIF_INIT)
	{
		/*not initialized*/
	}

	else if (CanIf_bFails((boolean)(Copy_u8ControllerId >= CanIf_Config.u8ControllerCount), CANIF_SID_CONTROLLER_MODE_IND, CANIF_E_PARAM_CONTROLLERID) == TRUE)
	{
		/*no such controller*/
	}

	else
	{
		CanIf_aenuControllerMode[Copy_u8ControllerId] = Copy_enuControllerMode;

		/*[SWS_CANIF_00739] STOPPED: every confirmation still outstanding on this controller failed*/
		if (Copy_enuControllerMode == CAN_CS_STOPPED)
		{
			for (Local_Index = 0u; Local_Index < CanIf_Config.TxPduCount; Local_Index++)
			{
				if ((CanIf_abTxPending[Local_Index] == TRUE) && (CanIf_Config.pTxPdus[Local_Index].u8ControllerId == Copy_u8ControllerId))
				{
					CanIf_abTxPending[Local_Index] = FALSE;
					PduR_CanIfTxConfirmation(CanIf_Config.pTxPdus[Local_Index].UpperId, E_NOT_OK);
				}
			}
		}

		/*[SWS_CANIF_00711]*/
		CanSM_ControllerModeIndication(Copy_u8ControllerId, Copy_enuControllerMode);
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used by Can to report a bus-off [SWS_CANIF_00218]
 * 	Parameters:                 - uint8 Copy_u8ControllerId: the controller
 * 	Returns:                    - void
 * 	Preconditions:              - CanIf_Init was called, otherwise nothing happens [SWS_CANIF_00431]
 * 	Side effects:               The channel goes TX_OFFLINE, CanSM_ControllerBusOff is called
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void CanIf_ControllerBusOff(uint8 Copy_u8ControllerId)
{
	/*[SWS_CANIF_00431] nothing before CanIf_Init; [SWS_CANIF_00429]*/
	if (CanIf_u8State != CANIF_INIT)
	{
		/*not initialized*/
	}

	else if (CanIf_bFails((boolean)(Copy_u8ControllerId >= CanIf_Config.u8ControllerCount), CANIF_SID_CONTROLLER_BUS_OFF, CANIF_E_PARAM_CONTROLLERID) == TRUE)
	{
		/*no such controller*/
	}

	else
	{
		/*[SWS_CANIF_00866] receive only, [SWS_CANIF_00724] CanSM decides what's next*/
		CanIf_aenuPduMode[Copy_u8ControllerId] = CANIF_TX_OFFLINE;
		CanSM_ControllerBusOff(Copy_u8ControllerId);
	}
}


/******************* Helpers *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to report a failed check to Det when development error detection
 * 								is on [SWS_BSW_00042]; the check itself counts either way, so a bad call never reaches the tables
 * 	Parameters:                 - boolean Copy_bFailed: TRUE when the check failed
 * 								- uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId: what Det gets
 * 	Returns:                    - boolean: Copy_bFailed
 * 	Preconditions:              - None
 * 	Side effects:               Calls Det_ReportError (which stops the ECU, SWS_Det_00026)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static boolean CanIf_bFails(boolean Copy_bFailed, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
#if (CanIfDevErrorDetect == STD_ON)
	if (Copy_bFailed == TRUE)
	{
		(void)Det_ReportError((uint16)CANIF_MODULE_ID, (uint8)0u, Copy_u8ApiId, Copy_u8ErrorId);
	}
#else
	(void)Copy_u8ApiId;
	(void)Copy_u8ErrorId;
#endif

	return Copy_bFailed;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to run the checks every controller service starts with:
 * 								initialized [SWS_CANIF_00661], a known controller, a pointer that isn't NULL
 * 	Parameters:                 - uint8 Copy_u8ApiId: the service, for Det
 * 								- uint8 Copy_u8ControllerId: the controller it got
 * 								- const void *Copy_pPointer: the pointer it got (a local's address when it has none)
 * 	Returns:                    - boolean: TRUE when the service can go on
 * 	Preconditions:              - None
 * 	Side effects:               Reports the first failed check to Det
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static boolean CanIf_bChecks(uint8 Copy_u8ApiId, uint8 Copy_u8ControllerId, const void *Copy_pPointer)
{
	boolean Local_bPassed = FALSE;

	if (CanIf_bFails((boolean)(CanIf_u8State != CANIF_INIT), Copy_u8ApiId, CANIF_E_UNINIT) == TRUE)
	{
		/*not initialized*/
	}

	else if (CanIf_bFails((boolean)(Copy_u8ControllerId >= CanIf_Config.u8ControllerCount), Copy_u8ApiId, CANIF_E_PARAM_CONTROLLERID) == TRUE)
	{
		/*no such controller*/
	}

	else if (CanIf_bFails((boolean)(Copy_pPointer == NULL_PTR), Copy_u8ApiId, CANIF_E_PARAM_POINTER) == TRUE)
	{
		/*nowhere to write*/
	}

	else
	{
		Local_bPassed = TRUE;
	}

	return Local_bPassed;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to report a runtime error [SWS_CANIF_91007]; Det_ReportRuntimeError
 * 								returns, so the service goes on and returns E_NOT_OK
 * 	Parameters:                 - uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId: what Det gets
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Calls Det_ReportRuntimeError
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static void CanIf_vidRuntimeError(uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	(void)Det_ReportRuntimeError((uint16)CANIF_MODULE_ID, (uint8)0u, Copy_u8ApiId, Copy_u8ErrorId);
}
