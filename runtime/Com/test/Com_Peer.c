/***************************************************************************************************
 * @file:           Com_Peer.c
 * @brief:          One of two virtual ECUs that exchange signals through Com, PduR, CanIf, Can and the virtual bus
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     10:49 AM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Run as "Com_Peer answer <n>" and then "Com_Peer ask <n>", with the same VGT_VCAN_BUS; both are built from
 * com-loop.arxml. "ask" writes TxB (PENDING) and then TxA (TRIGGERED_ON_CHANGE), runs Com_MainFunctionTx and the
 * Can main functions, and waits for Rte_COMCbk(A) with the answer; "answer" reads RxA and RxB when Rte_COMCbk(A)
 * comes and sends back 31 - A and -B the same way. Exit 0 when all n round trips worked.
 */

/******************* Includes *******************/

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "CanIf.h"
#include "Can.h"
#include "PduR.h"
#include "Com.h"
#include "SchM_Com.h"
#include "Rte_Cbk.h"
#include "Rte_Cfg.h"
#include "CanSM_CanIf.h"
#include "Det.h"
#include "Det_Externals.h"


/******************* Defines *******************/

#define PEER_CONTROLLER                 0u
#define PEER_TIMEOUT_MS                 10000u
#define PEER_ROUND_MS                   2000u

/*TxA is 5 bits: the answer is 31 - A, so it changes every round too*/
#define PEER_A_MAX                      31u
#define PEER_B_STEP                     20


/******************* Globals *******************/

/*what the RTE and CanSM heard*/
static int Peer_s32Arrived = 0;
static int Peer_s32Started = 0;


/******************* Det, RTE and CanSM *******************/

/*a development or runtime error here is a bug of the test: say so*/
Std_ReturnType Test_DetHook(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	printf("Det: module %u instance %u api 0x%02X error %u\n", (unsigned int)Copy_u16ModuleId, (unsigned int)Copy_u8InstanceId, (unsigned int)Copy_u8ApiId, (unsigned int)Copy_u8ErrorId);
	(void)fflush(stdout);

	return E_OK;
}


Std_ReturnType Test_RuntimeHook(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	return Test_DetHook(Copy_u16ModuleId, Copy_u8InstanceId, Copy_u8ApiId, Copy_u8ErrorId);
}


/*[SWS_Com_91019] COM tells the RTE that A arrived; B came in the same I-PDU*/
void Rte_COMCbk(CbkHandleIdType Copy_ComUserCbkHandleId)
{
	if (Copy_ComUserCbkHandleId == RteConf_ComUserSignal_A)
	{
		Peer_s32Arrived = 1;
	}
}


void CanSM_ControllerModeIndication(uint8 ControllerId, Can_ControllerStateType ControllerMode)
{
	(void)ControllerId;
	Peer_s32Started = (ControllerMode == CAN_CS_STARTED) ? 1 : 0;
}


void CanSM_ControllerBusOff(uint8 ControllerId)
{
	(void)ControllerId;
}


/******************* Helpers *******************/

/*one cycle of the main functions, as the OS will run them (X4)*/
static void Peer_vidCycle(void)
{
	Com_MainFunctionTx_MainTx();
	Can_MainFunction_Read();
	Can_MainFunction_Write();
	Can_MainFunction_Mode();
	Com_MainFunctionRx_MainRx();
}


/*runs cycles until the RTE heard of A or Copy_u32Ms passed, 1 when it did (and clears the flag)*/
static int Peer_s32WaitSignal(unsigned int Copy_u32Ms)
{
	clock_t Local_stEnd = clock() + (clock_t)(((double)Copy_u32Ms * (double)CLOCKS_PER_SEC) / 1000.0);
	int Local_s32Got;

	while ((Peer_s32Arrived == 0) && (clock() < Local_stEnd))
	{
		Peer_vidCycle();
	}

	Local_s32Got = Peer_s32Arrived;
	Peer_s32Arrived = 0;

	return Local_s32Got;
}


/*writes B (pending) and then A, which sends the I-PDU in the next cycle*/
static int Peer_s32Send(uint8 Copy_u8A, sint16 Copy_s16B)
{
	return ((Com_SendSignal(ComConf_ComSignal_TxB, &Copy_s16B) == E_OK) && (Com_SendSignal(ComConf_ComSignal_TxA, &Copy_u8A) == E_OK)) ? 1 : 0;
}


/******************* Roles *******************/

/*answer: every question comes back as 31 - A and -B*/
static int Peer_s32Answer(unsigned int Copy_u32Count)
{
	unsigned int Local_u32Answered = 0u;
	uint8 Local_u8A = 0u;
	sint16 Local_s16B = 0;

	printf("ready\n");
	(void)fflush(stdout);

	while ((Local_u32Answered < Copy_u32Count) && (Peer_s32WaitSignal(PEER_TIMEOUT_MS) == 1))
	{
		if ((Com_ReceiveSignal(ComConf_ComSignal_RxA, &Local_u8A) == E_OK) && (Com_ReceiveSignal(ComConf_ComSignal_RxB, &Local_s16B) == E_OK))
		{
			Local_u32Answered += (unsigned int)Peer_s32Send((uint8)(PEER_A_MAX - Local_u8A), (sint16)(-Local_s16B));
		}
	}

	/*let the last answer go out*/
	(void)Peer_s32WaitSignal(50u);
	printf("answer: %u of %u answered\n", Local_u32Answered, Copy_u32Count);

	return (Local_u32Answered == Copy_u32Count) ? 0 : 1;
}


/*ask: n questions, A = 1..n and B = 0, -20, -40, ... (negative, so the sign extension shows)*/
static int Peer_s32Ask(unsigned int Copy_u32Count)
{
	unsigned int Local_u32Round;
	unsigned int Local_u32Good = 0u;
	uint8 Local_u8QuestionA;
	sint16 Local_s16QuestionB;
	uint8 Local_u8A = 0u;
	sint16 Local_s16B = 0;

	for (Local_u32Round = 0u; Local_u32Round < Copy_u32Count; Local_u32Round++)
	{
		Local_u8QuestionA = (uint8)(Local_u32Round + 1u);
		Local_s16QuestionB = (sint16)(-PEER_B_STEP * (int)Local_u32Round);

		if ((Peer_s32Send(Local_u8QuestionA, Local_s16QuestionB) == 1) && (Peer_s32WaitSignal(PEER_ROUND_MS) == 1)
			&& (Com_ReceiveSignal(ComConf_ComSignal_RxA, &Local_u8A) == E_OK) && (Com_ReceiveSignal(ComConf_ComSignal_RxB, &Local_s16B) == E_OK)
			&& (Local_u8A == (uint8)(PEER_A_MAX - Local_u8QuestionA)) && (Local_s16B == (sint16)(-Local_s16QuestionB)))
		{
			Local_u32Good++;
		}

		else
		{
			printf("ask: round %u got A %u B %d\n", Local_u32Round, (unsigned int)Local_u8A, (int)Local_s16B);
		}
	}

	printf("ask: %u of %u answered\n", Local_u32Good, Copy_u32Count);

	return (Local_u32Good == Copy_u32Count) ? 0 : 1;
}


/******************* Main *******************/

int main(int Copy_s32Argc, char *Copy_apArgv[])
{
	unsigned int Local_u32Count = (Copy_s32Argc > 2) ? (unsigned int)strtoul(Copy_apArgv[2], NULL, 10) : 0u;
	int Local_s32Result = 1;

	/*what EcuM and CanSM will do at startup (X4): Det, Can, CanIf, PduR, Com, start the controller, then the channel*/
	Det_Init(NULL_PTR);
	Can_Init(NULL_PTR);
	CanIf_Init(NULL_PTR);
	PduR_Init(NULL_PTR);
	Com_Init(NULL_PTR);
	(void)CanIf_SetControllerMode(PEER_CONTROLLER, CAN_CS_STARTED);
	Can_MainFunction_Mode();

	if ((Peer_s32Started == 0) || (CanIf_SetPduMode(PEER_CONTROLLER, CANIF_ONLINE) != E_OK))
	{
		printf("can't start the CAN controller and channel\n");
	}

	else if ((Copy_s32Argc > 1) && (strcmp(Copy_apArgv[1], "answer") == 0))
	{
		Local_s32Result = Peer_s32Answer(Local_u32Count);
	}

	else if ((Copy_s32Argc > 1) && (strcmp(Copy_apArgv[1], "ask") == 0))
	{
		Local_s32Result = Peer_s32Ask(Local_u32Count);
	}

	else
	{
		printf("usage: Com_Peer <ask|answer> <count>\n");
	}

	return Local_s32Result;
}
