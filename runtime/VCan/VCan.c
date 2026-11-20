/***************************************************************************************************
 * @file:           VCan.c
 * @brief:          This file contains the implementation of the virtual CAN bus: the datagram format on top of VCan_Os
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

/*memset, memcpy*/
#include <string.h>

/*the interface and the AUTOSAR types*/
#include "VCan.h"

/*sockets, the bus port and the process id, without AUTOSAR types (see VCan_Os.h)*/
#include "VCan_Os.h"


/******************* Defines *******************/

/*the datagram fields, see VCan.h*/
#define VCAN_MAGIC_0                    ((uint8)'V')
#define VCAN_MAGIC_1                    ((uint8)'G')
#define VCAN_VERSION                    ((uint8)1u)
#define VCAN_FLAG_EXTENDED              ((uint8)0x01u)
#define VCAN_OFFSET_ID                  4u
#define VCAN_OFFSET_DLC                 8u
#define VCAN_OFFSET_TOKEN               12u
#define VCAN_OFFSET_DATA                16u


/******************* Globals *******************/

/*makes the tokens of several connections in one process differ*/
static uint32 VCan_u32Opened = 0u;


/******************* Function Prototypes *******************/

static void VCan_vidPut32(uint8 *Copy_pu8Buffer, uint32 Copy_u32Value);
static uint32 VCan_u32Get32(const uint8 *Copy_pu8Buffer);


/******************* Implementations *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to join the virtual bus
 * 	Parameters:                 - VCan_Bus_t *Copy_pBus: the connection to fill
 * 	Returns:                    - Std_ReturnType: E_OK, or E_NOT_OK when the socket can't be set up (VGT_VCAN_BUS
 * 								  not a port number, multicast not available)
 * 	Preconditions:              - None
 * 	Side effects:               Opens a non-blocking UDP socket
 * 	Post Conditions:            Frames other connections send from now on can be received
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType VCan_Open(VCan_Bus_t *Copy_pBus)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;
	unsigned int Local_u32Port = VCan_u32OsPort(VCAN_DEFAULT_PORT);

	Copy_pBus->s64Socket = (Local_u32Port == 0u) ? VCAN_OS_NO_SOCKET : (sint64)VCan_s64OsOpen(VCAN_GROUP, Local_u32Port);

	if (Copy_pBus->s64Socket != VCAN_OS_NO_SOCKET)
	{
		VCan_u32Opened++;
		Copy_pBus->u16Port = (uint16)Local_u32Port;
		Copy_pBus->u32Token = ((uint32)VCan_u32OsProcessId() << 8) ^ VCan_u32Opened;
		Local_u8ErrorState = E_OK;
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to put one frame on the bus
 * 	Parameters:                 - const VCan_Bus_t *Copy_pBus: an open connection
 * 								- const VCan_Frame_t *Copy_pFrame: the frame, u8Dlc at most 8
 * 	Returns:                    - Std_ReturnType: E_OK when the datagram went out
 * 	Preconditions:              - VCan_Open succeeded
 * 	Side effects:               Sends one datagram, never blocks
 * 	Post Conditions:            Every other connection on the bus can receive it
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType VCan_Send(const VCan_Bus_t *Copy_pBus, const VCan_Frame_t *Copy_pFrame)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;
	uint8 Local_au8Datagram[VCAN_DATAGRAM_SIZE];

	if ((Copy_pBus->s64Socket != VCAN_OS_NO_SOCKET) && (Copy_pFrame->u8Dlc <= VCAN_MAX_DATA))
	{
		/*the layout of VCan.h, unused data bytes 0*/
		(void)memset(Local_au8Datagram, 0, sizeof(Local_au8Datagram));
		Local_au8Datagram[0] = VCAN_MAGIC_0;
		Local_au8Datagram[1] = VCAN_MAGIC_1;
		Local_au8Datagram[2] = VCAN_VERSION;
		Local_au8Datagram[3] = (Copy_pFrame->bExtended == TRUE) ? VCAN_FLAG_EXTENDED : (uint8)0u;
		VCan_vidPut32(&Local_au8Datagram[VCAN_OFFSET_ID], Copy_pFrame->u32Id);
		Local_au8Datagram[VCAN_OFFSET_DLC] = Copy_pFrame->u8Dlc;
		VCan_vidPut32(&Local_au8Datagram[VCAN_OFFSET_TOKEN], Copy_pBus->u32Token);
		(void)memcpy(&Local_au8Datagram[VCAN_OFFSET_DATA], Copy_pFrame->au8Data, Copy_pFrame->u8Dlc);

		Local_u8ErrorState = (VCan_s32OsSend((long long)Copy_pBus->s64Socket, VCAN_GROUP, Copy_pBus->u16Port, Local_au8Datagram, sizeof(Local_au8Datagram)) == 1) ? E_OK : E_NOT_OK;
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to take the next frame another connection sent
 * 	Parameters:                 - const VCan_Bus_t *Copy_pBus: an open connection
 * 								- VCan_Frame_t *Copy_pFrame: where the frame is written
 * 	Returns:                    - Std_ReturnType: E_OK with a frame, E_NOT_OK when none is waiting
 * 	Preconditions:              - VCan_Open succeeded
 * 	Side effects:               Reads datagrams, never blocks; drops our own and malformed ones
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
Std_ReturnType VCan_Receive(const VCan_Bus_t *Copy_pBus, VCan_Frame_t *Copy_pFrame)
{
	Std_ReturnType Local_u8ErrorState = E_NOT_OK;
	uint8 Local_au8Datagram[VCAN_DATAGRAM_SIZE + 1u];
	long Local_s32Read = 0;
	boolean Local_bWaiting = (Copy_pBus->s64Socket != VCAN_OS_NO_SOCKET) ? TRUE : FALSE;

	/*read until a frame of someone else turns up or nothing is left; one byte more than a datagram spots longer ones*/
	while ((Local_bWaiting == TRUE) && (Local_u8ErrorState == E_NOT_OK))
	{
		Local_s32Read = VCan_s32OsReceive((long long)Copy_pBus->s64Socket, Local_au8Datagram, sizeof(Local_au8Datagram));

		if (Local_s32Read < 0)
		{
			/*nothing more to read now*/
			Local_bWaiting = FALSE;
		}

		/*only well-formed frames of another connection count*/
		else if ((Local_s32Read == (long)VCAN_DATAGRAM_SIZE) && (Local_au8Datagram[0] == VCAN_MAGIC_0) && (Local_au8Datagram[1] == VCAN_MAGIC_1)
			&& (Local_au8Datagram[2] == VCAN_VERSION) && (Local_au8Datagram[VCAN_OFFSET_DLC] <= VCAN_MAX_DATA)
			&& (VCan_u32Get32(&Local_au8Datagram[VCAN_OFFSET_TOKEN]) != Copy_pBus->u32Token))
		{
			Copy_pFrame->u32Id = VCan_u32Get32(&Local_au8Datagram[VCAN_OFFSET_ID]);
			Copy_pFrame->bExtended = ((Local_au8Datagram[3] & VCAN_FLAG_EXTENDED) != 0u) ? TRUE : FALSE;
			Copy_pFrame->u8Dlc = Local_au8Datagram[VCAN_OFFSET_DLC];
			(void)memcpy(Copy_pFrame->au8Data, &Local_au8Datagram[VCAN_OFFSET_DATA], VCAN_MAX_DATA);
			Local_u8ErrorState = E_OK;
		}

		else
		{
			/*our own frame looped back, or a datagram that isn't ours: skip it*/
		}
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to leave the bus
 * 	Parameters:                 - VCan_Bus_t *Copy_pBus: an open connection
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Closes the socket
 * 	Post Conditions:            The connection can be opened again
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void VCan_Close(VCan_Bus_t *Copy_pBus)
{
	if (Copy_pBus->s64Socket != VCAN_OS_NO_SOCKET)
	{
		VCan_vidOsClose((long long)Copy_pBus->s64Socket);
		Copy_pBus->s64Socket = VCAN_OS_NO_SOCKET;
	}
}


/******************* Helpers *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to write a uint32 big endian
 * 	Parameters:                 - uint8 *Copy_pu8Buffer: where the 4 bytes go
 * 								- uint32 Copy_u32Value: the value
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Writes 4 bytes
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static void VCan_vidPut32(uint8 *Copy_pu8Buffer, uint32 Copy_u32Value)
{
	Copy_pu8Buffer[0] = (uint8)(Copy_u32Value >> 24);
	Copy_pu8Buffer[1] = (uint8)(Copy_u32Value >> 16);
	Copy_pu8Buffer[2] = (uint8)(Copy_u32Value >> 8);
	Copy_pu8Buffer[3] = (uint8)Copy_u32Value;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read a big endian uint32
 * 	Parameters:                 - const uint8 *Copy_pu8Buffer: the 4 bytes
 * 	Returns:                    - uint32: the value
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static uint32 VCan_u32Get32(const uint8 *Copy_pu8Buffer)
{
	return ((uint32)Copy_pu8Buffer[0] << 24) | ((uint32)Copy_pu8Buffer[1] << 16) | ((uint32)Copy_pu8Buffer[2] << 8) | (uint32)Copy_pu8Buffer[3];
}
