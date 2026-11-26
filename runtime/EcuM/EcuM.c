/***************************************************************************************************
 * @file:           EcuM.c
 * @brief:          This file contains the implementation of the ECU State Manager (EcuM): the STARTUP phase
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     05:30 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

#include "EcuM.h"

/*the init list callouts, generated into EcuM_Callout_Stubs.c*/
#include "EcuM_Externals.h"

/*StartOS and the application modes of Os_Cfg.h*/
#include "Os.h"

/*CanIf_SetControllerMode and CanIf_Config (how many controllers there are)*/
#include "CanIf.h"

/*Rte_Start [SWS_Rte_02569]*/
#include "Rte_Main.h"


/******************* Implementations *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to start the ECU [SWS_EcuM_02811]: init block 0, init block I,
 * 								then the OS in the default application mode [SWS_EcuM_02411]
 * 	Parameters:                 - void
 * 	Returns:                    - void, it never returns (StartOS runs the tasks)
 * 	Preconditions:              - The C runtime is set up (stack, initialized variables)
 * 	Side effects:               Initializes the BSW modules of the init lists and starts the OS
 * 	Post Conditions:            The OS runs; Task_Startup calls EcuM_StartupTwo [SWS_EcuM_02806]
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void EcuM_Init(void)
{
	/*[SWS_EcuM_02411] Table 7.1 in order; the virtual ECU has no programmable interrupts, Mcu, wakeup sources,
	  post-build configuration or loop detection, so those steps are left out*/
	EcuM_AL_DriverInitZero();
	EcuM_AL_DriverInitOne();

	/*[SWS_EcuM_02603] everything the OS needs is up now*/
	StartOS(ECUM_DEFAULT_APP_MODE);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to run the STARTUP II state [SWS_EcuM_02838]: a stand-in for
 * 								BswM and CanSM that starts every CAN controller, then the RTE
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - Called from the task the OS starts right after StartOS [SWS_EcuM_02806]
 * 	Side effects:               Requests CAN_CS_STARTED for every CanIf controller, calls Rte_Start
 * 	Post Conditions:            The channels go ONLINE once Can_MainFunction_Mode reports them started
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void EcuM_StartupTwo(void)
{
	uint8 Local_u8Controller;

	/*[SWS_EcuM_02932] Table 7.2 would start SchM and BswM here. Neither exists yet, so this does what BswM and
	  CanSM would do on this ECU: start the controllers (the CanSM stand-in sets ONLINE when one is started)*/
	for (Local_u8Controller = 0u; Local_u8Controller < CanIf_Config.u8ControllerCount; Local_u8Controller++)
	{
		(void)CanIf_SetControllerMode(Local_u8Controller, CAN_CS_STARTED);
	}

	/*then the RTE: its init runnables run, its timing events start [SWS_Rte_02569]*/
	(void)Rte_Start();
}
