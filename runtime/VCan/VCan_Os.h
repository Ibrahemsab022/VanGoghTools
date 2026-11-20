/***************************************************************************************************
 * @file:           VCan_Os.h
 * @brief:          This file contains the operating system layer of the virtual CAN bus: sockets, the bus port, the process id
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Private to VCan. Plain C types only, on purpose: the Windows headers define their own "boolean", which clashes
 * with Platform_Types.h, so VCan_Os.c (system headers) and VCan.c (AUTOSAR types) never meet in one file.
 */
#ifndef VCAN_OS_H
#define VCAN_OS_H


/******************* Includes *******************/

/*size_t*/
#include <stddef.h>


/******************* Defines *******************/

/*what a closed socket holds*/
#define VCAN_OS_NO_SOCKET               (-1LL)


/******************* Function Prototypes *******************/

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
long long VCan_s64OsOpen(const char *Copy_pGroup, unsigned int Copy_u32Port);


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
int VCan_s32OsSend(long long Copy_s64Socket, const char *Copy_pGroup, unsigned int Copy_u32Port, const unsigned char *Copy_pu8Data, size_t Copy_u32Size);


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
long VCan_s32OsReceive(long long Copy_s64Socket, unsigned char *Copy_pu8Buffer, size_t Copy_u32Size);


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
void VCan_vidOsClose(long long Copy_s64Socket);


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
unsigned int VCan_u32OsPort(unsigned int Copy_u32Default);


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
unsigned long VCan_u32OsProcessId(void);


#endif /* VCAN_OS_H */
