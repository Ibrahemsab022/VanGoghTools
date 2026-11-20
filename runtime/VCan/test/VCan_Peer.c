/***************************************************************************************************
 * @file:           VCan_Peer.c
 * @brief:          This file contains the two-process test of the virtual CAN bus: "pong" echoes what "ping" sends
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:11 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Run as "VCan_Peer pong <n>" and then "VCan_Peer ping <n>", with the same VGT_VCAN_BUS. Pong prints "ready" once it
 * is on the bus and echoes n frames with id + 1. Ping sends n frames (id 0x100, then extended 0x1ABCDE00) and waits for
 * each echo. Both give up after 10 s; exit 0 means every frame made it and ping never got its own frames back.
 */

/******************* Includes *******************/

#if !defined(_WIN32)
#define _POSIX_C_SOURCE 200112L
#endif

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#if defined(_WIN32)
#include <windows.h>
#endif

#include "VCan.h"


/******************* Defines *******************/

#define PEER_ID_STANDARD                0x100u
#define PEER_ID_EXTENDED                0x1ABCDE00u
#define PEER_TIMEOUT_MS                 10000u
#define PEER_WAIT_MS                    1000u
#define PEER_POLL_MS                    1u


/******************* Helpers *******************/

/*sleeps for a few milliseconds without busy waiting*/
static void Peer_vidSleep(unsigned int Copy_u32Ms)
{
#if defined(_WIN32)
	Sleep(Copy_u32Ms);
#else
	struct timespec Local_stTime = { 0, (long)Copy_u32Ms * 1000000L };

	(void)nanosleep(&Local_stTime, NULL);
#endif
}


/*waits up to Copy_u32Ms for the next frame, 1 when one came*/
static int Peer_s32Wait(const VCan_Bus_t *Copy_pBus, VCan_Frame_t *Copy_pFrame, unsigned int Copy_u32Ms)
{
	unsigned int Local_u32Waited = 0u;
	int Local_s32Got = 0;

	while ((Local_s32Got == 0) && (Local_u32Waited < Copy_u32Ms))
	{
		if (VCan_Receive(Copy_pBus, Copy_pFrame) == E_OK)
		{
			Local_s32Got = 1;
		}

		else
		{
			Peer_vidSleep(PEER_POLL_MS);
			Local_u32Waited += PEER_POLL_MS;
		}
	}

	return Local_s32Got;
}


/*pong: echoes Copy_u32Count frames with id + 1 and the same data*/
static int Peer_s32Pong(const VCan_Bus_t *Copy_pBus, unsigned int Copy_u32Count)
{
	VCan_Frame_t Local_stFrame;
	unsigned int Local_u32Echoed = 0u;

	printf("ready\n");
	(void)fflush(stdout);

	while ((Local_u32Echoed < Copy_u32Count) && (Peer_s32Wait(Copy_pBus, &Local_stFrame, PEER_TIMEOUT_MS) == 1))
	{
		Local_stFrame.u32Id++;

		if (VCan_Send(Copy_pBus, &Local_stFrame) == E_OK)
		{
			Local_u32Echoed++;
		}
	}

	printf("pong: echoed %u of %u\n", Local_u32Echoed, Copy_u32Count);

	return (Local_u32Echoed == Copy_u32Count) ? 0 : 1;
}


/*ping: sends Copy_u32Count frames, every other one extended, and checks each echo*/
static int Peer_s32Ping(const VCan_Bus_t *Copy_pBus, unsigned int Copy_u32Count)
{
	VCan_Frame_t Local_stSent;
	VCan_Frame_t Local_stEcho;
	unsigned int Local_u32Index;
	unsigned int Local_u32Good = 0u;

	for (Local_u32Index = 0u; Local_u32Index < Copy_u32Count; Local_u32Index++)
	{
		(void)memset(&Local_stSent, 0, sizeof(Local_stSent));
		Local_stSent.bExtended = ((Local_u32Index % 2u) == 1u) ? TRUE : FALSE;
		Local_stSent.u32Id = (Local_stSent.bExtended == TRUE) ? PEER_ID_EXTENDED : PEER_ID_STANDARD;
		Local_stSent.u8Dlc = (uint8)(Local_u32Index % 9u);
		(void)memset(Local_stSent.au8Data, (int)(Local_u32Index & 0xFFu), Local_stSent.u8Dlc);

		/*the echo must be this frame with id + 1: never our own frame, nothing lost or changed*/
		if ((VCan_Send(Copy_pBus, &Local_stSent) == E_OK) && (Peer_s32Wait(Copy_pBus, &Local_stEcho, PEER_WAIT_MS) == 1)
			&& (Local_stEcho.u32Id == (Local_stSent.u32Id + 1u)) && (Local_stEcho.bExtended == Local_stSent.bExtended)
			&& (Local_stEcho.u8Dlc == Local_stSent.u8Dlc) && (memcmp(Local_stEcho.au8Data, Local_stSent.au8Data, VCAN_MAX_DATA) == 0))
		{
			Local_u32Good++;
		}

		else
		{
			printf("ping: frame %u got no correct echo\n", Local_u32Index);
		}
	}

	printf("ping: %u of %u echoed\n", Local_u32Good, Copy_u32Count);

	return (Local_u32Good == Copy_u32Count) ? 0 : 1;
}


/******************* Main *******************/

int main(int Copy_s32Argc, char *Copy_apArgv[])
{
	VCan_Bus_t Local_stBus;
	unsigned int Local_u32Count = (Copy_s32Argc > 2) ? (unsigned int)strtoul(Copy_apArgv[2], NULL, 10) : 0u;
	int Local_s32Result = 1;

	if (VCan_Open(&Local_stBus) != E_OK)
	{
		printf("can't join the virtual CAN bus\n");
	}

	else if ((Copy_s32Argc > 1) && (strcmp(Copy_apArgv[1], "pong") == 0))
	{
		Local_s32Result = Peer_s32Pong(&Local_stBus, Local_u32Count);
	}

	else if ((Copy_s32Argc > 1) && (strcmp(Copy_apArgv[1], "ping") == 0))
	{
		Local_s32Result = Peer_s32Ping(&Local_stBus, Local_u32Count);
	}

	else
	{
		printf("usage: VCan_Peer <ping|pong> <count>\n");
	}

	VCan_Close(&Local_stBus);

	return Local_s32Result;
}
