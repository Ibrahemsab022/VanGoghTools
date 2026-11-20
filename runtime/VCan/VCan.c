/***************************************************************************************************
 * @file:           VCan.c
 * @brief:          This file contains the implementation of the virtual CAN bus on UDP multicast (POSIX and Windows)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:11 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Host platform code, the one place the virtual ECU touches the operating system. It deliberately leaves the
 * MISRA C:2012 subset (sockets, getenv, strtoul), which is why the drivers above it never do this themselves.
 */

/******************* Includes *******************/

/*POSIX: struct ip_mreq, getpid and fcntl are only declared with these before the first system header*/
#if !defined(_WIN32)
#define _DEFAULT_SOURCE
#define _POSIX_C_SOURCE 200112L
#endif

#include <stdlib.h>
#include <string.h>

#if defined(_WIN32)
#include <winsock2.h>
#include <ws2tcpip.h>
#else
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
#endif

#include "VCan.h"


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

/*what a closed connection holds*/
#define VCAN_NO_SOCKET                  ((sint64)-1)

/*a port has to fit in 16 bits and not be 0*/
#define VCAN_MAX_PORT                   65535uL


/******************* Globals *******************/

/*makes the tokens of several connections in one process differ*/
static uint32 VCan_u32Opened = 0u;


/******************* Function Prototypes *******************/

static uint16 VCan_u16Port(void);
static uint32 VCan_u32ProcessId(void);
static void VCan_vidPut32(uint8 *Copy_pu8Buffer, uint32 Copy_u32Value);
static uint32 VCan_u32Get32(const uint8 *Copy_pu8Buffer);
static void VCan_vidCloseSocket(sint64 Copy_s64Socket);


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
	uint16 Local_u16Port = VCan_u16Port();
	struct sockaddr_in Local_stAddress;
	struct ip_mreq Local_stGroup;
	sint64 Local_s64Socket = VCAN_NO_SOCKET;
	int Local_s32Ok = 1;

#if defined(_WIN32)
	WSADATA Local_stWsa;
	u_long Local_u32NonBlocking = 1u;
	DWORD Local_u32Ttl = 0u;
	DWORD Local_u32Loop = 1u;
	SOCKET Local_hSocket = INVALID_SOCKET;

	/*Winsock counts its users, every connection starts it once and VCan_Close ends it once*/
	if (WSAStartup(MAKEWORD(2, 2), &Local_stWsa) == 0)
	{
		Local_hSocket = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);

		/*no socket: this connection doesn't use Winsock after all*/
		if (Local_hSocket == INVALID_SOCKET)
		{
			(void)WSACleanup();
		}
	}

	Local_s64Socket = (Local_hSocket == INVALID_SOCKET) ? VCAN_NO_SOCKET : (sint64)Local_hSocket;
#else
	int Local_s32Flags;
	unsigned char Local_u8Ttl = 0u;
	unsigned char Local_u8Loop = 1u;

	Local_s64Socket = (sint64)socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
#endif

	Copy_pBus->s64Socket = VCAN_NO_SOCKET;

	if ((Local_u16Port != 0u) && (Local_s64Socket >= 0))
	{
		/*every process on the bus binds the same port, so the port has to be shareable*/
		(void)memset(&Local_stAddress, 0, sizeof(Local_stAddress));
		Local_stAddress.sin_family = AF_INET;
		Local_stAddress.sin_addr.s_addr = htonl(INADDR_ANY);
		Local_stAddress.sin_port = htons(Local_u16Port);

		(void)memset(&Local_stGroup, 0, sizeof(Local_stGroup));
		Local_stGroup.imr_multiaddr.s_addr = inet_addr(VCAN_GROUP);
		Local_stGroup.imr_interface.s_addr = htonl(INADDR_ANY);

#if defined(_WIN32)
		Local_s32Ok = (setsockopt(Local_hSocket, SOL_SOCKET, SO_REUSEADDR, (const char *)&Local_s32Ok, (int)sizeof(Local_s32Ok)) == 0)
			&& (bind(Local_hSocket, (const struct sockaddr *)&Local_stAddress, (int)sizeof(Local_stAddress)) == 0)
			&& (setsockopt(Local_hSocket, IPPROTO_IP, IP_ADD_MEMBERSHIP, (const char *)&Local_stGroup, (int)sizeof(Local_stGroup)) == 0)
			/*TTL 0: the frames never leave this host; loop: other processes here get them*/
			&& (setsockopt(Local_hSocket, IPPROTO_IP, IP_MULTICAST_TTL, (const char *)&Local_u32Ttl, (int)sizeof(Local_u32Ttl)) == 0)
			&& (setsockopt(Local_hSocket, IPPROTO_IP, IP_MULTICAST_LOOP, (const char *)&Local_u32Loop, (int)sizeof(Local_u32Loop)) == 0)
			&& (ioctlsocket(Local_hSocket, FIONBIO, &Local_u32NonBlocking) == 0);
#else
		Local_s32Ok = (setsockopt((int)Local_s64Socket, SOL_SOCKET, SO_REUSEADDR, &Local_s32Ok, (socklen_t)sizeof(Local_s32Ok)) == 0)
#if defined(SO_REUSEPORT)
			/*the BSDs and macOS share a multicast port only with SO_REUSEPORT*/
			&& (setsockopt((int)Local_s64Socket, SOL_SOCKET, SO_REUSEPORT, &Local_s32Ok, (socklen_t)sizeof(Local_s32Ok)) == 0)
#endif
			&& (bind((int)Local_s64Socket, (const struct sockaddr *)&Local_stAddress, (socklen_t)sizeof(Local_stAddress)) == 0)
			&& (setsockopt((int)Local_s64Socket, IPPROTO_IP, IP_ADD_MEMBERSHIP, &Local_stGroup, (socklen_t)sizeof(Local_stGroup)) == 0)
			/*TTL 0: the frames never leave this host; loop: other processes here get them*/
			&& (setsockopt((int)Local_s64Socket, IPPROTO_IP, IP_MULTICAST_TTL, &Local_u8Ttl, (socklen_t)sizeof(Local_u8Ttl)) == 0)
			&& (setsockopt((int)Local_s64Socket, IPPROTO_IP, IP_MULTICAST_LOOP, &Local_u8Loop, (socklen_t)sizeof(Local_u8Loop)) == 0);

		/*never block: the main functions poll*/
		Local_s32Flags = fcntl((int)Local_s64Socket, F_GETFL, 0);
		Local_s32Ok = Local_s32Ok && (Local_s32Flags >= 0) && (fcntl((int)Local_s64Socket, F_SETFL, Local_s32Flags | O_NONBLOCK) == 0);
#endif
	}

	else
	{
		Local_s32Ok = 0;
	}

	if (Local_s32Ok != 0)
	{
		VCan_u32Opened++;
		Copy_pBus->s64Socket = Local_s64Socket;
		Copy_pBus->u16Port = Local_u16Port;
		Copy_pBus->u32Token = (VCan_u32ProcessId() << 8) ^ VCan_u32Opened;
		Local_u8ErrorState = E_OK;
	}

	else if (Local_s64Socket >= 0)
	{
		VCan_vidCloseSocket(Local_s64Socket);
	}

	else
	{
		/*no socket, nothing to clean up*/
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
	struct sockaddr_in Local_stGroup;
	long Local_s32Sent = -1;

	if ((Copy_pBus->s64Socket != VCAN_NO_SOCKET) && (Copy_pFrame->u8Dlc <= VCAN_MAX_DATA))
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

		(void)memset(&Local_stGroup, 0, sizeof(Local_stGroup));
		Local_stGroup.sin_family = AF_INET;
		Local_stGroup.sin_addr.s_addr = inet_addr(VCAN_GROUP);
		Local_stGroup.sin_port = htons(Copy_pBus->u16Port);

#if defined(_WIN32)
		Local_s32Sent = (long)sendto((SOCKET)Copy_pBus->s64Socket, (const char *)Local_au8Datagram, (int)sizeof(Local_au8Datagram), 0, (const struct sockaddr *)&Local_stGroup, (int)sizeof(Local_stGroup));
#else
		Local_s32Sent = (long)sendto((int)Copy_pBus->s64Socket, Local_au8Datagram, sizeof(Local_au8Datagram), 0, (const struct sockaddr *)&Local_stGroup, (socklen_t)sizeof(Local_stGroup));
#endif

		Local_u8ErrorState = (Local_s32Sent == (long)VCAN_DATAGRAM_SIZE) ? E_OK : E_NOT_OK;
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
	boolean Local_bWaiting = (Copy_pBus->s64Socket != VCAN_NO_SOCKET) ? TRUE : FALSE;

	/*read until a frame of someone else turns up or nothing is left; one byte more than a datagram spots longer ones*/
	while ((Local_bWaiting == TRUE) && (Local_u8ErrorState == E_NOT_OK))
	{
#if defined(_WIN32)
		Local_s32Read = (long)recv((SOCKET)Copy_pBus->s64Socket, (char *)Local_au8Datagram, (int)sizeof(Local_au8Datagram), 0);
#else
		Local_s32Read = (long)recv((int)Copy_pBus->s64Socket, Local_au8Datagram, sizeof(Local_au8Datagram), 0);
#endif

		if (Local_s32Read < 0)
		{
			/*would block (or a socket error): nothing more to read now*/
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
	if (Copy_pBus->s64Socket != VCAN_NO_SOCKET)
	{
		VCan_vidCloseSocket(Copy_pBus->s64Socket);
		Copy_pBus->s64Socket = VCAN_NO_SOCKET;
	}
}


/******************* Helpers *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to find the bus port: VGT_VCAN_BUS when it's set, else VCAN_DEFAULT_PORT
 * 	Parameters:                 - void
 * 	Returns:                    - uint16: the port, 0 when VGT_VCAN_BUS isn't a whole number 1..65535
 * 	Preconditions:              - None
 * 	Side effects:               Reads the environment
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static uint16 VCan_u16Port(void)
{
	uint16 Local_u16Port = (uint16)VCAN_DEFAULT_PORT;
	const char *Local_pText = getenv("VGT_VCAN_BUS");
	char *Local_pEnd = NULL;
	unsigned long Local_u32Value;

	if ((Local_pText != NULL) && (Local_pText[0] != '\0'))
	{
		Local_u32Value = strtoul(Local_pText, &Local_pEnd, 10);
		Local_u16Port = ((*Local_pEnd == '\0') && (Local_u32Value > 0uL) && (Local_u32Value <= VCAN_MAX_PORT)) ? (uint16)Local_u32Value : (uint16)0u;
	}

	return Local_u16Port;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read this process' id, part of the sender token
 * 	Parameters:                 - void
 * 	Returns:                    - uint32: the process id
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static uint32 VCan_u32ProcessId(void)
{
#if defined(_WIN32)
	return (uint32)GetCurrentProcessId();
#else
	return (uint32)getpid();
#endif
}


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


/**************************************************************************************************************
 * 	Description:                This Function is used to close a socket; on Windows it also ends this connection's use of Winsock
 * 	Parameters:                 - sint64 Copy_s64Socket: an open socket
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Closes the socket
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static void VCan_vidCloseSocket(sint64 Copy_s64Socket)
{
#if defined(_WIN32)
	(void)closesocket((SOCKET)Copy_s64Socket);
	(void)WSACleanup();
#else
	(void)close((int)Copy_s64Socket);
#endif
}
