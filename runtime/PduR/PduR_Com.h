/***************************************************************************************************
 * @file:           PduR_Com.h
 * @brief:          This file contains what PduR provides to Com
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:53 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*[SWS_PduR_00216] one header per module PduR serves; protected against multiple inclusion [SWS_BSW_00249]*/
#ifndef PDUR_COM_H
#define PDUR_COM_H


/******************* Includes *******************/

/*PduR_PBConfigType and with it ComStack_Types.h*/
#include "PduR.h"


/******************* Function Prototypes *******************/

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
Std_ReturnType PduR_ComTransmit(PduIdType Copy_TxPduId, const PduInfoType *Copy_pPduInfo);


#endif /* PDUR_COM_H */
