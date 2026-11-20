/***************************************************************************************************
 * @file:           Can_Peer.c
 * @brief:          This file contains the two-process test of the Can driver: two virtual ECUs exchange frames through Can
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:50 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Run as "Can_Peer answer <n>" and then "Can_Peer ask <n>", with the same VGT_VCAN_BUS; both are built from
 * can-loop.arxml. Each runs Can_Init, starts its controller and calls the main functions in a loop, like the virtual
 * ECU will. "ask" sends 0x205 (taken by the range object 1 of the other side) and waits for the answer 0x100 (exact
 * object 0); "answer" replies to every question with its data reversed. Exit 0 when all n round trips worked.
 */

/******************* Includes *******************/

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "Can.h"
#include "CanIf_Can.h"
#include "Det.h"
#include "Det_Externals.h"


/******************* Defines *******************/

#define PEER_HTH                        3u
#define PEER_CONTROLLER                 0u
#define PEER_ID_QUESTION                0x205u
#define PEER_ID_ANSWER                  0x100u
#define PEER_TIMEOUT_MS                 10000u
#define PEER_ROUND_MS                   2000u


/******************* Globals *******************/

/*the last frame CanIf got, and how many confirmations came*/
static int Peer_s32Received = 0;
static Can_IdType Peer_u32RxId;
static uint8 Peer_au8RxData[8];
static PduLengthType Peer_u32RxLength;
static unsigned int Peer_u32Confirmed = 0u;


/******************* Det and CanIf *******************/

/*a development error here is a bug of the test: say so, Det then stops and the runner's timeout ends the process*/
Std_ReturnType Test_DetHook(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId)
{
	printf("Det: module %u instance %u api 0x%02X error 0x%02X\n", (unsigned int)Copy_u16ModuleId, (unsigned int)Copy_u8InstanceId, (unsigned int)Copy_u8ApiId, (unsigned int)Copy_u8ErrorId);
	(void)fflush(stdout);

	return E_OK;
}


void CanIf_RxIndication(const Can_HwType *Mailbox, const PduInfoType *PduInfoPtr)
{
	Peer_s32Received = 1;
	Peer_u32RxId = Mailbox->CanId;
	Peer_u32RxLength = PduInfoPtr->SduLength;
	(void)memcpy(Peer_au8RxData, PduInfoPtr->SduDataPtr, PduInfoPtr->SduLength);
}


void CanIf_TxConfirmation(PduIdType CanTxPduId)
{
	(void)CanTxPduId;
	Peer_u32Confirmed++;
}


void CanIf_ControllerModeIndication(uint8 ControllerId, Can_ControllerStateType ControllerMode)
{
	(void)ControllerId;
	(void)ControllerMode;
}


void CanIf_ControllerBusOff(uint8 ControllerId)
{
	(void)ControllerId;
}


/******************* Helpers *******************/

/*one cycle of the main functions*/
static void Peer_vidCycle(void)
{
	Can_MainFunction_Read();
	Can_MainFunction_Write();
	Can_MainFunction_Mode();
}


/*runs cycles until a frame came or Copy_u32Ms passed, 1 when one came (and clears the flag)*/
static int Peer_s32WaitFrame(unsigned int Copy_u32Ms)
{
	clock_t Local_stEnd = clock() + (clock_t)(((double)Copy_u32Ms * (double)CLOCKS_PER_SEC) / 1000.0);
	int Local_s32Got;

	while ((Peer_s32Received == 0) && (clock() < Local_stEnd))
	{
		Peer_vidCycle();
	}

	Local_s32Got = Peer_s32Received;
	Peer_s32Received = 0;

	return Local_s32Got;
}


/*sends one frame through the transmit object, waiting for a free object (CAN_BUSY) for a moment*/
static int Peer_s32Send(Can_IdType Copy_u32Id, uint8 *Copy_pu8Data, uint8 Copy_u8Length)
{
	Can_PduType Local_stPdu;
	Std_ReturnType Local_u8Result = CAN_BUSY;
	clock_t Local_stEnd = clock() + (clock_t)CLOCKS_PER_SEC;

	Local_stPdu.swPduHandle = (PduIdType)1u;
	Local_stPdu.id = Copy_u32Id;
	Local_stPdu.length = Copy_u8Length;
	Local_stPdu.sdu = Copy_pu8Data;

	while ((Local_u8Result == CAN_BUSY) && (clock() < Local_stEnd))
	{
		Local_u8Result = Can_Write(PEER_HTH, &Local_stPdu);
		Peer_vidCycle();
	}

	return (Local_u8Result == E_OK) ? 1 : 0;
}


/******************* Roles *******************/

/*answer: every question 0x205 gets the answer 0x100, data reversed*/
static int Peer_s32Answer(unsigned int Copy_u32Count)
{
	unsigned int Local_u32Answered = 0u;
	uint8 Local_au8Reply[8];
	PduLengthType Local_u32Index;

	printf("ready\n");
	(void)fflush(stdout);

	while ((Local_u32Answered < Copy_u32Count) && (Peer_s32WaitFrame(PEER_TIMEOUT_MS) == 1))
	{
		if (Peer_u32RxId == PEER_ID_QUESTION)
		{
			for (Local_u32Index = 0u; Local_u32Index < Peer_u32RxLength; Local_u32Index++)
			{
				Local_au8Reply[Local_u32Index] = Peer_au8RxData[Peer_u32RxLength - 1u - Local_u32Index];
			}

			Local_u32Answered += (unsigned int)Peer_s32Send(PEER_ID_ANSWER, Local_au8Reply, (uint8)Peer_u32RxLength);
		}
	}

	/*let the last confirmation come*/
	(void)Peer_s32WaitFrame(50u);
	printf("answer: %u of %u answered, %u confirmed\n", Local_u32Answered, Copy_u32Count, Peer_u32Confirmed);

	return ((Local_u32Answered == Copy_u32Count) && (Peer_u32Confirmed == Copy_u32Count)) ? 0 : 1;
}


/*ask: n questions, each answered with the data reversed*/
static int Peer_s32Ask(unsigned int Copy_u32Count)
{
	unsigned int Local_u32Round;
	unsigned int Local_u32Good = 0u;
	uint8 Local_au8Question[8];
	uint8 Local_u8Length;
	uint8 Local_u8Byte;

	for (Local_u32Round = 0u; Local_u32Round < Copy_u32Count; Local_u32Round++)
	{
		Local_u8Length = (uint8)(1u + (Local_u32Round % 8u));

		for (Local_u8Byte = 0u; Local_u8Byte < Local_u8Length; Local_u8Byte++)
		{
			Local_au8Question[Local_u8Byte] = (uint8)((Local_u32Round * 16u) + Local_u8Byte);
		}

		/*the answer must be 0x100 on the exact object, the same length, the bytes reversed*/
		if ((Peer_s32Send(PEER_ID_QUESTION, Local_au8Question, Local_u8Length) == 1) && (Peer_s32WaitFrame(PEER_ROUND_MS) == 1)
			&& (Peer_u32RxId == PEER_ID_ANSWER) && (Peer_u32RxLength == Local_u8Length)
			&& (Peer_au8RxData[0] == Local_au8Question[Local_u8Length - 1u]) && (Peer_au8RxData[Local_u8Length - 1u] == Local_au8Question[0]))
		{
			Local_u32Good++;
		}

		else
		{
			printf("ask: round %u got no correct answer\n", Local_u32Round);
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

	/*what EcuM will do at startup (X4): Det, then Can, then start the controller*/
	Det_Init(NULL_PTR);
	Can_Init(&Can_Config);

	if (Can_SetControllerMode(PEER_CONTROLLER, CAN_CS_STARTED) != E_OK)
	{
		printf("can't start the CAN controller\n");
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
		printf("usage: Can_Peer <ask|answer> <count>\n");
	}

	(void)Can_SetControllerMode(PEER_CONTROLLER, CAN_CS_STOPPED);
	Can_DeInit();

	return Local_s32Result;
}
