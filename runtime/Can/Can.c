/***************************************************************************************************
 * @file:           Can.c
 * @brief:          This file contains the implementation of the Can driver of the virtual ECU (classic CAN on the virtual bus)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:50 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * The "hardware" is the virtual bus (runtime/VCan): Can_Write puts a frame on it, Can_MainFunction_Read takes the frames
 * the other ECUs sent. Everything is polled, the virtual ECU has no interrupts. All controllers of one ECU share one bus
 * connection, so two controllers of the same ECU don't hear each other.
 */

/******************* Includes *******************/

/*the public API, Can_Cfg.h, Can_GeneralTypes.h*/
#include "Can.h"

/*the state values, table sizes and service ids*/
#include "Can_Prv.h"

/*[SWS_Can_00234] the CanIf callbacks: CanIf_RxIndication, CanIf_TxConfirmation, CanIf_ControllerModeIndication*/
#include "CanIf_Can.h"

/*the virtual CAN bus*/
#include "VCan.h"

/*[SWS_BSW_00042] Det only with development error detection on*/
#if (CanDevErrorDetect == STD_ON)
#include "Det.h"
#endif


/******************* Globals *******************/

/*[SWS_Can_00103] CAN_UNINIT after power-up*/
static uint8 Can_u8DriverState = CAN_DRIVER_UNINIT;

/*the state of each controller, and whether CanIf still has to hear about its last transition [SWS_Can_00373]*/
static Can_ControllerStateType Can_aenuControllerState[CAN_MAX_CONTROLLERS];
static boolean Can_abModeChanged[CAN_MAX_CONTROLLERS];

/*per transmit object: a frame went out and waits for Can_MainFunction_Write to confirm it, with its CanIf handle*/
static boolean Can_abTxPending[CAN_MAX_HARDWARE_OBJECTS];
static PduIdType Can_aTxPduHandle[CAN_MAX_HARDWARE_OBJECTS];

/*the connection to the virtual bus, open while CAN_READY*/
static VCan_Bus_t Can_stBus;


/******************* Function Prototypes *******************/

static boolean Can_bFails(boolean Copy_bFailed, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId);
static void Can_vidReceive(const VCan_Frame_t *Copy_pFrame);


/******************* Implementations *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to initialize the driver and put every controller in STOPPED
 * 								[SWS_Can_00223, SWS_Can_00259]; it joins the virtual bus
 * 	Parameters:                 - const Can_ConfigType *Copy_pConfig: the config set; the configuration is pre-compile, so
 * 								  NULL_PTR and &Can_Config both select Can_Config
 * 	Returns:                    - void
 * 	Preconditions:              - The driver is in CAN_UNINIT [SWS_Can_00174]
 * 	Side effects:               Opens the bus connection
 * 	Post Conditions:            CAN_READY, every controller STOPPED [SWS_Can_00246]
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Can_Init(const Can_ConfigType *Copy_pConfig)
{
	uint16 Local_u16Index;

	/*[SWS_Can_00174, SWS_Can_00408] only from CAN_UNINIT*/
	if (Can_bFails((boolean)(Can_u8DriverState != CAN_DRIVER_UNINIT), CAN_SID_INIT, CAN_E_TRANSITION) == TRUE)
	{
		/*already initialized*/
	}

	/*[SWS_BSW_00050] there's one config set: NULL_PTR or Can_Config, and it has to fit the driver's tables*/
	else if (Can_bFails((boolean)(((Copy_pConfig != NULL_PTR) && (Copy_pConfig != &Can_Config))
		|| (Can_Config.u8ControllerCount > CAN_MAX_CONTROLLERS) || (Can_Config.u16HardwareObjectCount > CAN_MAX_HARDWARE_OBJECTS)), CAN_SID_INIT, CAN_E_INIT_FAILED) == TRUE)
	{
		/*not a config set of this driver*/
	}

	/*no bus, no driver: reported as a failed initialization, the driver stays in CAN_UNINIT*/
	else if (Can_bFails((boolean)(VCan_Open(&Can_stBus) != E_OK), CAN_SID_INIT, CAN_E_INIT_FAILED) == TRUE)
	{
		/*VGT_VCAN_BUS isn't a port, or the host has no multicast*/
	}

	else
	{
		/*[SWS_Can_00250, SWS_Can_00259] every controller STOPPED, nothing pending*/
		for (Local_u16Index = 0u; Local_u16Index < CAN_MAX_CONTROLLERS; Local_u16Index++)
		{
			Can_aenuControllerState[Local_u16Index] = CAN_CS_STOPPED;
			Can_abModeChanged[Local_u16Index] = FALSE;
		}

		for (Local_u16Index = 0u; Local_u16Index < CAN_MAX_HARDWARE_OBJECTS; Local_u16Index++)
		{
			Can_abTxPending[Local_u16Index] = FALSE;
			Can_aTxPduHandle[Local_u16Index] = (PduIdType)0u;
		}

		/*[SWS_Can_00246] CAN_READY once the controllers are set up*/
		Can_u8DriverState = CAN_DRIVER_READY;
	}
}


#if (CanVersionInfoApi == STD_ON)
/**************************************************************************************************************
 * 	Description:                This Function is used to read the version of this Can driver [SWS_Can_00224]
 * 	Parameters:                 - Std_VersionInfoType *Copy_pVersionInfo: where the version is written
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Writes *Copy_pVersionInfo
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void Can_GetVersionInfo(Std_VersionInfoType *Copy_pVersionInfo)
{
	/*[SWS_Can_00177]*/
	if (Can_bFails((boolean)(Copy_pVersionInfo == NULL_PTR), CAN_SID_GET_VERSION_INFO, CAN_E_PARAM_POINTER) == FALSE)
	{
		/*[SWS_BSW_00059] the published information of Can.h*/
		Copy_pVersionInfo->vendorID = (uint16)CAN_VENDOR_ID;
		Copy_pVersionInfo->moduleID = (uint16)CAN_MODULE_ID;
		Copy_pVersionInfo->sw_major_version = (uint8)CAN_SW_MAJOR_VERSION;
		Copy_pVersionInfo->sw_minor_version = (uint8)CAN_SW_MINOR_VERSION;
		Copy_pVersionInfo->sw_patch_version = (uint8)CAN_SW_PATCH_VERSION;
	}
}
#endif


/**************************************************************************************************************
 * 	Description:                This Function is used to de-initialize the driver [SWS_Can_91002]
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - CAN_READY, no controller STARTED [SWS_Can_91011, SWS_Can_91012]
 * 	Side effects:               Leaves the virtual bus
 * 	Post Conditions:            CAN_UNINIT, every controller UNINIT [SWS_Can_91009, SWS_Can_91010]
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Can_DeInit(void)
{
	uint8 Local_u8Controller;
	boolean Local_bAnyStarted = FALSE;

	for (Local_u8Controller = 0u; Local_u8Controller < Can_Config.u8ControllerCount; Local_u8Controller++)
	{
		Local_bAnyStarted = (Can_aenuControllerState[Local_u8Controller] == CAN_CS_STARTED) ? TRUE : Local_bAnyStarted;
	}

	/*[SWS_Can_91011] only from CAN_READY*/
	if (Can_bFails((boolean)(Can_u8DriverState != CAN_DRIVER_READY), CAN_SID_DEINIT, CAN_E_TRANSITION) == TRUE)
	{
		/*not initialized*/
	}

	/*[SWS_Can_91012] the caller stops every controller first*/
	else if (Can_bFails(Local_bAnyStarted, CAN_SID_DEINIT, CAN_E_TRANSITION) == TRUE)
	{
		/*a controller is still on the bus*/
	}

	else
	{
		/*[SWS_Can_91009] the driver state first, then the controllers [SWS_Can_91010]*/
		Can_u8DriverState = CAN_DRIVER_UNINIT;

		for (Local_u8Controller = 0u; Local_u8Controller < CAN_MAX_CONTROLLERS; Local_u8Controller++)
		{
			Can_aenuControllerState[Local_u8Controller] = CAN_CS_UNINIT;
			Can_abModeChanged[Local_u8Controller] = FALSE;
		}

		VCan_Close(&Can_stBus);
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to request a controller state transition [SWS_Can_00230]; the
 * 								new state is reported by Can_MainFunction_Mode through CanIf_ControllerModeIndication
 * 	Parameters:                 - uint8 Copy_u8Controller: the controller (CanControllerId)
 * 								- Can_ControllerStateType Copy_enuTransition: CAN_CS_STARTED, CAN_CS_STOPPED or CAN_CS_SLEEP
 * 	Returns:                    - Std_ReturnType: E_OK when accepted, E_NOT_OK on a development error
 * 	Preconditions:              - CAN_READY
 * 	Side effects:               STOPPED drops a frame still waiting for its confirmation [SWS_Can_00282]
 * 	Post Conditions:            The controller is in the new state
 * 	Synch/Asynch:               Asynch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType Can_SetControllerMode(uint8 Copy_u8Controller, Can_ControllerStateType Copy_enuTransition)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;
	Can_ControllerStateType Local_enuNow = CAN_CS_UNINIT;
	boolean Local_bValid = FALSE;
	uint16 Local_u16Hoh;

	/*[SWS_Can_00198]*/
	if (Can_bFails((boolean)(Can_u8DriverState != CAN_DRIVER_READY), CAN_SID_SET_CONTROLLER_MODE, CAN_E_UNINIT) == TRUE)
	{
		/*not initialized*/
	}

	/*[SWS_Can_00199]*/
	else if (Can_bFails((boolean)(Copy_u8Controller >= Can_Config.u8ControllerCount), CAN_SID_SET_CONTROLLER_MODE, CAN_E_PARAM_CONTROLLER) == TRUE)
	{
		/*no such controller*/
	}

	else
	{
		Local_enuNow = Can_aenuControllerState[Copy_u8Controller];

		/*the valid transitions of SWS_Can 7.3: STARTED only from STOPPED [SWS_Can_00409], SLEEP only from STOPPED or SLEEP
		  [SWS_Can_00411], STOPPED from every state*/
		switch (Copy_enuTransition)
		{
			case CAN_CS_STARTED:
			{
				Local_bValid = (Local_enuNow == CAN_CS_STOPPED) ? TRUE : FALSE;
				break;
			}

			case CAN_CS_SLEEP:
			{
				Local_bValid = ((Local_enuNow == CAN_CS_STOPPED) || (Local_enuNow == CAN_CS_SLEEP)) ? TRUE : FALSE;
				break;
			}

			case CAN_CS_STOPPED:
			{
				Local_bValid = TRUE;
				break;
			}

			default:
			{
				/*CAN_CS_UNINIT can't be requested*/
				Local_bValid = FALSE;
				break;
			}
		}

		/*[SWS_Can_00200]*/
		if (Can_bFails((boolean)(Local_bValid == FALSE), CAN_SID_SET_CONTROLLER_MODE, CAN_E_TRANSITION) == FALSE)
		{
			/*[SWS_Can_00282] stopping cancels the frames still waiting for their confirmation*/
			if (Copy_enuTransition != CAN_CS_STARTED)
			{
				for (Local_u16Hoh = 0u; Local_u16Hoh < Can_Config.u16HardwareObjectCount; Local_u16Hoh++)
				{
					Can_abTxPending[Local_u16Hoh] = (Can_Config.pHardwareObjects[Local_u16Hoh].u8ControllerId == Copy_u8Controller) ? FALSE : Can_abTxPending[Local_u16Hoh];
				}
			}

			/*the virtual bus switches at once; SLEEP is the logical sleep of hardware without one [SWS_Can_00258, SWS_Can_00290]*/
			Can_aenuControllerState[Copy_u8Controller] = Copy_enuTransition;

			/*[SWS_Can_00370, SWS_Can_00373] CanIf hears about it in Can_MainFunction_Mode*/
			Can_abModeChanged[Copy_u8Controller] = TRUE;
			Local_u8ErrorState = E_OK;
		}
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read a controller's error state [SWS_Can_91004]; the virtual
 * 								bus has no errors, so it is always CAN_ERRORSTATE_ACTIVE
 * 	Parameters:                 - uint8 Copy_u8ControllerId: the controller
 * 								- Can_ErrorStateType *Copy_penuErrorState: where the state is written
 * 	Returns:                    - Std_ReturnType: E_OK, or E_NOT_OK on a development error
 * 	Preconditions:              - CAN_READY
 * 	Side effects:               Writes *Copy_penuErrorState
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType Can_GetControllerErrorState(uint8 Copy_u8ControllerId, Can_ErrorStateType *Copy_penuErrorState)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;

	/*[SWS_Can_91005]*/
	if (Can_bFails((boolean)(Can_u8DriverState != CAN_DRIVER_READY), CAN_SID_GET_ERROR_STATE, CAN_E_UNINIT) == TRUE)
	{
		/*not initialized*/
	}

	/*[SWS_Can_91006]*/
	else if (Can_bFails((boolean)(Copy_u8ControllerId >= Can_Config.u8ControllerCount), CAN_SID_GET_ERROR_STATE, CAN_E_PARAM_CONTROLLER) == TRUE)
	{
		/*no such controller*/
	}

	/*[SWS_Can_91007]*/
	else if (Can_bFails((boolean)(Copy_penuErrorState == NULL_PTR), CAN_SID_GET_ERROR_STATE, CAN_E_PARAM_POINTER) == TRUE)
	{
		/*nowhere to write*/
	}

	else
	{
		/*no error frames on the virtual bus*/
		*Copy_penuErrorState = CAN_ERRORSTATE_ACTIVE;
		Local_u8ErrorState = E_OK;
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read a controller's state [SWS_Can_91014, SWS_Can_91015]
 * 	Parameters:                 - uint8 Copy_u8Controller: the controller
 * 								- Can_ControllerStateType *Copy_penuMode: where the state is written
 * 	Returns:                    - Std_ReturnType: E_OK, or E_NOT_OK on a development error
 * 	Preconditions:              - CAN_READY
 * 	Side effects:               Writes *Copy_penuMode
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType Can_GetControllerMode(uint8 Copy_u8Controller, Can_ControllerStateType *Copy_penuMode)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;

	/*[SWS_Can_91016]*/
	if (Can_bFails((boolean)(Can_u8DriverState != CAN_DRIVER_READY), CAN_SID_GET_CONTROLLER_MODE, CAN_E_UNINIT) == TRUE)
	{
		/*not initialized*/
	}

	/*[SWS_Can_91017]*/
	else if (Can_bFails((boolean)(Copy_u8Controller >= Can_Config.u8ControllerCount), CAN_SID_GET_CONTROLLER_MODE, CAN_E_PARAM_CONTROLLER) == TRUE)
	{
		/*no such controller*/
	}

	/*[SWS_Can_91018]*/
	else if (Can_bFails((boolean)(Copy_penuMode == NULL_PTR), CAN_SID_GET_CONTROLLER_MODE, CAN_E_PARAM_POINTER) == TRUE)
	{
		/*nowhere to write*/
	}

	else
	{
		/*[SWS_Can_91015]*/
		*Copy_penuMode = Can_aenuControllerState[Copy_u8Controller];
		Local_u8ErrorState = E_OK;
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to send one L-PDU through a transmit object [SWS_Can_00233]
 * 	Parameters:                 - Can_HwHandleType Copy_u16Hth: the transmit object (its CanObjectId)
 * 								- const Can_PduType *Copy_pPduInfo: id, length, data and the CanIf handle to confirm
 * 	Returns:                    - Std_ReturnType: E_OK when accepted, CAN_BUSY while the object still waits for its
 * 								  confirmation [SWS_Can_00213], E_NOT_OK for a length above 8 [SWS_Can_00218] or a
 * 								  development error
 * 	Preconditions:              - CAN_READY; only a STARTED controller puts the frame on the bus, before that it's lost
 * 	Side effects:               Sends the frame on the virtual bus, never blocks [SWS_Can_00275]
 * 	Post Conditions:            Can_MainFunction_Write confirms it
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non (the virtual ECU has one task context)
 *************************************************************************************************************/
Std_ReturnType Can_Write(Can_HwHandleType Copy_u16Hth, const Can_PduType *Copy_pPduInfo)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;
	VCan_Frame_t Local_stFrame;
	uint8 Local_u8Byte;

	/*[SWS_Can_00216]*/
	if (Can_bFails((boolean)(Can_u8DriverState != CAN_DRIVER_READY), CAN_SID_WRITE, CAN_E_UNINIT) == TRUE)
	{
		/*not initialized*/
	}

	/*[SWS_Can_00217] a configured transmit object*/
	else if (Can_bFails((boolean)((Copy_u16Hth >= Can_Config.u16HardwareObjectCount) || (Can_Config.pHardwareObjects[Copy_u16Hth].bTransmit == FALSE)), CAN_SID_WRITE, CAN_E_PARAM_HANDLE) == TRUE)
	{
		/*not an HTH*/
	}

	/*[SWS_Can_00219, SWS_Can_00505] there's no trigger transmit, so the data has to be there*/
	else if (Can_bFails((boolean)((Copy_pPduInfo == NULL_PTR) || (Copy_pPduInfo->sdu == NULL_PTR)), CAN_SID_WRITE, CAN_E_PARAM_POINTER) == TRUE)
	{
		/*nothing to send*/
	}

	/*[SWS_Can_00218] classic CAN: no more than 8 bytes, also without development error detection*/
	else if (Can_bFails((boolean)(Copy_pPduInfo->length > CAN_MAX_DATA_LENGTH), CAN_SID_WRITE, CAN_E_PARAM_DATA_LENGTH) == TRUE)
	{
		/*too long for the frame*/
	}

	/*[SWS_Can_00213] the object still waits for the confirmation of its last frame*/
	else if (Can_abTxPending[Copy_u16Hth] == TRUE)
	{
		Local_u8ErrorState = CAN_BUSY;
	}

	/*a controller that isn't STARTED doesn't take part in the bus: the frame is lost, like on real hardware*/
	else if (Can_aenuControllerState[Can_Config.pHardwareObjects[Copy_u16Hth].u8ControllerId] != CAN_CS_STARTED)
	{
		Local_u8ErrorState = E_OK;
	}

	else
	{
		/*[SWS_Can_00486] the most significant bit says extended; the CAN FD bit means nothing without CAN FD*/
		Local_stFrame.bExtended = ((Copy_pPduInfo->id & CAN_ID_EXTENDED_FLAG) != 0uL) ? TRUE : FALSE;
		Local_stFrame.u32Id = Copy_pPduInfo->id & ((Local_stFrame.bExtended == TRUE) ? CAN_EXTENDED_ID_MASK : CAN_STANDARD_ID_MASK);
		Local_stFrame.u8Dlc = Copy_pPduInfo->length;

		/*[SWS_Can_00059] byte 0 goes out first*/
		for (Local_u8Byte = 0u; Local_u8Byte < CAN_MAX_DATA_LENGTH; Local_u8Byte++)
		{
			Local_stFrame.au8Data[Local_u8Byte] = (Local_u8Byte < Copy_pPduInfo->length) ? Copy_pPduInfo->sdu[Local_u8Byte] : (uint8)0u;
		}

		/*[SWS_Can_00212] on the bus, then waiting for the confirmation*/
		if (VCan_Send(&Can_stBus, &Local_stFrame) == E_OK)
		{
			Can_abTxPending[Copy_u16Hth] = TRUE;
			Can_aTxPduHandle[Copy_u16Hth] = Copy_pPduInfo->swPduHandle;
			Local_u8ErrorState = E_OK;
		}
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to confirm the frames sent since the last call to CanIf
 * 								[SWS_Can_00225, SWS_Can_00031]
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Calls CanIf_TxConfirmation, frees the transmit objects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Can_MainFunction_Write(void)
{
	uint16 Local_u16Hoh;

	if (Can_u8DriverState == CAN_DRIVER_READY)
	{
		/*a datagram that went out is on the bus: confirmed, and the object is free again*/
		for (Local_u16Hoh = 0u; Local_u16Hoh < Can_Config.u16HardwareObjectCount; Local_u16Hoh++)
		{
			if (Can_abTxPending[Local_u16Hoh] == TRUE)
			{
				Can_abTxPending[Local_u16Hoh] = FALSE;
				CanIf_TxConfirmation(Can_aTxPduHandle[Local_u16Hoh]);
			}
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to take every frame waiting on the bus and pass the ones a
 * 								receive object accepts to CanIf [SWS_Can_00226, SWS_Can_00108, SWS_Can_00279]
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Calls CanIf_RxIndication
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Can_MainFunction_Read(void)
{
	VCan_Frame_t Local_stFrame;

	if (Can_u8DriverState == CAN_DRIVER_READY)
	{
		/*everything that arrived since the last call*/
		while (VCan_Receive(&Can_stBus, &Local_stFrame) == E_OK)
		{
			Can_vidReceive(&Local_stFrame);
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to poll bus-off events [SWS_Can_00227]; the virtual bus has none
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Can_MainFunction_BusOff(void)
{
	/*[SWS_Can_00183] nothing to poll: no error frames, no bus-off on the virtual bus*/
}


/**************************************************************************************************************
 * 	Description:                This Function is used to poll wake-up events [SWS_Can_00228]; the virtual bus has none
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Can_MainFunction_Wakeup(void)
{
	/*[SWS_Can_00185] nothing to poll: the logical sleep is only left by software [SWS_Can_00405]*/
}


/**************************************************************************************************************
 * 	Description:                This Function is used to report finished controller state transitions to CanIf
 * 								[SWS_Can_00368, SWS_Can_00370, SWS_Can_00373]
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Calls CanIf_ControllerModeIndication
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Can_MainFunction_Mode(void)
{
	uint8 Local_u8Controller;

	if (Can_u8DriverState == CAN_DRIVER_READY)
	{
		for (Local_u8Controller = 0u; Local_u8Controller < Can_Config.u8ControllerCount; Local_u8Controller++)
		{
			if (Can_abModeChanged[Local_u8Controller] == TRUE)
			{
				Can_abModeChanged[Local_u8Controller] = FALSE;
				CanIf_ControllerModeIndication(Local_u8Controller, Can_aenuControllerState[Local_u8Controller]);
			}
		}
	}
}


/******************* Helpers *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to report a failed check to Det when development error detection
 * 								is on [SWS_BSW_00042, SWS_Can_00026]; the check itself counts either way, so a bad call
 * 								never reaches the tables
 * 	Parameters:                 - boolean Copy_bFailed: TRUE when the check failed
 * 								- uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId: what Det gets
 * 	Returns:                    - boolean: Copy_bFailed
 * 	Preconditions:              - None
 * 	Side effects:               Calls Det_ReportError (which stops the ECU, SWS_Det_00026)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static boolean Can_bFails(boolean Copy_bFailed, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
#if (CanDevErrorDetect == STD_ON)
	/*the instance is CanIndex [ECUC_Can_00320]*/
	if (Copy_bFailed == TRUE)
	{
		(void)Det_ReportError((uint16)CAN_MODULE_ID, (uint8)CanIndex, Copy_u8ApiId, Copy_u8ErrorId);
	}
#else
	(void)Copy_u8ApiId;
	(void)Copy_u8ErrorId;
#endif

	return Copy_bFailed;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to hand one received frame to the first receive object that takes
 * 								it: a STARTED controller, the same id type, and the id through its filter [ECUC_Can_00470]
 * 	Parameters:                 - const VCan_Frame_t *Copy_pFrame: the frame from the bus
 * 	Returns:                    - void
 * 	Preconditions:              - CAN_READY
 * 	Side effects:               Calls CanIf_RxIndication once, or not at all when no object takes the frame
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static void Can_vidReceive(const VCan_Frame_t *Copy_pFrame)
{
	const Can_HardwareObject_t *Local_pObject;
	Can_HwType Local_stMailbox;
	PduInfoType Local_stPdu;
	uint8 Local_au8Data[VCAN_MAX_DATA];
	uint16 Local_u16Hoh = 0u;
	boolean Local_bTaken = FALSE;
	uint8 Local_u8Byte;

	while ((Local_bTaken == FALSE) && (Local_u16Hoh < Can_Config.u16HardwareObjectCount))
	{
		Local_pObject = &Can_Config.pHardwareObjects[Local_u16Hoh];

		/*a 0 bit in the mask is don't care [ECUC_Can_00470]*/
		if ((Local_pObject->bTransmit == FALSE) && (Local_pObject->bExtended == Copy_pFrame->bExtended)
			&& (Can_aenuControllerState[Local_pObject->u8ControllerId] == CAN_CS_STARTED)
			&& (((Copy_pFrame->u32Id ^ Local_pObject->u32FilterCode) & Local_pObject->u32FilterMask) == 0uL))
		{
			/*[SWS_Can_00060] a copy for CanIf, byte 0 received first*/
			for (Local_u8Byte = 0u; Local_u8Byte < VCAN_MAX_DATA; Local_u8Byte++)
			{
				Local_au8Data[Local_u8Byte] = Copy_pFrame->au8Data[Local_u8Byte];
			}

			/*[SWS_Can_00279] id, Hoh and controller; [SWS_Can_00423] an extended id with its most significant bit set*/
			Local_stMailbox.CanId = Copy_pFrame->u32Id | ((Copy_pFrame->bExtended == TRUE) ? CAN_ID_EXTENDED_FLAG : 0uL);
			Local_stMailbox.Hoh = (Can_HwHandleType)Local_u16Hoh;
			Local_stMailbox.ControllerId = Local_pObject->u8ControllerId;

			Local_stPdu.SduDataPtr = Local_au8Data;
			Local_stPdu.MetaDataPtr = NULL_PTR;
			Local_stPdu.SduLength = (PduLengthType)Copy_pFrame->u8Dlc;

			CanIf_RxIndication(&Local_stMailbox, &Local_stPdu);
			Local_bTaken = TRUE;
		}

		Local_u16Hoh++;
	}
}
