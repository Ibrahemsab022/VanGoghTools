/***************************************************************************************************
 * @file:           PduR.c
 * @brief:          This file contains the implementation of the PDU Router (PduR) of the virtual ECU
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:53 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

/*the public API, PduR_Cfg.h, the table types*/
#include "PduR.h"

/*the state values, Det instances and service ids*/
#include "PduR_Prv.h"

/*[SWS_PduR_00216] what this file provides to Com and to CanIf*/
#include "PduR_Com.h"
#include "PduR_CanIf.h"

/*the modules PduR calls: CanIf_Transmit below, Com_RxIndication/Com_TxConfirmation above*/
#include "CanIf.h"
#include "Com.h"

/*[SWS_PduR_00802]*/
#include "Det.h"


/******************* Globals *******************/

/*[SWS_PduR_00742, 00330] PDUR_UNINIT routes nothing*/
static uint8 PduR_u8State = PDUR_UNINIT;


/******************* Function Prototypes *******************/

static boolean PduR_bFails(boolean Copy_bFailed, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId);
static const PduR_Source_t *PduR_pSource(PduIdType Copy_Id, uint8 Copy_u8FromModule, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, const void *Copy_pPointer);


/******************* Implementations *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to initialize PduR [SWS_PduR_00334]: from now on it routes
 * 								(PDUR_ONLINE) [SWS_PduR_00328]
 * 	Parameters:                 - const PduR_PBConfigType *Copy_pConfig: NULL_PTR or &PduR_Config (pre-compile)
 * 	Returns:                    - void
 * 	Preconditions:              - PduR is PDUR_UNINIT [SWS_PduR_00100]
 * 	Side effects:               No side effects
 * 	Post Conditions:            PDUR_ONLINE
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void PduR_Init(const PduR_PBConfigType *Copy_pConfig)
{
	/*[SWS_PduR_00100] PduR_Init only in PDUR_UNINIT*/
	if (PduR_bFails((boolean)(PduR_u8State != PDUR_UNINIT), PDUR_INSTANCE_OWN, PDUR_SID_INIT, PDUR_E_UNINIT) == TRUE)
	{
		/*already online*/
	}

	/*[SWS_BSW_00050] there's one config set: NULL_PTR or PduR_Config*/
	else if (PduR_bFails((boolean)((Copy_pConfig != NULL_PTR) && (Copy_pConfig != &PduR_Config)), PDUR_INSTANCE_OWN, PDUR_SID_INIT, PDUR_E_INIT_FAILED) == TRUE)
	{
		/*not a config set of this PduR*/
	}

	else
	{
		/*[SWS_PduR_00645, 00308] no buffers: interface routing passes every I-PDU straight on*/
		PduR_u8State = PDUR_ONLINE;
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read the id of the routing configuration [SWS_PduR_00341,
 * 								SWS_PduR_00280]
 * 	Parameters:                 - void
 * 	Returns:                    - PduR_PBConfigIdType: PduRConfigurationId, 0 before PduR_Init
 * 	Preconditions:              - PduR_Init was called
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
PduR_PBConfigIdType PduR_GetConfigurationId(void)
{
	PduR_PBConfigIdType Local_ConfigurationId = (PduR_PBConfigIdType)0u;

	/*[SWS_PduR_00119]*/
	if (PduR_bFails((boolean)(PduR_u8State != PDUR_ONLINE), PDUR_INSTANCE_OWN, PDUR_SID_GET_CONFIGURATION_ID, PDUR_E_UNINIT) == FALSE)
	{
		Local_ConfigurationId = PduR_Config.ConfigurationId;
	}

	return Local_ConfigurationId;
}


#if (PduRVersionInfoApi == STD_ON)
/**************************************************************************************************************
 * 	Description:                This Function is used to read the version of this PduR [SWS_PduR_00338]
 * 	Parameters:                 - Std_VersionInfoType *Copy_pVersionInfo: where the version is written
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Writes *Copy_pVersionInfo
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void PduR_GetVersionInfo(Std_VersionInfoType *Copy_pVersionInfo)
{
	/*[SWS_BSW_00212] a NULL pointer is a development error*/
	if (PduR_bFails((boolean)(Copy_pVersionInfo == NULL_PTR), PDUR_INSTANCE_OWN, PDUR_SID_GET_VERSION_INFO, PDUR_E_PARAM_POINTER) == FALSE)
	{
		/*[SWS_BSW_00059] the published information of PduR.h*/
		Copy_pVersionInfo->vendorID = (uint16)PDUR_VENDOR_ID;
		Copy_pVersionInfo->moduleID = (uint16)PDUR_MODULE_ID;
		Copy_pVersionInfo->sw_major_version = (uint8)PDUR_SW_MAJOR_VERSION;
		Copy_pVersionInfo->sw_minor_version = (uint8)PDUR_SW_MINOR_VERSION;
		Copy_pVersionInfo->sw_patch_version = (uint8)PDUR_SW_PATCH_VERSION;
	}
}
#endif


/**************************************************************************************************************
 * 	Description:                This Function is used by Com to send an I-PDU [SWS_PduR_00406]: PduR passes it to its
 * 								CanIf Tx L-PDU and returns what CanIf returned [SWS_PduR_00625, SWS_PduR_00626]
 * 	Parameters:                 - PduIdType Copy_TxPduId: the PduRSourcePduHandleId of the I-PDU
 * 								- const PduInfoType *Copy_pPduInfo: data and length
 * 	Returns:                    - Std_ReturnType: CanIf_Transmit's result, E_NOT_OK on a development error
 * 	Preconditions:              - PduR_Init was called
 * 	Side effects:               Calls CanIf_Transmit
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant for different PduIds
 *************************************************************************************************************/
Std_ReturnType PduR_ComTransmit(PduIdType Copy_TxPduId, const PduInfoType *Copy_pPduInfo)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;
	const PduR_Source_t *Local_pSource = PduR_pSource(Copy_TxPduId, PDUR_MODULE_COM, PDUR_INSTANCE_COM, PDUR_SID_TRANSMIT, Copy_pPduInfo);

	if (Local_pSource != NULL_PTR)
	{
		/*[SWS_PduR_00625, 00626] 1:1 to CanIf, its result back to Com; [SWS_PduR_00745] no length check*/
		Local_u8ErrorState = CanIf_Transmit(Local_pSource->ToId, Copy_pPduInfo);
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used by CanIf to pass a received I-PDU up [SWS_PduR_00362]: PduR gives
 * 								it to its Com I-PDU [SWS_PduR_00621], without checking the length [SWS_PduR_00744]
 * 	Parameters:                 - PduIdType Copy_RxPduId: the PduRSourcePduHandleId of the I-PDU
 * 								- const PduInfoType *Copy_pPduInfo: data and length
 * 	Returns:                    - void
 * 	Preconditions:              - PduR_Init was called
 * 	Side effects:               Calls Com_RxIndication
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant for different PduIds
 *************************************************************************************************************/
void PduR_CanIfRxIndication(PduIdType Copy_RxPduId, const PduInfoType *Copy_pPduInfo)
{
	const PduR_Source_t *Local_pSource = PduR_pSource(Copy_RxPduId, PDUR_MODULE_CANIF, PDUR_INSTANCE_CANIF, PDUR_SID_RX_INDICATION, Copy_pPduInfo);

	if (Local_pSource != NULL_PTR)
	{
		/*[SWS_PduR_00621] the one upper destination, Com*/
		Com_RxIndication(Local_pSource->ToId, Copy_pPduInfo);
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used by CanIf to confirm a sent I-PDU [SWS_PduR_00365]: PduR passes the
 * 								result to the Com I-PDU that sent it [SWS_PduR_00627]
 * 	Parameters:                 - PduIdType Copy_TxPduId: the PduRDestPduHandleId of the I-PDU
 * 								- Std_ReturnType Copy_u8Result: E_OK when it was sent, E_NOT_OK when it failed
 * 	Returns:                    - void
 * 	Preconditions:              - PduR_Init was called
 * 	Side effects:               Calls Com_TxConfirmation when the destination confirms [ECUC_PduR_00339]
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant for different PduIds
 *************************************************************************************************************/
void PduR_CanIfTxConfirmation(PduIdType Copy_TxPduId, Std_ReturnType Copy_u8Result)
{
	/*[SWS_PduR_00119, 00330]*/
	if (PduR_bFails((boolean)(PduR_u8State != PDUR_ONLINE), PDUR_INSTANCE_CANIF, PDUR_SID_TX_CONFIRMATION, PDUR_E_UNINIT) == TRUE)
	{
		/*not routing*/
	}

	/*[SWS_PduR_00221]*/
	else if (PduR_bFails((boolean)(Copy_TxPduId >= PduR_Config.DestinationCount), PDUR_INSTANCE_CANIF, PDUR_SID_TX_CONFIRMATION, PDUR_E_PDU_ID_INVALID) == TRUE)
	{
		/*no such destination*/
	}

	/*[ECUC_PduR_00339] only destinations configured with a confirmation*/
	else if (PduR_Config.pDestinations[Copy_TxPduId].bConfirm == TRUE)
	{
		/*[SWS_PduR_00627] the lower layer's result, unchanged*/
		Com_TxConfirmation(PduR_Config.pDestinations[Copy_TxPduId].UpperId, Copy_u8Result);
	}

	else
	{
		/*no confirmation for this destination*/
	}
}


/******************* Helpers *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to report a failed check to Det when development error detection
 * 								is on [SWS_BSW_00042]; the check itself counts either way, so a bad call never reaches the tables
 * 	Parameters:                 - boolean Copy_bFailed: TRUE when the check failed
 * 								- uint8 Copy_u8InstanceId: the caller's module id [SWS_PduR_00824]
 * 								- uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId: what Det gets
 * 	Returns:                    - boolean: Copy_bFailed
 * 	Preconditions:              - None
 * 	Side effects:               Calls Det_ReportError (which stops the ECU, SWS_Det_00026)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static boolean PduR_bFails(boolean Copy_bFailed, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
#if (PduRDevErrorDetect == STD_ON)
	if (Copy_bFailed == TRUE)
	{
		(void)Det_ReportError((uint16)PDUR_MODULE_ID, Copy_u8InstanceId, Copy_u8ApiId, Copy_u8ErrorId);
	}
#else
	(void)Copy_u8InstanceId;
	(void)Copy_u8ApiId;
	(void)Copy_u8ErrorId;
#endif

	return Copy_bFailed;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to find the source I-PDU a call is about, after the checks every
 * 								routing service starts with: PDUR_ONLINE, a valid id from the right module, data
 * 	Parameters:                 - PduIdType Copy_Id: the PduRSourcePduHandleId the caller gave
 * 								- uint8 Copy_u8FromModule: PDUR_MODULE_COM or PDUR_MODULE_CANIF, who called
 * 								- uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId: for Det [SWS_PduR_00824]
 * 								- const void *Copy_pPointer: the PduInfoType it got
 * 	Returns:                    - const PduR_Source_t *: the source, NULL_PTR when a check failed
 * 	Preconditions:              - None
 * 	Side effects:               Reports the first failed check to Det
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static const PduR_Source_t *PduR_pSource(PduIdType Copy_Id, uint8 Copy_u8FromModule, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, const void *Copy_pPointer)
{
	const PduR_Source_t *Local_pSource = NULL_PTR;

	/*[SWS_PduR_00119, 00330]*/
	if (PduR_bFails((boolean)(PduR_u8State != PDUR_ONLINE), Copy_u8InstanceId, Copy_u8ApiId, PDUR_E_UNINIT) == TRUE)
	{
		/*not routing*/
	}

	/*[SWS_PduR_00221] an id of this table, and one the calling module sends to PduR*/
	else if (PduR_bFails((boolean)((Copy_Id >= PduR_Config.SourceCount) || (PduR_Config.pSources[Copy_Id].u8FromModule != Copy_u8FromModule)), Copy_u8InstanceId, Copy_u8ApiId, PDUR_E_PDU_ID_INVALID) == TRUE)
	{
		/*not a source of this caller*/
	}

	/*NULL pointer checking [SWS_BSW_00212]*/
	else if (PduR_bFails((boolean)(Copy_pPointer == NULL_PTR), Copy_u8InstanceId, Copy_u8ApiId, PDUR_E_PARAM_POINTER) == TRUE)
	{
		/*no PDU*/
	}

	else
	{
		Local_pSource = &PduR_Config.pSources[Copy_Id];
	}

	return Local_pSource;
}
