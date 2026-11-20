/***************************************************************************************************
 * @file:           VCan_Os.c
 * @brief:          This file contains the operating system layer of the virtual CAN bus on POSIX sockets and Winsock
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Host platform code, the one place the virtual ECU touches the operating system. It deliberately leaves the
 * MISRA C:2012 subset (sockets, getenv, strtoul), which is why the drivers above it never do this themselves.
 * No AUTOSAR header in here: see VCan_Os.h.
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
#include <fcntl.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
#endif

#include "VCan_Os.h"


/******************* Defines *******************/

/*a port has to fit in 16 bits and not be 0*/
#define VCAN_OS_MAX_PORT                65535uL


/******************* Implementations *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to open a non-blocking UDP socket on the bus: bound to the port,
 * 								member of the multicast group, TTL 0, multicast loop on, port shareable
 * 	Parameters:                 - const char *Copy_pGroup: the multicast group, e.g. "239.255.86.71"
 * 								- unsigned int Copy_u32Port: the port, 1..65535
 * 	Returns:                    - long long: the socket, VCAN_OS_NO_SOCKET when any step failed
 * 	Preconditions:              - None
 * 	Side effects:               Opens a socket; on Windows also starts Winsock for it
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
long long VCan_s64OsOpen(const char *Copy_pGroup, unsigned int Copy_u32Port)
{
	long long Local_s64Socket = VCAN_OS_NO_SOCKET;
	struct sockaddr_in Local_stAddress;
	struct ip_mreq Local_stGroup;
	int Local_s32Ok = 1;

#if defined(_WIN32)
	WSADATA Local_stWsa;
	u_long Local_u32NonBlocking = 1u;
	DWORD Local_u32Ttl = 0u;
	DWORD Local_u32Loop = 1u;
	SOCKET Local_hSocket = INVALID_SOCKET;

	/*Winsock counts its users: every socket starts it once, VCan_vidOsClose ends it once*/
	if (WSAStartup(MAKEWORD(2, 2), &Local_stWsa) == 0)
	{
		Local_hSocket = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);

		/*no socket: this one doesn't use Winsock after all*/
		if (Local_hSocket == INVALID_SOCKET)
		{
			(void)WSACleanup();
		}
	}

	Local_s64Socket = (Local_hSocket == INVALID_SOCKET) ? VCAN_OS_NO_SOCKET : (long long)Local_hSocket;
#else
	int Local_s32Flags;
	unsigned char Local_u8Ttl = 0u;
	unsigned char Local_u8Loop = 1u;

	Local_s64Socket = (long long)socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
#endif

	if ((Copy_u32Port != 0u) && (Local_s64Socket >= 0))
	{
		/*every process on the bus binds the same port, so the port has to be shareable*/
		(void)memset(&Local_stAddress, 0, sizeof(Local_stAddress));
		Local_stAddress.sin_family = AF_INET;
		Local_stAddress.sin_addr.s_addr = htonl(INADDR_ANY);
		Local_stAddress.sin_port = htons((unsigned short)Copy_u32Port);

		(void)memset(&Local_stGroup, 0, sizeof(Local_stGroup));
		Local_stGroup.imr_multiaddr.s_addr = inet_addr(Copy_pGroup);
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

	/*a half set up socket is closed again*/
	if ((Local_s32Ok == 0) && (Local_s64Socket >= 0))
	{
		VCan_vidOsClose(Local_s64Socket);
		Local_s64Socket = VCAN_OS_NO_SOCKET;
	}

	return Local_s64Socket;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to send one datagram to the group
 * 	Parameters:                 - long long Copy_s64Socket: an open socket
 * 								- const char *Copy_pGroup, unsigned int Copy_u32Port: where it goes
 * 								- const unsigned char *Copy_pu8Data, size_t Copy_u32Size: the datagram
 * 	Returns:                    - int: 1 when all of it went out
 * 	Preconditions:              - The socket is open
 * 	Side effects:               Sends, never blocks
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
int VCan_s32OsSend(long long Copy_s64Socket, const char *Copy_pGroup, unsigned int Copy_u32Port, const unsigned char *Copy_pu8Data, size_t Copy_u32Size)
{
	struct sockaddr_in Local_stGroup;
	long Local_s32Sent;

	(void)memset(&Local_stGroup, 0, sizeof(Local_stGroup));
	Local_stGroup.sin_family = AF_INET;
	Local_stGroup.sin_addr.s_addr = inet_addr(Copy_pGroup);
	Local_stGroup.sin_port = htons((unsigned short)Copy_u32Port);

#if defined(_WIN32)
	Local_s32Sent = (long)sendto((SOCKET)Copy_s64Socket, (const char *)Copy_pu8Data, (int)Copy_u32Size, 0, (const struct sockaddr *)&Local_stGroup, (int)sizeof(Local_stGroup));
#else
	Local_s32Sent = (long)sendto((int)Copy_s64Socket, Copy_pu8Data, Copy_u32Size, 0, (const struct sockaddr *)&Local_stGroup, (socklen_t)sizeof(Local_stGroup));
#endif

	return (Local_s32Sent == (long)Copy_u32Size) ? 1 : 0;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read the next datagram
 * 	Parameters:                 - long long Copy_s64Socket: an open socket
 * 								- unsigned char *Copy_pu8Buffer, size_t Copy_u32Size: where it goes
 * 	Returns:                    - long: its size, or -1 when none is waiting
 * 	Preconditions:              - The socket is open
 * 	Side effects:               Reads, never blocks
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
long VCan_s32OsReceive(long long Copy_s64Socket, unsigned char *Copy_pu8Buffer, size_t Copy_u32Size)
{
	long Local_s32Read;

#if defined(_WIN32)
	Local_s32Read = (long)recv((SOCKET)Copy_s64Socket, (char *)Copy_pu8Buffer, (int)Copy_u32Size, 0);
#else
	Local_s32Read = (long)recv((int)Copy_s64Socket, Copy_pu8Buffer, Copy_u32Size, 0);
#endif

	/*would block, or a socket error (Windows also reports a datagram too big for the buffer that way): nothing to read*/
	return (Local_s32Read < 0) ? -1L : Local_s32Read;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to close a socket
 * 	Parameters:                 - long long Copy_s64Socket: an open socket
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Closes it; on Windows also ends its use of Winsock
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void VCan_vidOsClose(long long Copy_s64Socket)
{
#if defined(_WIN32)
	(void)closesocket((SOCKET)Copy_s64Socket);
	(void)WSACleanup();
#else
	(void)close((int)Copy_s64Socket);
#endif
}


/**************************************************************************************************************
 * 	Description:                This Function is used to find the bus port: VGT_VCAN_BUS when it's set, else the default
 * 	Parameters:                 - unsigned int Copy_u32Default: the port without VGT_VCAN_BUS
 * 	Returns:                    - unsigned int: the port, 0 when VGT_VCAN_BUS isn't a whole number 1..65535
 * 	Preconditions:              - None
 * 	Side effects:               Reads the environment
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
unsigned int VCan_u32OsPort(unsigned int Copy_u32Default)
{
	unsigned int Local_u32Port = Copy_u32Default;
	const char *Local_pText = getenv("VGT_VCAN_BUS");
	char *Local_pEnd = NULL;
	unsigned long Local_u32Value;

	if ((Local_pText != NULL) && (Local_pText[0] != '\0'))
	{
		Local_u32Value = strtoul(Local_pText, &Local_pEnd, 10);
		Local_u32Port = ((*Local_pEnd == '\0') && (Local_u32Value > 0uL) && (Local_u32Value <= VCAN_OS_MAX_PORT)) ? (unsigned int)Local_u32Value : 0u;
	}

	return Local_u32Port;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read this process' id, part of the sender token
 * 	Parameters:                 - void
 * 	Returns:                    - unsigned long: the process id
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
unsigned long VCan_u32OsProcessId(void)
{
#if defined(_WIN32)
	return (unsigned long)GetCurrentProcessId();
#else
	return (unsigned long)getpid();
#endif
}
