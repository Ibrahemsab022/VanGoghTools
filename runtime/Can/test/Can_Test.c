/***************************************************************************************************
 * @file:           Can_Test.c
 * @brief:          This file contains the unit tests of the Can driver, built against test/fixtures/can-loop.arxml
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:50 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * The test is the other ECU on the bus: it opens its own VCan connection (VGT_VCAN_BUS picks a bus of its own), sends
 * the frames the driver must receive or drop, and reads what the driver sends. CanIf is a recorder, and Det's hook
 * Test_DetHook jumps back out of Det's stop, so every development error can be checked in one run.
 */

/******************* Includes *******************/

#include <setjmp.h>
#include <string.h>
#include <time.h>

#include "Can.h"
#include "CanIf_Can.h"
#include "Det.h"
#include "Det_Externals.h"
#include "VCan.h"
#include "Test.h"


/******************* Defines *******************/

/*the objects of can-loop.arxml, index = CanObjectId*/
#define TEST_HRH_EXACT                  0u
#define TEST_HRH_RANGE                  1u
#define TEST_HRH_EXTENDED               2u
#define TEST_HTH                        3u
#define TEST_CONTROLLER                 0u

#define TEST_MAX_CALLS                  16u

/*how long a frame may take through the loopback, in ms*/
#define TEST_WAIT_MS                    500u

/*expects one call to raise exactly this development error of Can [SWS_Can_00026]*/
#define TEST_DET_ERROR(Call, ApiId, ErrorId) \
	do \
	{ \
		Det_Init(NULL_PTR); \
		Test_u32DetCalls = 0u; \
		if (setjmp(Test_Escape) == 0) \
		{ \
			(void)(Call); \
		} \
		TEST_CHECK((Test_u32DetCalls == 1u) && (Test_u16DetModule == 80u) && (Test_u8DetApi == (ApiId)) && (Test_u8DetError == (ErrorId))); \
	} while (0)


/******************* Globals *******************/

/*Det_ReportError never returns [SWS_Det_00026]: Test_DetHook jumps back here*/
static jmp_buf Test_Escape;
static unsigned int Test_u32DetCalls = 0u;
static uint16 Test_u16DetModule;
static uint8 Test_u8DetApi;
static uint8 Test_u8DetError;

/*what CanIf heard*/
static Can_HwType Test_astRxMailbox[TEST_MAX_CALLS];
static uint8 Test_aau8RxData[TEST_MAX_CALLS][8];
static PduLengthType Test_au32RxLength[TEST_MAX_CALLS];
static unsigned int Test_u32RxCount = 0u;
static PduIdType Test_aTxConfirmed[TEST_MAX_CALLS];
static unsigned int Test_u32TxCount = 0u;
static Can_ControllerStateType Test_aenuModes[TEST_MAX_CALLS];
static unsigned int Test_u32ModeCount = 0u;

/*the other ECU*/
static VCan_Bus_t Test_stPeer;


/******************* Det and CanIf *******************/

Std_ReturnType Test_DetHook(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	(void)Copy_u8InstanceId;
	Test_u32DetCalls++;
	Test_u16DetModule = Copy_u16ModuleId;
	Test_u8DetApi = Copy_u8ApiId;
	Test_u8DetError = Copy_u8ErrorId;
	longjmp(Test_Escape, 1);

	return E_OK;
}


void CanIf_RxIndication(const Can_HwType *Mailbox, const PduInfoType *PduInfoPtr)
{
	if (Test_u32RxCount < TEST_MAX_CALLS)
	{
		Test_astRxMailbox[Test_u32RxCount] = *Mailbox;
		Test_au32RxLength[Test_u32RxCount] = PduInfoPtr->SduLength;
		(void)memcpy(Test_aau8RxData[Test_u32RxCount], PduInfoPtr->SduDataPtr, PduInfoPtr->SduLength);
	}

	Test_u32RxCount++;
}


void CanIf_TxConfirmation(PduIdType CanTxPduId)
{
	if (Test_u32TxCount < TEST_MAX_CALLS)
	{
		Test_aTxConfirmed[Test_u32TxCount] = CanTxPduId;
	}

	Test_u32TxCount++;
}


void CanIf_ControllerModeIndication(uint8 ControllerId, Can_ControllerStateType ControllerMode)
{
	(void)ControllerId;

	if (Test_u32ModeCount < TEST_MAX_CALLS)
	{
		Test_aenuModes[Test_u32ModeCount] = ControllerMode;
	}

	Test_u32ModeCount++;
}


void CanIf_ControllerBusOff(uint8 ControllerId)
{
	(void)ControllerId;
}


/******************* Helpers *******************/

/*the end of a wait of Copy_u32Ms from now*/
static clock_t Test_stDeadline(unsigned int Copy_u32Ms)
{
	return clock() + (clock_t)(((double)Copy_u32Ms * (double)CLOCKS_PER_SEC) / 1000.0);
}


/*runs Can_MainFunction_Read until CanIf got Copy_u32Count frames in total, or the wait is over*/
static void Test_vidReadUntil(unsigned int Copy_u32Count)
{
	clock_t Local_stEnd = Test_stDeadline(TEST_WAIT_MS);

	while ((Test_u32RxCount < Copy_u32Count) && (clock() < Local_stEnd))
	{
		Can_MainFunction_Read();
	}
}


/*the other ECU sends one frame*/
static void Test_vidPeerSends(uint32 Copy_u32Id, boolean Copy_bExtended, uint8 Copy_u8Dlc)
{
	VCan_Frame_t Local_stFrame;

	(void)memset(&Local_stFrame, 0, sizeof(Local_stFrame));
	Local_stFrame.u32Id = Copy_u32Id;
	Local_stFrame.bExtended = Copy_bExtended;
	Local_stFrame.u8Dlc = Copy_u8Dlc;
	(void)memset(Local_stFrame.au8Data, 0xA5, Copy_u8Dlc);
	TEST_CHECK(VCan_Send(&Test_stPeer, &Local_stFrame) == E_OK);
}


/*the other ECU waits for one frame the driver sent, 1 when it came*/
static int Test_s32PeerGets(VCan_Frame_t *Copy_pFrame, unsigned int Copy_u32Ms)
{
	clock_t Local_stEnd = Test_stDeadline(Copy_u32Ms);
	int Local_s32Got = 0;

	while ((Local_s32Got == 0) && (clock() < Local_stEnd))
	{
		Local_s32Got = (VCan_Receive(&Test_stPeer, Copy_pFrame) == E_OK) ? 1 : 0;
	}

	return Local_s32Got;
}


/******************* Tests *******************/

/*[SWS_Can_00198, 00216, 91016, 91011] before Can_Init every API is a CAN_E_UNINIT (or CAN_E_TRANSITION for Can_DeInit)*/
static void Test_vidBeforeInit(void)
{
	uint8 Local_au8Data[1] = { 0u };
	Can_PduType Local_stPdu = { 1u, 1u, 0x123u, Local_au8Data };
	Can_ControllerStateType Local_enuMode;

	TEST_DET_ERROR(Can_Write(TEST_HTH, &Local_stPdu), 0x06u, CAN_E_UNINIT);
	TEST_DET_ERROR(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_STARTED), 0x03u, CAN_E_UNINIT);
	TEST_DET_ERROR(Can_GetControllerMode(TEST_CONTROLLER, &Local_enuMode), 0x12u, CAN_E_UNINIT);
	TEST_DET_ERROR((Can_DeInit(), 0), 0x10u, CAN_E_TRANSITION);

	/*[SWS_BSW_00050] a config set that isn't Can_Config; the driver stays CAN_UNINIT*/
	TEST_DET_ERROR((Can_Init((const Can_ConfigType *)(const void *)&Local_stPdu), 0), 0x00u, CAN_E_INIT_FAILED);
	TEST_DET_ERROR(Can_GetControllerMode(TEST_CONTROLLER, &Local_enuMode), 0x12u, CAN_E_UNINIT);
}


/*[SWS_Can_00259, 00174] Can_Init puts the controller in STOPPED, and only works once*/
static void Test_vidInit(void)
{
	Can_ControllerStateType Local_enuMode = CAN_CS_UNINIT;

	Det_Init(NULL_PTR);
	Can_Init(&Can_Config);

	TEST_CHECK((Can_GetControllerMode(TEST_CONTROLLER, &Local_enuMode) == E_OK) && (Local_enuMode == CAN_CS_STOPPED));
	TEST_DET_ERROR((Can_Init(NULL_PTR), 0), 0x00u, CAN_E_TRANSITION);
}


/*[SWS_Can_00409, 00411, 00199, 00200, 00373] the valid transitions, and one indication per change in Can_MainFunction_Mode*/
static void Test_vidModes(void)
{
	Can_ControllerStateType Local_enuMode = CAN_CS_UNINIT;

	Test_u32ModeCount = 0u;
	TEST_CHECK(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_SLEEP) == E_OK);
	Can_MainFunction_Mode();
	TEST_CHECK((Test_u32ModeCount == 1u) && (Test_aenuModes[0] == CAN_CS_SLEEP));
	Can_MainFunction_Mode();
	TEST_CHECK(Test_u32ModeCount == 1u);

	TEST_DET_ERROR(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_STARTED), 0x03u, CAN_E_TRANSITION);
	TEST_CHECK(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_STOPPED) == E_OK);
	TEST_CHECK(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_STARTED) == E_OK);
	TEST_DET_ERROR(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_SLEEP), 0x03u, CAN_E_TRANSITION);
	TEST_DET_ERROR(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_UNINIT), 0x03u, CAN_E_TRANSITION);
	TEST_DET_ERROR(Can_SetControllerMode(5u, CAN_CS_STOPPED), 0x03u, CAN_E_PARAM_CONTROLLER);

	Can_MainFunction_Mode();
	TEST_CHECK((Test_u32ModeCount == 2u) && (Test_aenuModes[1] == CAN_CS_STARTED));
	TEST_CHECK((Can_GetControllerMode(TEST_CONTROLLER, &Local_enuMode) == E_OK) && (Local_enuMode == CAN_CS_STARTED));
}


/*[SWS_Can_00212, 00213, 00031, 00486] a frame goes out with its id, length and data, CAN_BUSY until it's confirmed*/
static void Test_vidWrite(void)
{
	uint8 Local_au8Data[3] = { 0x11u, 0x22u, 0x33u };
	Can_PduType Local_stPdu = { 7u, 3u, 0x123u, Local_au8Data };
	Can_PduType Local_stExtended = { 8u, 0u, CAN_ID_EXTENDED_FLAG | 0x1ABCDE01uL, Local_au8Data };
	VCan_Frame_t Local_stFrame;

	Test_u32TxCount = 0u;
	TEST_CHECK(Can_Write(TEST_HTH, &Local_stPdu) == E_OK);
	TEST_CHECK(Can_Write(TEST_HTH, &Local_stPdu) == CAN_BUSY);

	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1);
	TEST_CHECK((Local_stFrame.u32Id == 0x123u) && (Local_stFrame.bExtended == FALSE) && (Local_stFrame.u8Dlc == 3u) && (memcmp(Local_stFrame.au8Data, Local_au8Data, 3u) == 0));

	Can_MainFunction_Write();
	TEST_CHECK((Test_u32TxCount == 1u) && (Test_aTxConfirmed[0] == 7u));
	Can_MainFunction_Write();
	TEST_CHECK(Test_u32TxCount == 1u);

	/*free again: the extended frame goes out with the flag removed from its id*/
	TEST_CHECK(Can_Write(TEST_HTH, &Local_stExtended) == E_OK);
	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1);
	TEST_CHECK((Local_stFrame.u32Id == 0x1ABCDE01u) && (Local_stFrame.bExtended == TRUE) && (Local_stFrame.u8Dlc == 0u));
	Can_MainFunction_Write();
	TEST_CHECK((Test_u32TxCount == 2u) && (Test_aTxConfirmed[1] == 8u));
}


/*[SWS_Can_00217, 00219, 00505, 00218] what Can_Write refuses*/
static void Test_vidWriteErrors(void)
{
	uint8 Local_au8Data[9] = { 0u };
	Can_PduType Local_stPdu = { 1u, 1u, 0x123u, Local_au8Data };
	Can_PduType Local_stNoData = { 1u, 1u, 0x123u, NULL_PTR };
	Can_PduType Local_stLong = { 1u, 9u, 0x123u, Local_au8Data };

	TEST_DET_ERROR(Can_Write(TEST_HRH_EXACT, &Local_stPdu), 0x06u, CAN_E_PARAM_HANDLE);
	TEST_DET_ERROR(Can_Write(9u, &Local_stPdu), 0x06u, CAN_E_PARAM_HANDLE);
	TEST_DET_ERROR(Can_Write(TEST_HTH, NULL_PTR), 0x06u, CAN_E_PARAM_POINTER);
	TEST_DET_ERROR(Can_Write(TEST_HTH, &Local_stNoData), 0x06u, CAN_E_PARAM_POINTER);
	TEST_DET_ERROR(Can_Write(TEST_HTH, &Local_stLong), 0x06u, CAN_E_PARAM_DATA_LENGTH);
}


/*[SWS_Can_00279, 00423, ECUC_Can_00470] each frame to the first receive object whose id type and filter take it*/
static void Test_vidReceive(void)
{
	Test_u32RxCount = 0u;

	/*0x100 exact, 0x205 in the range 0x200..0x20F, 0x215 outside it, an extended 0x100 (wrong id type), extended 0x1ABCDE00*/
	Test_vidPeerSends(0x100u, FALSE, 2u);
	Test_vidPeerSends(0x205u, FALSE, 8u);
	Test_vidPeerSends(0x215u, FALSE, 1u);
	Test_vidPeerSends(0x100u, TRUE, 1u);
	Test_vidPeerSends(0x1ABCDE00u, TRUE, 4u);
	Test_vidReadUntil(3u);

	/*what's dropped would have arrived before the last frame*/
	TEST_CHECK(Test_u32RxCount == 3u);
	TEST_CHECK((Test_astRxMailbox[0].CanId == 0x100u) && (Test_astRxMailbox[0].Hoh == TEST_HRH_EXACT) && (Test_astRxMailbox[0].ControllerId == TEST_CONTROLLER));
	TEST_CHECK((Test_au32RxLength[0] == 2u) && (Test_aau8RxData[0][0] == 0xA5u) && (Test_aau8RxData[0][1] == 0xA5u));
	TEST_CHECK((Test_astRxMailbox[1].CanId == 0x205u) && (Test_astRxMailbox[1].Hoh == TEST_HRH_RANGE) && (Test_au32RxLength[1] == 8u));
	TEST_CHECK((Test_astRxMailbox[2].CanId == (CAN_ID_EXTENDED_FLAG | 0x1ABCDE00uL)) && (Test_astRxMailbox[2].Hoh == TEST_HRH_EXTENDED) && (Test_au32RxLength[2] == 4u));
}


/*[SWS_Can_00282] stopping drops a frame waiting for its confirmation; a STOPPED controller neither sends nor receives*/
static void Test_vidStopped(void)
{
	uint8 Local_au8Data[1] = { 0x42u };
	Can_PduType Local_stPdu = { 9u, 1u, 0x124u, Local_au8Data };
	VCan_Frame_t Local_stFrame;

	Test_u32TxCount = 0u;
	TEST_CHECK(Can_Write(TEST_HTH, &Local_stPdu) == E_OK);
	TEST_CHECK(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_STOPPED) == E_OK);
	Can_MainFunction_Write();
	TEST_CHECK(Test_u32TxCount == 0u);

	/*the frame sent before the stop is on the bus already; afterwards nothing goes out, and nothing is confirmed*/
	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1);
	TEST_CHECK(Can_Write(TEST_HTH, &Local_stPdu) == E_OK);
	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, 100u) == 0);
	Can_MainFunction_Write();
	TEST_CHECK(Test_u32TxCount == 0u);

	Test_u32RxCount = 0u;
	Test_vidPeerSends(0x100u, FALSE, 1u);
	Test_vidReadUntil(1u);
	TEST_CHECK(Test_u32RxCount == 0u);
}


/*[SWS_Can_91004, 91007, 91018, 00224, 00177] the getters and their pointer checks*/
static void Test_vidGetters(void)
{
	Can_ErrorStateType Local_enuError = CAN_ERRORSTATE_BUSOFF;
	Std_VersionInfoType Local_stVersion = { 0u, 0u, 0u, 0u, 0u };

	TEST_CHECK((Can_GetControllerErrorState(TEST_CONTROLLER, &Local_enuError) == E_OK) && (Local_enuError == CAN_ERRORSTATE_ACTIVE));
	TEST_DET_ERROR(Can_GetControllerErrorState(TEST_CONTROLLER, NULL_PTR), 0x11u, CAN_E_PARAM_POINTER);
	TEST_DET_ERROR(Can_GetControllerErrorState(3u, &Local_enuError), 0x11u, CAN_E_PARAM_CONTROLLER);
	TEST_DET_ERROR(Can_GetControllerMode(TEST_CONTROLLER, NULL_PTR), 0x12u, CAN_E_PARAM_POINTER);

	Can_GetVersionInfo(&Local_stVersion);
	TEST_CHECK((Local_stVersion.moduleID == 80u) && (Local_stVersion.vendorID == CAN_VENDOR_ID) && (Local_stVersion.sw_major_version == 1u));
	TEST_DET_ERROR((Can_GetVersionInfo(NULL_PTR), 0), 0x07u, CAN_E_PARAM_POINTER);
}


/*[SWS_Can_91012, 91009, 91010] Can_DeInit refuses a STARTED controller, then puts everything back to UNINIT*/
static void Test_vidDeInit(void)
{
	Can_ControllerStateType Local_enuMode;

	TEST_CHECK(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_STARTED) == E_OK);
	TEST_DET_ERROR((Can_DeInit(), 0), 0x10u, CAN_E_TRANSITION);

	TEST_CHECK(Can_SetControllerMode(TEST_CONTROLLER, CAN_CS_STOPPED) == E_OK);
	Can_DeInit();
	TEST_DET_ERROR(Can_GetControllerMode(TEST_CONTROLLER, &Local_enuMode), 0x12u, CAN_E_UNINIT);

	/*and Can_Init works again*/
	Can_Init(NULL_PTR);
	TEST_CHECK((Can_GetControllerMode(TEST_CONTROLLER, &Local_enuMode) == E_OK) && (Local_enuMode == CAN_CS_STOPPED));
}


int main(void)
{
	Det_Init(NULL_PTR);
	TEST_CHECK(VCan_Open(&Test_stPeer) == E_OK);

	Test_vidBeforeInit();
	Test_vidInit();
	Test_vidModes();
	Test_vidWrite();
	Test_vidWriteErrors();
	Test_vidReceive();
	Test_vidStopped();
	Test_vidGetters();
	Test_vidDeInit();

	VCan_Close(&Test_stPeer);

	return Test_s32Exit();
}
