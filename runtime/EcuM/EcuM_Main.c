/***************************************************************************************************
 * @file:           EcuM_Main.c
 * @brief:          This file contains the host entry point of a virtual ECU: main() hands the ECU to EcuM
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     05:30 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

#include "EcuM.h"


/******************* Implementations *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to start the virtual ECU, the integration code that runs after
 * 								the C startup (SWS_EcuM 7.3.1)
 * 	Parameters:                 - void
 * 	Returns:                    - int: never returns, ShutdownOS ends the process with its status as exit code
 * 	Preconditions:              - None
 * 	Side effects:               Runs the whole ECU
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
int main(void)
{
	/*[SWS_EcuM_02811] EcuM takes over and starts the OS, which doesn't return*/
	EcuM_Init();

	return 0;
}
