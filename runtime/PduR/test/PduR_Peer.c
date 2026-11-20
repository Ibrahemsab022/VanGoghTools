/***************************************************************************************************
 * @file:           PduR_Peer.c
 * @brief:          This file contains the two-process test of PduR: two virtual ECUs exchange I-PDUs through PduR, CanIf and Can
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:53 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Run as "PduR_Peer answer <n>" and then "PduR_Peer ask <n>", with the same VGT_VCAN_BUS; both are built from
 * canif-loop.arxml. Each starts its controller and channel the way CanSM will and runs the Can main functions in a
 * loop. "ask" sends Com's I-PDU through PduR_ComTransmit and waits for Com_RxIndication with the answer; "answer"
 * sends every question back with its two bytes swapped. Every I-PDU sent must be confirmed to Com. Exit 0 when all
 * n round trips worked.
 */

/******************* Includes *******************/

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "CanIf.h"
#include "Can.h"
#include "PduR.h"
#include "PduR_Com.h"
#include "Com.h"
#include "CanSM_CanIf.h"
#include "Det.h"
#include "Det_Externals.h"


/******************* Defines *******************/

#define PEER_PDUR_SOURCE                0u
#define PEER_CONTROLLER                 0u
#define PEER_COM_TX_IPDU                1u
#define PEER_COM_RX_IPDU                0u
#define PEER_TIMEOUT_MS                 10000u
#define PEER_ROUND_MS                   2000u


/******************* Globals *******************/

/*what Com and CanSM heard*/
static int Peer_s32Received = 0;
static PduIdType Peer_RxId;
static uint8 Peer_au8RxData[8];
static PduLengthType Peer_u32RxLength;
static unsigned int Peer_u32Confirmed = 0u;
static int Peer_s32Started = 0;


/******************* Det, PduR and CanSM *******************/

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


void Com_RxIndication(PduIdType RxPduId, const PduInfoType *PduInfoPtr)
{
	Peer_s32Received = 1;
	Peer_RxId = RxPduId;
	Peer_u32RxLength = PduInfoPtr->SduLength;
	(void)memcpy(Peer_au8RxData, PduInfoPtr->SduDataPtr, PduInfoPtr->SduLength);
}


void Com_TxConfirmation(PduIdType TxPduId, Std_ReturnType result)
{
	Peer_u32Confirmed += ((TxPduId == PEER_COM_TX_IPDU) && (result == E_OK)) ? 1u : 0u;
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

/*one cycle of the Can main functions*/
static void Peer_vidCycle(void)
{
	Can_MainFunction_Read();
	Can_MainFunction_Write();
	Can_MainFunction_Mode();
}


/*runs cycles until Com got an I-PDU or Copy_u32Ms passed, 1 when one came (and clears the flag)*/
static int Peer_s32WaitPdu(unsigned int Copy_u32Ms)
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


/*sends Com's I-PDU through PduR; while Can still waits for the last confirmation, the cycles run and it tries again*/
static int Peer_s32Send(uint8 *Copy_pu8Data)
{
	PduInfoType Local_stPdu = { Copy_pu8Data, NULL_PTR, 2u };
	Std_ReturnType Local_u8Result = E_NOT_OK;
	clock_t Local_stEnd = clock() + (clock_t)CLOCKS_PER_SEC;

	while ((Local_u8Result != E_OK) && (clock() < Local_stEnd))
	{
		Local_u8Result = PduR_ComTransmit(PEER_PDUR_SOURCE, &Local_stPdu);
		Peer_vidCycle();
	}

	return (Local_u8Result == E_OK) ? 1 : 0;
}


/******************* Roles *******************/

/*answer: every question comes back with its two bytes swapped*/
static int Peer_s32Answer(unsigned int Copy_u32Count)
{
	unsigned int Local_u32Answered = 0u;
	uint8 Local_au8Reply[2];

	printf("ready\n");
	(void)fflush(stdout);

	while ((Local_u32Answered < Copy_u32Count) && (Peer_s32WaitPdu(PEER_TIMEOUT_MS) == 1))
	{
		if ((Peer_RxId == PEER_COM_RX_IPDU) && (Peer_u32RxLength == 2u))
		{
			Local_au8Reply[0] = Peer_au8RxData[1];
			Local_au8Reply[1] = Peer_au8RxData[0];
			Local_u32Answered += (unsigned int)Peer_s32Send(Local_au8Reply);
		}
	}

	/*let the last confirmation come*/
	(void)Peer_s32WaitPdu(50u);
	printf("answer: %u of %u answered, %u confirmed\n", Local_u32Answered, Copy_u32Count, Peer_u32Confirmed);

	return ((Local_u32Answered == Copy_u32Count) && (Peer_u32Confirmed == Copy_u32Count)) ? 0 : 1;
}


/*ask: n questions, each one answered with its bytes swapped*/
static int Peer_s32Ask(unsigned int Copy_u32Count)
{
	unsigned int Local_u32Round;
	unsigned int Local_u32Good = 0u;
	uint8 Local_au8Question[2];

	for (Local_u32Round = 0u; Local_u32Round < Copy_u32Count; Local_u32Round++)
	{
		Local_au8Question[0] = (uint8)Local_u32Round;
		Local_au8Question[1] = (uint8)(0x80u + Local_u32Round);

		if ((Peer_s32Send(Local_au8Question) == 1) && (Peer_s32WaitPdu(PEER_ROUND_MS) == 1) && (Peer_RxId == PEER_COM_RX_IPDU)
			&& (Peer_au8RxData[0] == Local_au8Question[1]) && (Peer_au8RxData[1] == Local_au8Question[0]))
		{
			Local_u32Good++;
		}

		else
		{
			printf("ask: round %u got no correct answer\n", Local_u32Round);
		}
	}

	/*let the last confirmation come*/
	(void)Peer_s32WaitPdu(50u);
	printf("ask: %u of %u answered, %u confirmed\n", Local_u32Good, Copy_u32Count, Peer_u32Confirmed);

	return ((Local_u32Good == Copy_u32Count) && (Peer_u32Confirmed == Copy_u32Count)) ? 0 : 1;
}


/******************* Main *******************/

int main(int Copy_s32Argc, char *Copy_apArgv[])
{
	unsigned int Local_u32Count = (Copy_s32Argc > 2) ? (unsigned int)strtoul(Copy_apArgv[2], NULL, 10) : 0u;
	int Local_s32Result = 1;

	/*what EcuM and CanSM will do at startup (X4): Det, Can, CanIf, PduR, start the controller, then the channel*/
	Det_Init(NULL_PTR);
	Can_Init(NULL_PTR);
	CanIf_Init(NULL_PTR);
	PduR_Init(NULL_PTR);
	(void)CanIf_SetControllerMode(PEER_CONTROLLER, CAN_CS_STARTED);
	Peer_vidCycle();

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
		printf("usage: PduR_Peer <ask|answer> <count>\n");
	}

	return Local_s32Result;
}
