/***************************************************************************************************
 * @file:           CanIf_Can.h
 * @brief:          This file contains the callbacks CanIf provides to the Can driver
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*[SWS_Can_00234] what the Can driver calls; protected against multiple inclusion [SWS_BSW_00249]*/
#ifndef CANIF_CAN_H
#define CANIF_CAN_H


/******************* Includes *******************/

/*Can_HwType, Can_ControllerStateType, PduIdType, PduInfoType*/
#include "Can_GeneralTypes.h"


/******************* Function Prototypes *******************/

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
void CanIf_RxIndication(const Can_HwType *Copy_pMailbox, const PduInfoType *Copy_pPduInfo);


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
void CanIf_TxConfirmation(PduIdType Copy_TxPduId);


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
void CanIf_ControllerModeIndication(uint8 Copy_u8ControllerId, Can_ControllerStateType Copy_enuControllerMode);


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
void CanIf_ControllerBusOff(uint8 Copy_u8ControllerId);


#endif /* CANIF_CAN_H */
