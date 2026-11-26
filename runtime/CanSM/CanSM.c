/***************************************************************************************************
 * @file:           CanSM.c
 * @brief:          This file contains a stand-in for the CAN State Manager: the two callbacks CanIf calls
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     05:30 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Not a CanSM yet (it isn't on the roadmap): no network modes, no ComM, no bus-off recovery. EcuM_StartupTwo starts
 * the controllers, and this file does the one CanSM step the virtual ECU needs after that: a started controller's
 * channel goes ONLINE, so its PDUs are sent and received.
 */

/******************* Includes *******************/

#include "CanSM_CanIf.h"

/*CanIf_SetPduMode, CANIF_ONLINE*/
#include "CanIf.h"


/******************* Implementations *******************/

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
void CanSM_ControllerModeIndication(uint8 ControllerId, Can_ControllerStateType ControllerMode)
{
	/*STARTED doesn't change CanIf's PDU mode on its own, CanSM sets it afterwards*/
	if (ControllerMode == CAN_CS_STARTED)
	{
		(void)CanIf_SetPduMode(ControllerId, CANIF_ONLINE);
	}

	else
	{
		/*STOPPED or SLEEP: CanIf has already taken the channel offline*/
	}
}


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
void CanSM_ControllerBusOff(uint8 ControllerId)
{
	/*the channel stays TX_OFFLINE (CanIf did that [SWS_CANIF_00866]); recovering it is real CanSM work*/
	(void)ControllerId;
}
