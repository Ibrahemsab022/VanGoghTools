/***************************************************************************************************
 * @file:           Det_Stop.c
 * @brief:          This file contains the Det stop tests: each run must hang in Det and be killed by the test runner
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     01:29 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*run as "Det_Stop <uninit|hooks|nested>"; every line is flushed at once, the runner kills the process and reads what got out*/

/******************* Includes *******************/

#include <stdio.h>
#include <string.h>

#include "Det.h"
#include "Det_Externals.h"


/******************* Globals *******************/

/*nested: the runtime callout reports a development error from inside*/
static int Test_s32Nested = 0;


/******************* Hooks *******************/

/*prints a line and flushes it, so it isn't lost when the process is killed*/
static void Test_vidSay(const char *Copy_pText)
{
	printf("%s\n", Copy_pText);
	(void)fflush(stdout);
}


Std_ReturnType Test_ErrorHookB(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	(void)Copy_u16ModuleId;
	(void)Copy_u8InstanceId;
	(void)Copy_u8ApiId;
	(void)Copy_u8ErrorId;
	Test_vidSay("hook B");

	return E_OK;
}


Std_ReturnType Test_ErrorHookA(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	(void)Copy_u16ModuleId;
	(void)Copy_u8InstanceId;
	(void)Copy_u8ApiId;
	(void)Copy_u8ErrorId;
	Test_vidSay("hook A");

	return E_OK;
}


Std_ReturnType Test_RuntimeCallout(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	Test_vidSay("runtime callout");

	/*[SWS_Det_00026] a development error from inside a callout: Det must stop without calling the error hooks*/
	if (Test_s32Nested != 0)
	{
		(void)Det_ReportError(Copy_u16ModuleId, Copy_u8InstanceId, Copy_u8ApiId, Copy_u8ErrorId);
	}

	return E_OK;
}


Std_ReturnType Test_TransientCallout(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8FaultId)
{
	(void)Copy_u16ModuleId;
	(void)Copy_u8InstanceId;
	(void)Copy_u8ApiId;
	(void)Copy_u8FaultId;

	return E_OK;
}


/******************* Main *******************/

int main(int Copy_s32Argc, char *Copy_apArgv[])
{
	const char *Local_pMode = (Copy_s32Argc > 1) ? Copy_apArgv[1] : "";

	/*[SWS_Det_00208] before Det_Init: stop, without any hook*/
	if (strcmp(Local_pMode, "uninit") == 0)
	{
		(void)Det_ReportError(50u, 0u, 1u, 2u);
	}

	/*[SWS_Det_00026] after the hooks: stop*/
	else if (strcmp(Local_pMode, "hooks") == 0)
	{
		Det_Init(NULL_PTR);
		(void)Det_ReportError(50u, 0u, 1u, 2u);
	}

	/*[SWS_Det_00026] reported from inside a callout: stop, without the error hooks*/
	else if (strcmp(Local_pMode, "nested") == 0)
	{
		Det_Init(NULL_PTR);
		Test_s32Nested = 1;
		(void)Det_ReportRuntimeError(50u, 0u, 1u, 2u);
	}

	else
	{
		Test_vidSay("unknown mode");
	}

	/*only reached when Det gave control back*/
	Test_vidSay("returned");

	return 1;
}
