/***************************************************************************************************
 * @file:           CanIf_Test.c
 * @brief:          This file contains the unit tests of CanIf on the real Can driver, built against test/fixtures/canif-loop.arxml
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * The test is the other ECU on the bus (its own VCan connection, VGT_VCAN_BUS picks a bus of its own). PduR and CanSM
 * are recorders. Det: development errors jump out of Det's stop through Test_DetHook, runtime errors are only counted
 * by Test_RuntimeHook (Det_ReportRuntimeError returns).
 */

/******************* Includes *******************/

#include <setjmp.h>
#include <string.h>
#include <time.h>

#include "CanIf.h"
#include "CanIf_Can.h"
#include "Can.h"
#include "PduR_CanIf.h"
#include "CanSM_CanIf.h"
#include "Det.h"
#include "Det_Externals.h"
#include "VCan.h"
#include "Test.h"


/******************* Defines *******************/

/*canif-loop.arxml: Tx L-PDU 0 (0x100, 2 bytes, PduR destination 0), Rx L-PDU 0 (0x100 on HRH 1, 2 bytes, PduR source 1)*/
#define TEST_TX_PDU                     0u
#define TEST_CONTROLLER                 0u
#define TEST_HRH                        1u
#define TEST_PDUR_TX_ID                 0u
#define TEST_PDUR_RX_ID                 1u
#define TEST_CAN_ID                     0x100u

#define TEST_MAX_CALLS                  16u
#define TEST_WAIT_MS                    500u

/*expects one call to raise exactly this development error of CanIf; Det_Init again afterwards, the escape leaves Det busy*/
#define TEST_DET_ERROR(Call, ApiId, ErrorId) \
	do \
	{ \
		Det_Init(NULL_PTR); \
		Test_u32DetCalls = 0u; \
		if (setjmp(Test_Escape) == 0) \
		{ \
			(void)(Call); \
		} \
		TEST_CHECK((Test_u32DetCalls == 1u) && (Test_u16DetModule == 60u) && (Test_u8DetApi == (ApiId)) && (Test_u8DetError == (ErrorId))); \
		Det_Init(NULL_PTR); \
	} while (0)


/******************* Globals *******************/

static jmp_buf Test_Escape;
static unsigned int Test_u32DetCalls = 0u;
static uint16 Test_u16DetModule;
static uint8 Test_u8DetApi;
static uint8 Test_u8DetError;

/*the last runtime error and how many came*/
static unsigned int Test_u32RuntimeCalls = 0u;
static uint8 Test_u8RuntimeError;

/*what PduR and CanSM heard*/
static PduIdType Test_aRxId[TEST_MAX_CALLS];
static PduLengthType Test_au32RxLength[TEST_MAX_CALLS];
static unsigned int Test_u32RxCount = 0u;
static PduIdType Test_aTxId[TEST_MAX_CALLS];
static Std_ReturnType Test_au8TxResult[TEST_MAX_CALLS];
static unsigned int Test_u32TxCount = 0u;
static Can_ControllerStateType Test_enuLastMode = CAN_CS_UNINIT;
static unsigned int Test_u32ModeCount = 0u;
static unsigned int Test_u32BusOffCount = 0u;

/*the other ECU*/
static VCan_Bus_t Test_stPeer;


/******************* Det, PduR and CanSM *******************/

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


Std_ReturnType Test_RuntimeHook(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	(void)Copy_u16ModuleId;
	(void)Copy_u8InstanceId;
	(void)Copy_u8ApiId;
	Test_u32RuntimeCalls++;
	Test_u8RuntimeError = Copy_u8ErrorId;

	return E_OK;
}


void PduR_CanIfRxIndication(PduIdType RxPduId, const PduInfoType *PduInfoPtr)
{
	if (Test_u32RxCount < TEST_MAX_CALLS)
	{
		Test_aRxId[Test_u32RxCount] = RxPduId;
		Test_au32RxLength[Test_u32RxCount] = PduInfoPtr->SduLength;
	}

	Test_u32RxCount++;
}


void PduR_CanIfTxConfirmation(PduIdType TxPduId, Std_ReturnType result)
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
	Test_enuLastMode = ControllerMode;
	Test_u32ModeCount++;
}


void CanSM_ControllerBusOff(uint8 ControllerId)
{
	(void)ControllerId;
	Test_u32BusOffCount++;
}


/******************* Helpers *******************/

/*the end of a wait of Copy_u32Ms from now*/
static clock_t Test_stDeadline(unsigned int Copy_u32Ms)
{
	return clock() + (clock_t)(((double)Copy_u32Ms * (double)CLOCKS_PER_SEC) / 1000.0);
}


/*runs Can_MainFunction_Read until PduR got Copy_u32Count indications in total, or the wait is over*/
static void Test_vidReadUntil(unsigned int Copy_u32Count, unsigned int Copy_u32Ms)
{
	clock_t Local_stEnd = Test_stDeadline(Copy_u32Ms);

	while ((Test_u32RxCount < Copy_u32Count) && (clock() < Local_stEnd))
	{
		Can_MainFunction_Read();
	}
}


/*the other ECU sends 0x100 with Copy_u8Dlc bytes*/
static void Test_vidPeerSends(uint8 Copy_u8Dlc)
{
	VCan_Frame_t Local_stFrame;

	(void)memset(&Local_stFrame, 0, sizeof(Local_stFrame));
	Local_stFrame.u32Id = TEST_CAN_ID;
	Local_stFrame.u8Dlc = Copy_u8Dlc;
	TEST_CHECK(VCan_Send(&Test_stPeer, &Local_stFrame) == E_OK);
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


/*starts the controller like CanSM will: request, let Can report it, then the PDU mode*/
static void Test_vidStart(CanIf_PduModeType Copy_enuPduMode)
{
	TEST_CHECK(CanIf_SetControllerMode(TEST_CONTROLLER, CAN_CS_STARTED) == E_OK);
	Can_MainFunction_Mode();
	TEST_CHECK(CanIf_SetPduMode(TEST_CONTROLLER, Copy_enuPduMode) == E_OK);
}


/******************* Tests *******************/

/*[SWS_CANIF_00661, 00421, BSW_00050] before CanIf_Init: services refused, callbacks ignored, a foreign config set refused*/
static void Test_vidBeforeInit(void)
{
	uint8 Local_au8Data[2] = { 1u, 2u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	Can_HwType Local_stMailbox = { TEST_CAN_ID, TEST_HRH, TEST_CONTROLLER };

	TEST_DET_ERROR(CanIf_Transmit(TEST_TX_PDU, &Local_stPdu), 0x49u, CANIF_E_UNINIT);
	TEST_DET_ERROR(CanIf_SetPduMode(TEST_CONTROLLER, CANIF_ONLINE), 0x09u, CANIF_E_UNINIT);

	CanIf_RxIndication(&Local_stMailbox, &Local_stPdu);
	CanIf_TxConfirmation(TEST_TX_PDU);
	TEST_CHECK((Test_u32RxCount == 0u) && (Test_u32TxCount == 0u));

	TEST_DET_ERROR((CanIf_Init((const CanIf_ConfigType *)(const void *)&Local_stPdu), 0), 0x01u, CANIF_E_INIT_FAILED);
	TEST_DET_ERROR(CanIf_SetPduMode(TEST_CONTROLLER, CANIF_ONLINE), 0x09u, CANIF_E_UNINIT);
}


/*[SWS_CANIF_00864, 00382, 00874] after CanIf_Init the channel is OFFLINE; ONLINE needs a STARTED controller*/
static void Test_vidOffline(void)
{
	uint8 Local_au8Data[2] = { 1u, 2u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	CanIf_PduModeType Local_enuMode = CANIF_ONLINE;

	CanIf_Init(&CanIf_Config);
	TEST_CHECK((CanIf_GetPduMode(TEST_CONTROLLER, &Local_enuMode) == E_OK) && (Local_enuMode == CANIF_OFFLINE));

	Test_u32RuntimeCalls = 0u;
	TEST_CHECK(CanIf_Transmit(TEST_TX_PDU, &Local_stPdu) == E_NOT_OK);
	TEST_CHECK((Test_u32RuntimeCalls == 1u) && (Test_u8RuntimeError == CANIF_E_STOPPED));

	TEST_CHECK(CanIf_SetPduMode(TEST_CONTROLLER, CANIF_ONLINE) == E_NOT_OK);
}


/*[SWS_CANIF_00308, 00711] the controller request goes to Can, its report comes back through CanIf to CanSM*/
static void Test_vidControllerMode(void)
{
	Can_ControllerStateType Local_enuMode = CAN_CS_UNINIT;
	CanIf_PduModeType Local_enuPduMode = CANIF_OFFLINE;

	Test_vidStart(CANIF_ONLINE);
	TEST_CHECK((Test_u32ModeCount == 1u) && (Test_enuLastMode == CAN_CS_STARTED));
	TEST_CHECK((CanIf_GetControllerMode(TEST_CONTROLLER, &Local_enuMode) == E_OK) && (Local_enuMode == CAN_CS_STARTED));
	TEST_CHECK((CanIf_GetPduMode(TEST_CONTROLLER, &Local_enuPduMode) == E_OK) && (Local_enuPduMode == CANIF_ONLINE));
}


/*[SWS_CANIF_00318, 00243, 00162, 00383, 00894, 00893] Transmit -> Can_Write -> the bus, the confirmation back to PduR*/
static void Test_vidTransmit(void)
{
	uint8 Local_au8Data[9] = { 0x11u, 0x22u, 0x33u, 0u, 0u, 0u, 0u, 0u, 0u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	PduInfoType Local_stLonger = { Local_au8Data, NULL_PTR, 3u };
	PduInfoType Local_stTooLong = { Local_au8Data, NULL_PTR, 9u };
	VCan_Frame_t Local_stFrame;

	Test_u32TxCount = 0u;
	TEST_CHECK(CanIf_Transmit(TEST_TX_PDU, &Local_stPdu) == E_OK);
	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1);
	TEST_CHECK((Local_stFrame.u32Id == TEST_CAN_ID) && (Local_stFrame.bExtended == FALSE) && (Local_stFrame.u8Dlc == 2u) && (Local_stFrame.au8Data[1] == 0x22u));

	/*Can is still busy with it: no Tx buffering, so E_NOT_OK*/
	TEST_CHECK(CanIf_Transmit(TEST_TX_PDU, &Local_stPdu) == E_NOT_OK);

	Can_MainFunction_Write();
	TEST_CHECK((Test_u32TxCount == 1u) && (Test_aTxId[0] == TEST_PDUR_TX_ID) && (Test_au8TxResult[0] == E_OK));

	/*longer than the Pdu, with truncation on: only the Pdu's 2 bytes go out*/
	TEST_CHECK(CanIf_Transmit(TEST_TX_PDU, &Local_stLonger) == E_OK);
	TEST_CHECK((Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1) && (Local_stFrame.u8Dlc == 2u));
	Can_MainFunction_Write();
	TEST_CHECK(Test_u32TxCount == 2u);

	/*more than a classic CAN frame holds: a runtime error*/
	Test_u32RuntimeCalls = 0u;
	TEST_CHECK(CanIf_Transmit(TEST_TX_PDU, &Local_stTooLong) == E_NOT_OK);
	TEST_CHECK((Test_u32RuntimeCalls == 1u) && (Test_u8RuntimeError == CANIF_E_DATA_LENGTH_MISMATCH));
}


/*[SWS_CANIF_00135, 00829, 00026, 00168, 00389] received frames up to PduR with the received length; too short is dropped*/
static void Test_vidReceive(void)
{
	uint8 Local_au8Data[2] = { 0u, 0u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	Can_HwType Local_stOtherId = { 0x101u, TEST_HRH, TEST_CONTROLLER };

	Test_u32RxCount = 0u;
	Test_u32RuntimeCalls = 0u;

	/*2 bytes, then 1 (too short for the 2 byte Pdu), then 3 (longer is fine, PduR gets 3)*/
	Test_vidPeerSends(2u);
	Test_vidPeerSends(1u);
	Test_vidPeerSends(3u);
	Test_vidReadUntil(2u, TEST_WAIT_MS);

	TEST_CHECK(Test_u32RxCount == 2u);
	TEST_CHECK((Test_aRxId[0] == TEST_PDUR_RX_ID) && (Test_au32RxLength[0] == 2u));
	TEST_CHECK((Test_aRxId[1] == TEST_PDUR_RX_ID) && (Test_au32RxLength[1] == 3u));
	TEST_CHECK((Test_u32RuntimeCalls == 1u) && (Test_u8RuntimeError == CANIF_E_INVALID_DATA_LENGTH));

	/*the software filter: an id no Rx L-PDU of this HRH has*/
	CanIf_RxIndication(&Local_stOtherId, &Local_stPdu);
	TEST_CHECK(Test_u32RxCount == 2u);
}


/*[SWS_CANIF_00317, 00489, 00073] TX_OFFLINE: no sending, no confirmations, but receiving; OFFLINE: nothing*/
static void Test_vidPduModes(void)
{
	uint8 Local_au8Data[2] = { 1u, 2u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	VCan_Frame_t Local_stFrame;

	/*a frame on its way when the channel goes TX_OFFLINE: Can confirms it, PduR doesn't hear about it*/
	Test_u32TxCount = 0u;
	TEST_CHECK(CanIf_Transmit(TEST_TX_PDU, &Local_stPdu) == E_OK);
	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1);
	TEST_CHECK(CanIf_SetPduMode(TEST_CONTROLLER, CANIF_TX_OFFLINE) == E_OK);
	Can_MainFunction_Write();
	TEST_CHECK(Test_u32TxCount == 0u);

	Test_u32RuntimeCalls = 0u;
	TEST_CHECK(CanIf_Transmit(TEST_TX_PDU, &Local_stPdu) == E_NOT_OK);
	TEST_CHECK(Test_u32RuntimeCalls == 0u);

	Test_u32RxCount = 0u;
	Test_vidPeerSends(2u);
	Test_vidReadUntil(1u, TEST_WAIT_MS);
	TEST_CHECK(Test_u32RxCount == 1u);

	TEST_CHECK(CanIf_SetPduMode(TEST_CONTROLLER, CANIF_OFFLINE) == E_OK);
	Test_vidPeerSends(2u);
	Test_vidReadUntil(2u, 100u);
	TEST_CHECK(Test_u32RxCount == 1u);
}


/*[SWS_CANIF_00866, 00739, 00865] STOPPED: TX_OFFLINE and the outstanding confirmation fails; SLEEP: OFFLINE*/
static void Test_vidStopped(void)
{
	uint8 Local_au8Data[2] = { 1u, 2u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	CanIf_PduModeType Local_enuMode = CANIF_ONLINE;
	VCan_Frame_t Local_stFrame;

	TEST_CHECK(CanIf_SetPduMode(TEST_CONTROLLER, CANIF_ONLINE) == E_OK);
	Test_u32TxCount = 0u;
	TEST_CHECK(CanIf_Transmit(TEST_TX_PDU, &Local_stPdu) == E_OK);
	TEST_CHECK(Test_s32PeerGets(&Local_stFrame, TEST_WAIT_MS) == 1);

	TEST_CHECK(CanIf_SetControllerMode(TEST_CONTROLLER, CAN_CS_STOPPED) == E_OK);
	TEST_CHECK((CanIf_GetPduMode(TEST_CONTROLLER, &Local_enuMode) == E_OK) && (Local_enuMode == CANIF_TX_OFFLINE));
	Can_MainFunction_Mode();
	TEST_CHECK((Test_u32TxCount == 1u) && (Test_aTxId[0] == TEST_PDUR_TX_ID) && (Test_au8TxResult[0] == E_NOT_OK));
	TEST_CHECK(Test_enuLastMode == CAN_CS_STOPPED);

	TEST_CHECK(CanIf_SetControllerMode(TEST_CONTROLLER, CAN_CS_SLEEP) == E_OK);
	TEST_CHECK((CanIf_GetPduMode(TEST_CONTROLLER, &Local_enuMode) == E_OK) && (Local_enuMode == CANIF_OFFLINE));
	TEST_CHECK(CanIf_SetControllerMode(TEST_CONTROLLER, CAN_CS_STOPPED) == E_OK);
	Can_MainFunction_Mode();
}


/*[SWS_CANIF_00724, 00866] a bus-off goes to CanSM, the channel only receives*/
static void Test_vidBusOff(void)
{
	CanIf_PduModeType Local_enuMode = CANIF_OFFLINE;

	Test_vidStart(CANIF_ONLINE);
	CanIf_ControllerBusOff(TEST_CONTROLLER);
	TEST_CHECK(Test_u32BusOffCount == 1u);
	TEST_CHECK((CanIf_GetPduMode(TEST_CONTROLLER, &Local_enuMode) == E_OK) && (Local_enuMode == CANIF_TX_OFFLINE));
}


/*the development errors of SWS_CANIF chapter 8*/
static void Test_vidDevelopmentErrors(void)
{
	uint8 Local_au8Data[2] = { 0u, 0u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	PduInfoType Local_stNoData = { NULL_PTR, NULL_PTR, 2u };
	Can_HwType Local_stBadHrh = { TEST_CAN_ID, 5u, TEST_CONTROLLER };
	Can_HwType Local_stBadId = { 0x20000100uL, TEST_HRH, TEST_CONTROLLER };
	Can_ErrorStateType Local_enuError = CAN_ERRORSTATE_BUSOFF;
	Std_VersionInfoType Local_stVersion = { 0u, 0u, 0u, 0u, 0u };

	TEST_DET_ERROR(CanIf_SetControllerMode(3u, CAN_CS_STARTED), 0x03u, CANIF_E_PARAM_CONTROLLERID);
	TEST_DET_ERROR(CanIf_SetControllerMode(TEST_CONTROLLER, CAN_CS_UNINIT), 0x03u, CANIF_E_PARAM_CTRLMODE);
	TEST_DET_ERROR(CanIf_GetControllerMode(3u, NULL_PTR), 0x04u, CANIF_E_PARAM_CONTROLLERID);
	TEST_DET_ERROR(CanIf_GetControllerMode(TEST_CONTROLLER, NULL_PTR), 0x04u, CANIF_E_PARAM_POINTER);
	TEST_DET_ERROR(CanIf_SetPduMode(TEST_CONTROLLER, CANIF_TX_OFFLINE_ACTIVE), 0x09u, CANIF_E_PARAM_PDU_MODE);
	TEST_DET_ERROR(CanIf_GetPduMode(TEST_CONTROLLER, NULL_PTR), 0x0Au, CANIF_E_PARAM_POINTER);
	TEST_DET_ERROR(CanIf_Transmit(7u, &Local_stPdu), 0x49u, CANIF_E_INVALID_TXPDUID);
	TEST_DET_ERROR(CanIf_Transmit(TEST_TX_PDU, NULL_PTR), 0x49u, CANIF_E_PARAM_POINTER);
	TEST_DET_ERROR(CanIf_Transmit(TEST_TX_PDU, &Local_stNoData), 0x49u, CANIF_E_PARAM_POINTER);
	TEST_DET_ERROR((CanIf_TxConfirmation(7u), 0), 0x13u, CANIF_E_PARAM_LPDU);
	TEST_DET_ERROR((CanIf_RxIndication(NULL_PTR, &Local_stPdu), 0), 0x14u, CANIF_E_PARAM_POINTER);
	TEST_DET_ERROR((CanIf_RxIndication(&Local_stBadHrh, &Local_stPdu), 0), 0x14u, CANIF_E_PARAM_HOH);
	TEST_DET_ERROR((CanIf_RxIndication(&Local_stBadId, &Local_stPdu), 0), 0x14u, CANIF_E_PARAM_CANID);
	TEST_DET_ERROR((CanIf_ControllerModeIndication(3u, CAN_CS_STARTED), 0), 0x17u, CANIF_E_PARAM_CONTROLLERID);
	TEST_DET_ERROR((CanIf_ControllerBusOff(3u), 0), 0x16u, CANIF_E_PARAM_CONTROLLERID);
	TEST_DET_ERROR(CanIf_GetControllerErrorState(TEST_CONTROLLER, NULL_PTR), 0x4Bu, CANIF_E_PARAM_POINTER);
	TEST_DET_ERROR((CanIf_GetVersionInfo(NULL_PTR), 0), 0x0Bu, CANIF_E_PARAM_POINTER);

	TEST_CHECK((CanIf_GetControllerErrorState(TEST_CONTROLLER, &Local_enuError) == E_OK) && (Local_enuError == CAN_ERRORSTATE_ACTIVE));
	CanIf_GetVersionInfo(&Local_stVersion);
	TEST_CHECK((Local_stVersion.moduleID == 60u) && (Local_stVersion.vendorID == CANIF_VENDOR_ID));
}


int main(void)
{
	Det_Init(NULL_PTR);
	Can_Init(NULL_PTR);
	TEST_CHECK(VCan_Open(&Test_stPeer) == E_OK);

	Test_vidBeforeInit();
	Test_vidOffline();
	Test_vidControllerMode();
	Test_vidTransmit();
	Test_vidReceive();
	Test_vidPduModes();
	Test_vidStopped();
	Test_vidBusOff();
	Test_vidDevelopmentErrors();

	VCan_Close(&Test_stPeer);

	return Test_s32Exit();
}
