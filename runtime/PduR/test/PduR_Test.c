/***************************************************************************************************
 * @file:           PduR_Test.c
 * @brief:          This file contains the unit tests of PduR on the real CanIf and Can, built against test/fixtures/canif-loop.arxml
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:53 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * The test is the other ECU on the bus (VGT_VCAN_BUS picks a bus of its own). Com and CanSM are recorders. Development
 * errors jump out of Det's stop through Test_DetHook.
 */

/******************* Includes *******************/

#include <setjmp.h>
#include <string.h>
#include <time.h>

#include "PduR.h"
#include "PduR_Com.h"
#include "PduR_CanIf.h"
#include "CanIf.h"
#include "Can.h"
#include "Com.h"
#include "CanSM_CanIf.h"
#include "Det.h"
#include "Det_Externals.h"
#include "VCan.h"
#include "Test.h"


/******************* Defines *******************/

/*canif-loop.arxml: source 0 Com -> CanIf Tx L-PDU 0 (destination 0, confirmed to Com I-PDU 1), source 1 CanIf -> Com I-PDU 0*/
#define TEST_SRC_FROM_COM               0u
#define TEST_SRC_FROM_CANIF             1u
#define TEST_DEST_TO_CANIF              0u
#define TEST_DEST_TO_COM                1u
#define TEST_COM_TX_IPDU                1u
#define TEST_COM_RX_IPDU                0u
#define TEST_CONTROLLER                 0u
#define TEST_CAN_ID                     0x100u

#define TEST_MAX_CALLS                  16u
#define TEST_WAIT_MS                    500u

/*expects one call to raise exactly this development error of PduR, with the caller as instance [SWS_PduR_00824]*/
#define TEST_DET_ERROR(Call, InstanceId, ApiId, ErrorId) \
	do \
	{ \
		Det_Init(NULL_PTR); \
		Test_u32DetCalls = 0u; \
		if (setjmp(Test_Escape) == 0) \
		{ \
			(void)(Call); \
		} \
		TEST_CHECK((Test_u32DetCalls == 1u) && (Test_u16DetModule == 51u) && (Test_u8DetInstance == (InstanceId)) && (Test_u8DetApi == (ApiId)) && (Test_u8DetError == (ErrorId))); \
		Det_Init(NULL_PTR); \
	} while (0)


/******************* Globals *******************/

static jmp_buf Test_Escape;
static unsigned int Test_u32DetCalls = 0u;
static uint16 Test_u16DetModule;
static uint8 Test_u8DetInstance;
static uint8 Test_u8DetApi;
static uint8 Test_u8DetError;

/*what Com heard*/
static PduIdType Test_aRxId[TEST_MAX_CALLS];
static PduLengthType Test_au32RxLength[TEST_MAX_CALLS];
static uint8 Test_au8RxFirst[TEST_MAX_CALLS];
static unsigned int Test_u32RxCount = 0u;
static PduIdType Test_aTxId[TEST_MAX_CALLS];
static Std_ReturnType Test_au8TxResult[TEST_MAX_CALLS];
static unsigned int Test_u32TxCount = 0u;

/*the other ECU*/
static VCan_Bus_t Test_stPeer;


/******************* Det, Com and CanSM *******************/

Std_ReturnType Test_DetHook(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	Test_u32DetCalls++;
	Test_u16DetModule = Copy_u16ModuleId;
	Test_u8DetInstance = Copy_u8InstanceId;
	Test_u8DetApi = Copy_u8ApiId;
	Test_u8DetError = Copy_u8ErrorId;
	longjmp(Test_Escape, 1);

	return E_OK;
}


Std_ReturnType Test_RuntimeHook(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	(void)Copy_u16ModuleId;
	(void)Copy_u8InstanceId;
	(void)Copy_u8ApiId;
	(void)Copy_u8ErrorId;

	return E_OK;
}


void Com_RxIndication(PduIdType RxPduId, const PduInfoType *PduInfoPtr)
{
	if (Test_u32RxCount < TEST_MAX_CALLS)
	{
		Test_aRxId[Test_u32RxCount] = RxPduId;
		Test_au32RxLength[Test_u32RxCount] = PduInfoPtr->SduLength;
		Test_au8RxFirst[Test_u32RxCount] = PduInfoPtr->SduDataPtr[0];
	}

	Test_u32RxCount++;
}


void Com_TxConfirmation(PduIdType TxPduId, Std_ReturnType result)
{
	if (Test_u32TxCount < TEST_MAX_CALLS)
	{
		Test_aTxId[Test_u32TxCount] = TxPduId;
		Test_au8TxResult[Test_u32TxCount] = result;
	}

	Test_u32TxCount++;
}


void CanSM_ControllerModeIndication(uint8 ControllerId, Can_ControllerStateType ControllerMode)
{
	(void)ControllerId;
	(void)ControllerMode;
}


void CanSM_ControllerBusOff(uint8 ControllerId)
{
	(void)ControllerId;
}


/******************* Helpers *******************/

/*the end of a wait of Copy_u32Ms from now*/
static clock_t Test_stDeadline(unsigned int Copy_u32Ms)
{
	return clock() + (clock_t)(((double)Copy_u32Ms * (double)CLOCKS_PER_SEC) / 1000.0);
}


/*runs Can_MainFunction_Read until Com got Copy_u32Count indications in total, or the wait is over*/
static void Test_vidReadUntil(unsigned int Copy_u32Count, unsigned int Copy_u32Ms)
{
	clock_t Local_stEnd = Test_stDeadline(Copy_u32Ms);

	while ((Test_u32RxCount < Copy_u32Count) && (clock() < Local_stEnd))
	{
		Can_MainFunction_Read();
	}
}


/*the other ECU waits for one frame, 1 when it came*/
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

/*[SWS_PduR_00119, 00100, BSW_00050] before PduR_Init nothing routes; a foreign config set is refused*/
static void Test_vidBeforeInit(void)
{
	uint8 Local_au8Data[2] = { 1u, 2u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };

	TEST_DET_ERROR(PduR_ComTransmit(TEST_SRC_FROM_COM, &Local_stPdu), 50u, 0x49u, PDUR_E_UNINIT);
	TEST_DET_ERROR((PduR_CanIfRxIndication(TEST_SRC_FROM_CANIF, &Local_stPdu), 0), 60u, 0x42u, PDUR_E_UNINIT);
	TEST_DET_ERROR((PduR_CanIfTxConfirmation(TEST_DEST_TO_CANIF, E_OK), 0), 60u, 0x40u, PDUR_E_UNINIT);
	TEST_DET_ERROR(PduR_GetConfigurationId(), 0u, 0xF2u, PDUR_E_UNINIT);
	TEST_DET_ERROR((PduR_Init((const PduR_PBConfigType *)(const void *)&Local_stPdu), 0), 0u, 0xF0u, PDUR_E_INIT_FAILED);
	TEST_CHECK((Test_u32RxCount == 0u) && (Test_u32TxCount == 0u));
}


/*[SWS_PduR_00334, 00280, 00100] PduR_Init once, then the configuration id*/
static void Test_vidInit(void)
{
	PduR_Init(&PduR_Config);
	TEST_CHECK(PduR_GetConfigurationId() == 0u);
	TEST_DET_ERROR((PduR_Init(NULL_PTR), 0), 0u, 0xF0u, PDUR_E_UNINIT);
}


/*[SWS_PduR_00625, 00626, 00627] Com's I-PDU goes to CanIf and onto the bus, CanIf's result and its confirmation come back*/
static void Test_vidTransmit(void)
{
	uint8 Local_au8Data[2] = { 0x5Au, 0xA5u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	VCan_Frame_t Local_stFrame;

	Test_u32TxCount = 0u;
	TEST_CHECK(PduR_ComTransmit(TEST_SRC_FROM_COM, &Local_stPdu) == E_OK);
	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1);
	TEST_CHECK((Local_stFrame.u32Id == TEST_CAN_ID) && (Local_stFrame.u8Dlc == 2u) && (Local_stFrame.au8Data[0] == 0x5Au));

	/*Can still waits for its confirmation, CanIf says E_NOT_OK: PduR passes it on [SWS_PduR_00626]*/
	TEST_CHECK(PduR_ComTransmit(TEST_SRC_FROM_COM, &Local_stPdu) == E_NOT_OK);

	Can_MainFunction_Write();
	TEST_CHECK((Test_u32TxCount == 1u) && (Test_aTxId[0] == TEST_COM_TX_IPDU) && (Test_au8TxResult[0] == E_OK));
}


/*[SWS_PduR_00621, 00744] a received I-PDU goes to its Com I-PDU, any length*/
static void Test_vidReceive(void)
{
	VCan_Frame_t Local_stFrame;

	(void)memset(&Local_stFrame, 0, sizeof(Local_stFrame));
	Local_stFrame.u32Id = TEST_CAN_ID;
	Local_stFrame.u8Dlc = 3u;
	Local_stFrame.au8Data[0] = 0x42u;

	Test_u32RxCount = 0u;
	TEST_CHECK(VCan_Send(&Test_stPeer, &Local_stFrame) == E_OK);
	Test_vidReadUntil(1u, TEST_WAIT_MS);

	TEST_CHECK((Test_u32RxCount == 1u) && (Test_aRxId[0] == TEST_COM_RX_IPDU) && (Test_au32RxLength[0] == 3u) && (Test_au8RxFirst[0] == 0x42u));
}


/*[ECUC_PduR_00339, SWS_PduR_00627] no confirmation for a destination without one; E_NOT_OK goes up unchanged*/
static void Test_vidConfirmations(void)
{
	uint8 Local_au8Data[2] = { 1u, 2u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	VCan_Frame_t Local_stFrame;

	Test_u32TxCount = 0u;
	PduR_CanIfTxConfirmation(TEST_DEST_TO_COM, E_OK);
	TEST_CHECK(Test_u32TxCount == 0u);

	/*a frame on its way when the controller stops: CanIf reports E_NOT_OK, Com gets E_NOT_OK*/
	TEST_CHECK(PduR_ComTransmit(TEST_SRC_FROM_COM, &Local_stPdu) == E_OK);
	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1);
	TEST_CHECK(CanIf_SetControllerMode(TEST_CONTROLLER, CAN_CS_STOPPED) == E_OK);
	Can_MainFunction_Mode();
	TEST_CHECK((Test_u32TxCount == 1u) && (Test_aTxId[0] == TEST_COM_TX_IPDU) && (Test_au8TxResult[0] == E_NOT_OK));
}


/*[SWS_PduR_00221, 00824] ids from the wrong module or out of range, NULL pointers*/
static void Test_vidDevelopmentErrors(void)
{
	uint8 Local_au8Data[2] = { 0u, 0u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	Std_VersionInfoType Local_stVersion = { 0u, 0u, 0u, 0u, 0u };

	TEST_DET_ERROR(PduR_ComTransmit(TEST_SRC_FROM_CANIF, &Local_stPdu), 50u, 0x49u, PDUR_E_PDU_ID_INVALID);
	TEST_DET_ERROR(PduR_ComTransmit(7u, &Local_stPdu), 50u, 0x49u, PDUR_E_PDU_ID_INVALID);
	TEST_DET_ERROR(PduR_ComTransmit(TEST_SRC_FROM_COM, NULL_PTR), 50u, 0x49u, PDUR_E_PARAM_POINTER);
	TEST_DET_ERROR((PduR_CanIfRxIndication(TEST_SRC_FROM_COM, &Local_stPdu), 0), 60u, 0x42u, PDUR_E_PDU_ID_INVALID);
	TEST_DET_ERROR((PduR_CanIfRxIndication(TEST_SRC_FROM_CANIF, NULL_PTR), 0), 60u, 0x42u, PDUR_E_PARAM_POINTER);
	TEST_DET_ERROR((PduR_CanIfTxConfirmation(5u, E_OK), 0), 60u, 0x40u, PDUR_E_PDU_ID_INVALID);
	TEST_DET_ERROR((PduR_GetVersionInfo(NULL_PTR), 0), 0u, 0xF1u, PDUR_E_PARAM_POINTER);

	PduR_GetVersionInfo(&Local_stVersion);
	TEST_CHECK((Local_stVersion.moduleID == 51u) && (Local_stVersion.vendorID == PDUR_VENDOR_ID));
}


int main(void)
{
	Det_Init(NULL_PTR);
	Can_Init(NULL_PTR);
	CanIf_Init(NULL_PTR);
	TEST_CHECK(VCan_Open(&Test_stPeer) == E_OK);

	Test_vidBeforeInit();
	Test_vidInit();

	/*the channel the way CanSM will start it*/
	TEST_CHECK(CanIf_SetControllerMode(TEST_CONTROLLER, CAN_CS_STARTED) == E_OK);
	Can_MainFunction_Mode();
	TEST_CHECK(CanIf_SetPduMode(TEST_CONTROLLER, CANIF_ONLINE) == E_OK);

	Test_vidTransmit();
	Test_vidReceive();
	Test_vidConfirmations();
	Test_vidDevelopmentErrors();

	VCan_Close(&Test_stPeer);

	return Test_s32Exit();
}
