/***************************************************************************************************
 * @file:           CanIf_Can.h
 * @brief:          Test-only stand-in for CanIf_Can.h: the CanIf callbacks the Can driver calls, with the exact SWS_CANInterface signatures, until X3
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:50 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*test-only: declarations, no implementation. Can.c compiles against these, the C tests implement them as recorders*/
#ifndef CANIF_CAN_H
#define CANIF_CAN_H


/******************* Includes *******************/

/*Can_HwType, Can_ControllerStateType, PduIdType, PduInfoType*/
#include "Can_GeneralTypes.h"


/******************* Function Prototypes *******************/

/*[SWS_CANIF_00006]*/
void CanIf_RxIndication(const Can_HwType *Mailbox, const PduInfoType *PduInfoPtr);

/*[SWS_CANIF_00007]*/
void CanIf_TxConfirmation(PduIdType CanTxPduId);

/*[SWS_CANIF_00699]*/
void CanIf_ControllerModeIndication(uint8 ControllerId, Can_ControllerStateType ControllerMode);

/*[SWS_CANIF_00218]*/
void CanIf_ControllerBusOff(uint8 ControllerId);


#endif /* CANIF_CAN_H */
