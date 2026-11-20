/***************************************************************************************************
 * @file:           PduR_CanIf.h
 * @brief:          This file contains what PduR provides to CanIf
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:53 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*[SWS_PduR_00216] one header per module PduR serves; protected against multiple inclusion [SWS_BSW_00249]*/
#ifndef PDUR_CANIF_H
#define PDUR_CANIF_H


/******************* Includes *******************/

/*PduIdType, PduInfoType, Std_ReturnType*/
#include "ComStack_Types.h"


/******************* Function Prototypes *******************/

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
void PduR_CanIfRxIndication(PduIdType Copy_RxPduId, const PduInfoType *Copy_pPduInfo);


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
void PduR_CanIfTxConfirmation(PduIdType Copy_TxPduId, Std_ReturnType Copy_u8Result);


#endif /* PDUR_CANIF_H */
