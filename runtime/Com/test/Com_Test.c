/***************************************************************************************************
 * @file:           Com_Test.c
 * @brief:          Unit test of the runtime's Com with the tables generated from com-loop.arxml, PduR and the RTE faked
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     10:49 AM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * The expected bytes come from the layouts of TPS_SystemTemplate R22-11: Figure 6.9 (big endian, MSB at 7/5, 2/10,
 * 8/1) on frame 0x100 and Figure 6.8 (little endian, LSB at 0/5, 5/10, 15/1) on LePdu. Each value was packed by
 * hand, bit by bit, before the test was run.
 */

/******************* Includes *******************/

#include <setjmp.h>

#include "Com.h"
#include "SchM_Com.h"
#include "PduR_Com.h"
#include "Rte_Cbk.h"
#include "Rte_Cfg.h"
#include "Det.h"
#include "Det_Externals.h"
#include "Test.h"


/******************* Defines *******************/

/*com-loop.arxml: I-PDUs and the PduR source SpeedPdu is sent with*/
#define TEST_RX_SPEED                   ComConf_ComIPdu_SpeedPduRx
#define TEST_TX_SPEED                   ComConf_ComIPdu_SpeedPdu
#define TEST_RX_LE                      ComConf_ComIPdu_LePdu
#define TEST_RX_DEFERRED                ComConf_ComIPdu_DeferredPdu
#define TEST_PDUR_SOURCE                0u

#define TEST_MAX_CALLS                  16u

/*expects one call to raise exactly this development error of Com [SWS_Com_00442]: module 50, instance 0*/
#define TEST_DET_ERROR(Call, ApiId, ErrorId) \
	do \
	{ \
		Det_Init(NULL_PTR); \
		Test_u32DetCalls = 0u; \
		if (setjmp(Test_Escape) == 0) \
		{ \
			(void)(Call); \
		} \
		TEST_CHECK((Test_u32DetCalls == 1u) && (Test_u16DetModule == 50u) && (Test_u8DetInstance == 0u) && (Test_u8DetApi == (ApiId)) && (Test_u8DetError == (ErrorId))); \
		Det_Init(NULL_PTR); \
	} while (0)


/******************* Globals *******************/

static jmp_buf Test_Escape;
static unsigned int Test_u32DetCalls = 0u;
static uint16 Test_u16DetModule;
static uint8 Test_u8DetInstance;
static uint8 Test_u8DetApi;
static uint8 Test_u8DetError;

/*what PduR got*/
static unsigned int Test_u32Sent = 0u;
static PduIdType Test_SentId;
static PduLengthType Test_SentLength;
static uint8 Test_au8Sent[2];

/*what the RTE heard*/
static CbkHandleIdType Test_aCallbacks[TEST_MAX_CALLS];
static unsigned int Test_u32Callbacks = 0u;


/******************* Det, PduR and the RTE *******************/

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


Std_ReturnType PduR_ComTransmit(PduIdType Copy_TxPduId, const PduInfoType *Copy_pPduInfo)
{
	Test_u32Sent++;
	Test_SentId = Copy_TxPduId;
	Test_SentLength = Copy_pPduInfo->SduLength;
	Test_au8Sent[0] = Copy_pPduInfo->SduDataPtr[0];
	Test_au8Sent[1] = Copy_pPduInfo->SduDataPtr[1];

	return E_OK;
}


void Rte_COMCbk(CbkHandleIdType Copy_ComUserCbkHandleId)
{
	if (Test_u32Callbacks < TEST_MAX_CALLS)
	{
		Test_aCallbacks[Test_u32Callbacks] = Copy_ComUserCbkHandleId;
	}

	Test_u32Callbacks++;
}


/******************* Helpers *******************/

/*one received I-PDU, as PduR passes it*/
static void Test_vidReceive(PduIdType Copy_Id, uint8 Copy_u8First, uint8 Copy_u8Second, PduLengthType Copy_Length)
{
	uint8 Local_au8Data[2];
	PduInfoType Local_stPdu;

	Local_au8Data[0] = Copy_u8First;
	Local_au8Data[1] = Copy_u8Second;
	Local_stPdu.SduDataPtr = Local_au8Data;
	Local_stPdu.MetaDataPtr = NULL_PTR;
	Local_stPdu.SduLength = Copy_Length;
	Com_RxIndication(Copy_Id, &Local_stPdu);
}


/******************* Tests *******************/

/*[SWS_Com_91014, 00819, 00665, BSW_00050] before Com_Init: COM_UNINIT, every service refused, nothing sent*/
static void Test_vidBeforeInit(void)
{
	uint8 Local_u8Value = 1u;
	uint8 Local_au8Data[2] = { 0u, 0u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };

	TEST_CHECK(Com_GetStatus() == COM_UNINIT);
	TEST_DET_ERROR(Com_SendSignal(ComConf_ComSignal_TxA, &Local_u8Value), 0x0Au, COM_E_UNINIT);
	TEST_DET_ERROR(Com_ReceiveSignal(ComConf_ComSignal_RxA, &Local_u8Value), 0x0Bu, COM_E_UNINIT);
	TEST_DET_ERROR((Com_RxIndication(TEST_RX_SPEED, &Local_stPdu), 0), 0x42u, COM_E_UNINIT);
	TEST_DET_ERROR((Com_TxConfirmation(TEST_TX_SPEED, E_OK), 0), 0x40u, COM_E_UNINIT);
	TEST_DET_ERROR((Com_DeInit(), 0), 0x02u, COM_E_UNINIT);
	TEST_DET_ERROR((Com_Init((const Com_ConfigType *)(const void *)&Local_stPdu), 0), 0x01u, COM_E_INIT_FAILED);

	/*[SWS_Com_00664, 00665] the main functions simply return*/
	Com_MainFunctionTx_MainTx();
	Com_MainFunctionRx_MainRx();
	TEST_CHECK((Test_u32Sent == 0u) && (Test_u32Callbacks == 0u) && (Com_GetStatus() == COM_UNINIT));
}


/*[SWS_Com_00217, 00015, 00098, 00840] after Com_Init: unused bits 1 (0xFF), signals 0, every I-PDU started*/
static void Test_vidInit(void)
{
	uint8 Local_u8Value = 0xFFu;
	sint16 Local_s16Value = 1;

	Com_Init(&Com_Config);
	TEST_CHECK(Com_GetStatus() == COM_INIT);

	/*no signal asked for a transmission yet*/
	Com_MainFunctionTx_MainTx();
	TEST_CHECK(Test_u32Sent == 0u);

	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxA, &Local_u8Value) == E_OK) && (Local_u8Value == 0u));
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxB, &Local_s16Value) == E_OK) && (Local_s16Value == 0));
}


/*[SWS_Com_00624, 00625, 00734, 00138, SWS_Com_00007] big endian, Figure 6.9: TxA 0x15 and TxB -3 give AF FB*/
static void Test_vidSend(void)
{
	uint8 Local_u8A = 0x15u;
	sint16 Local_s16B = -3;

	/*PENDING: stored, but no transmission*/
	TEST_CHECK(Com_SendSignal(ComConf_ComSignal_TxB, &Local_s16B) == E_OK);
	Com_MainFunctionTx_MainTx();
	TEST_CHECK(Test_u32Sent == 0u);

	/*[SWS_Com_00734] TRIGGERED_ON_CHANGE: a new value, the whole I-PDU in the next main function, with the pending TxB*/
	TEST_CHECK(Com_SendSignal(ComConf_ComSignal_TxA, &Local_u8A) == E_OK);
	TEST_CHECK(Test_u32Sent == 0u);
	Com_MainFunctionTx_MainTx();

	/*byte 0: TxA 10101 in bits 7..3, TxB bits 9..7 (111) in bits 2..0; byte 1: TxB bits 6..0 (1111101) in 7..1, bit 0 unused 1*/
	TEST_CHECK((Test_u32Sent == 1u) && (Test_SentId == TEST_PDUR_SOURCE) && (Test_SentLength == 2u));
	TEST_CHECK((Test_au8Sent[0] == 0xAFu) && (Test_au8Sent[1] == 0xFBu));

	/*sent once: no repetitions*/
	Com_MainFunctionTx_MainTx();
	TEST_CHECK(Test_u32Sent == 1u);

	/*the same value again: no transmission [SWS_Com_00734]*/
	TEST_CHECK(Com_SendSignal(ComConf_ComSignal_TxA, &Local_u8A) == E_OK);
	Com_MainFunctionTx_MainTx();
	TEST_CHECK(Test_u32Sent == 1u);

	/*only the lower 5 bits count [SWS_Com_00098]: 0x35 is 0x15 for a 5-bit signal, so no change either*/
	Local_u8A = 0x35u;
	TEST_CHECK(Com_SendSignal(ComConf_ComSignal_TxA, &Local_u8A) == E_OK);
	Com_MainFunctionTx_MainTx();
	TEST_CHECK(Test_u32Sent == 1u);

	/*a new value: TxA 00001 -> byte 0 = 00001 111*/
	Local_u8A = 0x01u;
	TEST_CHECK(Com_SendSignal(ComConf_ComSignal_TxA, &Local_u8A) == E_OK);
	Com_MainFunctionTx_MainTx();
	TEST_CHECK((Test_u32Sent == 2u) && (Test_au8Sent[0] == 0x0Fu) && (Test_au8Sent[1] == 0xFBu));

	/*[SWS_Com_00124] the confirmation is taken without an error*/
	Com_TxConfirmation(TEST_TX_SPEED, E_OK);
}


/*[SWS_Com_00123, 00300, 00631, 00008, 91019] big endian back: AF FB is RxA 0x15, RxB -3 (sign extended), RxC TRUE*/
static void Test_vidReceiveBigEndian(void)
{
	uint8 Local_u8A = 0u;
	sint16 Local_s16B = 0;
	boolean Local_bC = FALSE;

	Test_u32Callbacks = 0u;
	Test_vidReceive(TEST_RX_SPEED, 0xAFu, 0xFBu, 2u);

	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxA, &Local_u8A) == E_OK) && (Local_u8A == 0x15u));
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxB, &Local_s16B) == E_OK) && (Local_s16B == -3));
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxC, &Local_bC) == E_OK) && (Local_bC == TRUE));

	/*IMMEDIATE: the RTE heard of A (0) and B (1) inside Com_RxIndication; C has no ComUser*/
	TEST_CHECK((Test_u32Callbacks == 2u) && (Test_aCallbacks[0] == RteConf_ComUserSignal_A) && (Test_aCallbacks[1] == RteConf_ComUserSignal_B));

	/*a positive 10-bit value isn't extended: 0x1FF (bits 2..0 = 011, 7..1 = 1111111) is 511*/
	Test_vidReceive(TEST_RX_SPEED, 0x03u, 0xFEu, 2u);
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxB, &Local_s16B) == E_OK) && (Local_s16B == 511));
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxC, &Local_bC) == E_OK) && (Local_bC == FALSE));
}


/*[SWS_Com_00574] a short I-PDU: only the signals that came completely are stored and notified*/
static void Test_vidReceiveShort(void)
{
	uint8 Local_u8A = 0u;
	sint16 Local_s16B = 0;

	Test_vidReceive(TEST_RX_SPEED, 0xAFu, 0xFBu, 2u);
	Test_u32Callbacks = 0u;

	/*one byte: RxA (01010 in bits 7..3) is complete, RxB needs byte 1 and keeps -3*/
	Test_vidReceive(TEST_RX_SPEED, 0x50u, 0x00u, 1u);
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxA, &Local_u8A) == E_OK) && (Local_u8A == 0x0Au));
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_RxB, &Local_s16B) == E_OK) && (Local_s16B == -3));
	TEST_CHECK((Test_u32Callbacks == 1u) && (Test_aCallbacks[0] == RteConf_ComUserSignal_A));
}


/*[SWS_Com_00007] little endian, Figure 6.8: LeA 0x13, LeB 0x2A5, LeC 1 are B3 D4*/
static void Test_vidReceiveLittleEndian(void)
{
	uint8 Local_u8A = 0u;
	uint16 Local_u16B = 0u;
	boolean Local_bC = FALSE;

	Test_u32Callbacks = 0u;

	/*byte 0: LeB bits 2..0 (101) in 7..5, LeA 10011 in 4..0; byte 1: LeC in 7, LeB bits 9..3 (1010100) in 6..0*/
	Test_vidReceive(TEST_RX_LE, 0xB3u, 0xD4u, 2u);
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_LeA, &Local_u8A) == E_OK) && (Local_u8A == 0x13u));
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_LeB, &Local_u16B) == E_OK) && (Local_u16B == 0x2A5u));
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_LeC, &Local_bC) == E_OK) && (Local_bC == TRUE));
	TEST_CHECK((Test_u32Callbacks == 1u) && (Test_aCallbacks[0] == RteConf_ComUserSignal_LeB));
}


/*[SWS_Com_00301, 00398] DEFERRED: the old value until the next Com_MainFunctionRx, the callback there*/
static void Test_vidReceiveDeferred(void)
{
	sint8 Local_s8Value = 1;

	Test_u32Callbacks = 0u;
	Test_vidReceive(TEST_RX_DEFERRED, 0xFEu, 0x00u, 1u);
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_Def, &Local_s8Value) == E_OK) && (Local_s8Value == 0));
	TEST_CHECK(Test_u32Callbacks == 0u);

	Com_MainFunctionRx_MainRx();
	TEST_CHECK((Com_ReceiveSignal(ComConf_ComSignal_Def, &Local_s8Value) == E_OK) && (Local_s8Value == -2));
	TEST_CHECK((Test_u32Callbacks == 1u) && (Test_aCallbacks[0] == RteConf_ComUserSignal_Def));

	/*nothing new: nothing more*/
	Com_MainFunctionRx_MainRx();
	TEST_CHECK(Test_u32Callbacks == 1u);
}


/*[SWS_Com_91014, 00442, BSW_00212] wrong ids, the wrong direction and NULL pointers, each one reported once*/
static void Test_vidDevelopmentErrors(void)
{
	uint8 Local_u8Value = 0u;
	uint8 Local_au8Data[2] = { 0u, 0u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 2u };
	PduInfoType Local_stNoData = { NULL_PTR, NULL_PTR, 2u };
	Std_VersionInfoType Local_stVersion = { 0u, 0u, 0u, 0u, 0u };

	TEST_DET_ERROR(Com_SendSignal(ComConf_ComSignal_RxA, &Local_u8Value), 0x0Au, COM_E_PARAM);
	TEST_DET_ERROR(Com_SendSignal(99u, &Local_u8Value), 0x0Au, COM_E_PARAM);
	TEST_DET_ERROR(Com_SendSignal(ComConf_ComSignal_TxA, NULL_PTR), 0x0Au, COM_E_PARAM_POINTER);
	TEST_DET_ERROR(Com_ReceiveSignal(ComConf_ComSignal_TxA, &Local_u8Value), 0x0Bu, COM_E_PARAM);
	TEST_DET_ERROR(Com_ReceiveSignal(ComConf_ComSignal_RxA, NULL_PTR), 0x0Bu, COM_E_PARAM_POINTER);
	TEST_DET_ERROR((Com_RxIndication(TEST_TX_SPEED, &Local_stPdu), 0), 0x42u, COM_E_PARAM);
	TEST_DET_ERROR((Com_RxIndication(9u, &Local_stPdu), 0), 0x42u, COM_E_PARAM);
	TEST_DET_ERROR((Com_RxIndication(TEST_RX_SPEED, NULL_PTR), 0), 0x42u, COM_E_PARAM_POINTER);
	TEST_DET_ERROR((Com_RxIndication(TEST_RX_SPEED, &Local_stNoData), 0), 0x42u, COM_E_PARAM_POINTER);
	TEST_DET_ERROR((Com_TxConfirmation(TEST_RX_SPEED, E_OK), 0), 0x40u, COM_E_PARAM);
	TEST_DET_ERROR((Com_GetVersionInfo(NULL_PTR), 0), 0x09u, COM_E_PARAM_POINTER);

	Com_GetVersionInfo(&Local_stVersion);
	TEST_CHECK((Local_stVersion.moduleID == 50u) && (Local_stVersion.vendorID == COM_VENDOR_ID));
}


/*[SWS_Com_00130, 00129] after Com_DeInit nothing goes out until the next Com_Init*/
static void Test_vidDeInit(void)
{
	uint8 Local_u8A = 0x07u;

	TEST_CHECK(Com_SendSignal(ComConf_ComSignal_TxA, &Local_u8A) == E_OK);
	Com_DeInit();
	TEST_CHECK(Com_GetStatus() == COM_UNINIT);
	Com_MainFunctionTx_MainTx();
	TEST_CHECK(Test_u32Sent == 2u);
	TEST_DET_ERROR(Com_SendSignal(ComConf_ComSignal_TxA, &Local_u8A), 0x0Au, COM_E_UNINIT);

	/*[SWS_Com_00128] a new Com_Init starts from scratch: the old send request is gone*/
	Com_Init(NULL_PTR);
	Com_MainFunctionTx_MainTx();
	TEST_CHECK(Test_u32Sent == 2u);
}


int main(void)
{
	Det_Init(NULL_PTR);

	Test_vidBeforeInit();
	Test_vidInit();
	Test_vidSend();
	Test_vidReceiveBigEndian();
	Test_vidReceiveShort();
	Test_vidReceiveLittleEndian();
	Test_vidReceiveDeferred();
	Test_vidDevelopmentErrors();
	Test_vidDeInit();

	return Test_s32Exit();
}
