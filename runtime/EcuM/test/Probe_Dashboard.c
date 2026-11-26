/***************************************************************************************************
 * @file:           Probe_Dashboard.c
 * @brief:          Test-only Dashboard with a PostTaskHook that prints every speed it shows, for the ECU boot test
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     05:30 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * The example's Dashboard.c keeps the speed it shows in a static, so this file includes it whole and looks at it
 * after each task (OsPostTaskHook = true in the test's configuration). The example's code stays as it is.
 * ecu.test.ts reads the "speed <n>" lines and ends both ECUs.
 */

/******************* Includes *******************/

#include <stdio.h>

/*the real application, its statics included*/
#include "Dashboard.c"

/*GetTaskID and the task names*/
#include "Os.h"


/******************* Globals *******************/

/*the last speed printed, so each one is printed once*/
static VehicleSpeed_T Probe_u16Printed = 0u;


/******************* Hooks *******************/

/**************************************************************************************************************
 * 	Description:                This Function is the OS's PostTaskHook [OSEK OS 2.2.3 13.8.2.4]: after the
 * 								data-received task, it prints the speed the dashboard shows when it changed
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - OsPostTaskHook = true
 * 	Side effects:               Writes to stdout
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void PostTaskHook(void)
{
	TaskType Local_u8Task = INVALID_TASK;

	(void)GetTaskID(&Local_u8Task);

	if ((Local_u8Task == Task_DataReceived) && (Dashboard_bSpeedValid == TRUE) && (Dashboard_u16ShownSpeed != Probe_u16Printed))
	{
		Probe_u16Printed = Dashboard_u16ShownSpeed;
		printf("speed %u\n", (unsigned int)Dashboard_u16ShownSpeed);
		(void)fflush(stdout);
	}
}
