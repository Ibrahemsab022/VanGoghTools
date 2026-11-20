/***************************************************************************************************
 * @file:           PduR_CanIf.h
 * @brief:          Test-only stand-in for PduR_CanIf.h: the PduR callbacks CanIf calls, with the exact SWS_PDURouter signatures, until X3b
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*test-only: declarations, no implementation. CanIf.c compiles against these, the C tests implement them as recorders*/
#ifndef PDUR_CANIF_H
#define PDUR_CANIF_H


/******************* Includes *******************/

/*PduIdType, PduInfoType, Std_ReturnType*/
#include "ComStack_Types.h"


/******************* Function Prototypes *******************/

/*[SWS_PduR_00362] PduR_<User:Lo>RxIndication for CanIf*/
void PduR_CanIfRxIndication(PduIdType RxPduId, const PduInfoType *PduInfoPtr);

/*[SWS_PduR_00365] PduR_<User:Lo>TxConfirmation for CanIf*/
void PduR_CanIfTxConfirmation(PduIdType TxPduId, Std_ReturnType result);


#endif /* PDUR_CANIF_H */
