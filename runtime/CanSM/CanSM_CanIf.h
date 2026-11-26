/***************************************************************************************************
 * @file:           CanSM_CanIf.h
 * @brief:          This file contains the CanSM callbacks CanIf calls, with the SWS_CANStateManager signatures
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     05:30 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*a stand-in until the roadmap has a CanSM: CanSM.c only takes these two callbacks (X4b); the CanIf, PduR and Com tests
  define their own*/
#ifndef CANSM_CANIF_H
#define CANSM_CANIF_H


/******************* Includes *******************/

/*uint8, Can_ControllerStateType*/
#include "Can_GeneralTypes.h"


/******************* Function Prototypes *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used by CanIf to tell CanSM that a controller reached a new state
 * 								[SWS_CanSM_00396]
 * 	Parameters:                 - uint8 ControllerId: the CanIf controller
 * 								- Can_ControllerStateType ControllerMode: the state it's in now
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               The stand-in sets the channel ONLINE when the controller is STARTED
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void CanSM_ControllerModeIndication(uint8 ControllerId, Can_ControllerStateType ControllerMode);

/**************************************************************************************************************
 * 	Description:                This Function is used by CanIf to tell CanSM that a controller went bus-off [SWS_CanSM_00064]
 * 	Parameters:                 - uint8 ControllerId: the CanIf controller
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               None in the stand-in, there's no bus-off recovery yet
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void CanSM_ControllerBusOff(uint8 ControllerId);


#endif /* CANSM_CANIF_H */
