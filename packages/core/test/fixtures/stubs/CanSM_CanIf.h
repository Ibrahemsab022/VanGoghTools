/***************************************************************************************************
 * @file:           CanSM_CanIf.h
 * @brief:          Test-only stand-in for CanSM_CanIf.h: the CanSM callbacks CanIf calls, with the exact SWS_CANStateManager signatures
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*test-only: the roadmap has no CanSM yet; who starts the controllers and channels is decided with EcuM (X4)*/
#ifndef CANSM_CANIF_H
#define CANSM_CANIF_H


/******************* Includes *******************/

/*uint8, Can_ControllerStateType*/
#include "Can_GeneralTypes.h"


/******************* Function Prototypes *******************/

/*[SWS_CanSM_00396] the controller reached a new state*/
void CanSM_ControllerModeIndication(uint8 ControllerId, Can_ControllerStateType ControllerMode);

/*[SWS_CanSM_00064] the controller went bus-off*/
void CanSM_ControllerBusOff(uint8 ControllerId);


#endif /* CANSM_CANIF_H */
