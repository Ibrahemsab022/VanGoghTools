/***************************************************************************************************
 * @file:           Det_Test.c
 * @brief:          This file contains the unit tests of the Det, built against the hooks of test/fixtures/det-hooks.arxml
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     01:29 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

#include <setjmp.h>

#include "Det.h"
#include "Det_Externals.h"
#include "Test.h"


/******************* Defines *******************/

/*which hook a call came from*/
#define TEST_ERROR_HOOK_A               1u
#define TEST_ERROR_HOOK_B               2u
#define TEST_RUNTIME_CALLOUT            3u
#define TEST_TRANSIENT_CALLOUT          4u

#define TEST_MAX_CALLS                  8u


/******************* Types *******************/

/*one hook call with the arguments it got*/
typedef struct
{
	uint8 u8Hook;
	uint16 u16ModuleId;
	uint8 u8InstanceId;
	uint8 u8ApiId;
	uint8 u8ErrorId;
} Test_Call_t;


/******************* Globals *******************/

/*every hook call since the last Test_vidReset()*/
static Test_Call_t Test_astCalls[TEST_MAX_CALLS];
static unsigned int Test_u32CallCount = 0u;

/*Det_ReportError never returns [SWS_Det_00026]: the last error hook jumps back here instead*/
static jmp_buf Test_Escape;

/*what the callouts return, and whether the runtime callout reports again from inside (recursion test)*/
static Std_ReturnType Test_u8RuntimeResult = E_OK;
static Std_ReturnType Test_u8TransientResult = E_OK;
static int Test_s32ReportAgain = 0;
static Std_ReturnType Test_u8InnerResult = E_NOT_OK;


/******************* Hooks *******************/

/*records one call*/
static void Test_vidRecord(uint8 Copy_u8Hook, uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	if (Test_u32CallCount < TEST_MAX_CALLS)
	{
		Test_astCalls[Test_u32CallCount].u8Hook = Copy_u8Hook;
		Test_astCalls[Test_u32CallCount].u16ModuleId = Copy_u16ModuleId;
		Test_astCalls[Test_u32CallCount].u8InstanceId = Copy_u8InstanceId;
		Test_astCalls[Test_u32CallCount].u8ApiId = Copy_u8ApiId;
		Test_astCalls[Test_u32CallCount].u8ErrorId = Copy_u8ErrorId;
	}

	Test_u32CallCount++;
}


/*configured first in DetErrorHook*/
Std_ReturnType Test_ErrorHookB(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	Test_vidRecord(TEST_ERROR_HOOK_B, Copy_u16ModuleId, Copy_u8InstanceId, Copy_u8ApiId, Copy_u8ErrorId);

	return E_OK;
}


/*configured last in DetErrorHook: leaves Det's stop through the jump*/
Std_ReturnType Test_ErrorHookA(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	Test_vidRecord(TEST_ERROR_HOOK_A, Copy_u16ModuleId, Copy_u8InstanceId, Copy_u8ApiId, Copy_u8ErrorId);
	longjmp(Test_Escape, 1);

	return E_OK;
}


/*in DetReportRuntimeErrorCallout and last in DetReportTransientFaultCallout*/
Std_ReturnType Test_RuntimeCallout(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	Test_vidRecord(TEST_RUNTIME_CALLOUT, Copy_u16ModuleId, Copy_u8InstanceId, Copy_u8ApiId, Copy_u8ErrorId);

	if (Test_s32ReportAgain != 0)
	{
		Test_s32ReportAgain = 0;
		Test_u8InnerResult = Det_ReportRuntimeError(Copy_u16ModuleId, Copy_u8InstanceId, Copy_u8ApiId, Copy_u8ErrorId);
	}

	return Test_u8RuntimeResult;
}


/*first in DetReportTransientFaultCallout*/
Std_ReturnType Test_TransientCallout(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8FaultId)
{
	Test_vidRecord(TEST_TRANSIENT_CALLOUT, Copy_u16ModuleId, Copy_u8InstanceId, Copy_u8ApiId, Copy_u8FaultId);

	return Test_u8TransientResult;
}


/******************* Helpers *******************/

/*forgets the recorded calls and puts the callout results back to E_OK*/
static void Test_vidReset(void)
{
	Test_u32CallCount = 0u;
	Test_u8RuntimeResult = E_OK;
	Test_u8TransientResult = E_OK;
	Test_s32ReportAgain = 0;
}


/*whether call number Copy_u32Index came from that hook with exactly these arguments [SWS_Det_00035]*/
static int Test_s32CallIs(unsigned int Copy_u32Index, uint8 Copy_u8Hook, uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	const Test_Call_t *Local_pCall = &Test_astCalls[Copy_u32Index];

	return (Copy_u32Index < Test_u32CallCount) && (Local_pCall->u8Hook == Copy_u8Hook) && (Local_pCall->u16ModuleId == Copy_u16ModuleId)
		&& (Local_pCall->u8InstanceId == Copy_u8InstanceId) && (Local_pCall->u8ApiId == Copy_u8ApiId) && (Local_pCall->u8ErrorId == Copy_u8ErrorId);
}


/******************* Tests *******************/

/*[SWS_Det_00024] before Det_Init, runtime errors and transient faults are dropped: no callout, E_OK*/
static void Test_vidBeforeInit(void)
{
	Test_vidReset();
	Test_u8RuntimeResult = E_NOT_OK;
	Test_u8TransientResult = E_NOT_OK;

	TEST_CHECK(Det_ReportRuntimeError(50u, 0u, 1u, 2u) == E_OK);
	TEST_CHECK(Det_ReportTransientFault(50u, 0u, 1u, 2u) == E_OK);
	TEST_CHECK(Test_u32CallCount == 0u);
}


/*[SWS_Det_00014, SWS_Det_00018, SWS_Det_00035, SWS_Det_00501] every error hook in configuration order (B, then A), with the report's arguments*/
static void Test_vidReportError(void)
{
	Test_vidReset();
	Det_Init(NULL_PTR);

	if (setjmp(Test_Escape) == 0)
	{
		(void)Det_ReportError(0x1234u, 7u, 0x21u, 0x42u);
		TEST_CHECK(0 && "Det_ReportError returned");
	}

	TEST_CHECK(Test_u32CallCount == 2u);
	TEST_CHECK(Test_s32CallIs(0u, TEST_ERROR_HOOK_B, 0x1234u, 7u, 0x21u, 0x42u));
	TEST_CHECK(Test_s32CallIs(1u, TEST_ERROR_HOOK_A, 0x1234u, 7u, 0x21u, 0x42u));
}


/*[SWS_Det_00020] Det_Init puts Det back in its initial state, even after a report whose hook jumped out*/
static void Test_vidInitAgain(void)
{
	Test_vidReset();
	Det_Init(NULL_PTR);

	TEST_CHECK(Det_ReportRuntimeError(50u, 0u, 1u, 2u) == E_OK);
	TEST_CHECK(Test_u32CallCount == 1u);
}


/*[SWS_Det_00503, SWS_Det_01001] the runtime callout gets the report, and Det gives E_OK whatever it returns*/
static void Test_vidRuntimeError(void)
{
	Test_vidReset();
	Det_Init(NULL_PTR);
	Det_Start();
	Test_u8RuntimeResult = E_NOT_OK;

	TEST_CHECK(Det_ReportRuntimeError(60u, 1u, 3u, 4u) == E_OK);
	TEST_CHECK(Test_u32CallCount == 1u);
	TEST_CHECK(Test_s32CallIs(0u, TEST_RUNTIME_CALLOUT, 60u, 1u, 3u, 4u));
}


/*[SWS_Det_00502, SWS_Det_01003] both transient callouts in order; Det returns the OR of their results*/
static void Test_vidTransientFault(void)
{
	Test_vidReset();
	Det_Init(NULL_PTR);

	TEST_CHECK(Det_ReportTransientFault(70u, 2u, 5u, 6u) == E_OK);
	TEST_CHECK(Test_u32CallCount == 2u);
	TEST_CHECK(Test_s32CallIs(0u, TEST_TRANSIENT_CALLOUT, 70u, 2u, 5u, 6u));
	TEST_CHECK(Test_s32CallIs(1u, TEST_RUNTIME_CALLOUT, 70u, 2u, 5u, 6u));

	Test_vidReset();
	Test_u8RuntimeResult = E_NOT_OK;

	TEST_CHECK(Det_ReportTransientFault(70u, 2u, 5u, 6u) == E_NOT_OK);
}


/*[SWS_Det_00026] a callout that reports again doesn't make Det call the callouts recursively*/
static void Test_vidNoRecursion(void)
{
	Test_vidReset();
	Det_Init(NULL_PTR);
	Test_s32ReportAgain = 1;

	TEST_CHECK(Det_ReportRuntimeError(80u, 0u, 1u, 1u) == E_OK);
	TEST_CHECK(Test_u32CallCount == 1u);
	TEST_CHECK(Test_u8InnerResult == E_OK);

	/*and the next report is taken again*/
	TEST_CHECK(Det_ReportRuntimeError(80u, 0u, 1u, 1u) == E_OK);
	TEST_CHECK(Test_u32CallCount == 2u);
}


/*[SWS_Det_00011, SWS_BSW_00059] the published version; [SWS_Det_00052] a NULL pointer is reported to the error hooks*/
static void Test_vidVersionInfo(void)
{
	Std_VersionInfoType Local_stVersion = { 0xFFFFu, 0xFFFFu, 0xFFu, 0xFFu, 0xFFu };

	Test_vidReset();
	Det_Init(NULL_PTR);
	Det_GetVersionInfo(&Local_stVersion);

	TEST_CHECK(Local_stVersion.vendorID == DET_VENDOR_ID);
	TEST_CHECK(Local_stVersion.moduleID == 15u);
	TEST_CHECK(Local_stVersion.sw_major_version == 1u);
	TEST_CHECK(Local_stVersion.sw_minor_version == 0u);
	TEST_CHECK(Local_stVersion.sw_patch_version == 0u);
	TEST_CHECK(Test_u32CallCount == 0u);

	if (setjmp(Test_Escape) == 0)
	{
		Det_GetVersionInfo(NULL_PTR);
		TEST_CHECK(0 && "Det_GetVersionInfo(NULL_PTR) returned");
	}

	/*module 15 (Det), instance 0, service 0x03, DET_E_PARAM_POINTER [SWS_Det_00301]*/
	TEST_CHECK(Test_s32CallIs(0u, TEST_ERROR_HOOK_B, 15u, 0u, 0x03u, DET_E_PARAM_POINTER));
	TEST_CHECK(Test_s32CallIs(1u, TEST_ERROR_HOOK_A, 15u, 0u, 0x03u, DET_E_PARAM_POINTER));
}


int main(void)
{
	Test_vidBeforeInit();
	Test_vidReportError();
	Test_vidInitAgain();
	Test_vidRuntimeError();
	Test_vidTransientFault();
	Test_vidNoRecursion();
	Test_vidVersionInfo();

	return Test_s32Exit();
}
