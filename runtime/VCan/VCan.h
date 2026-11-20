/***************************************************************************************************
 * @file:           VCan.h
 * @brief:          This file contains the interface of the virtual CAN bus: CAN frames as UDP multicast datagrams on this host
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:11 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * The virtual bus is VanGoghTools' own, not part of AUTOSAR: it stands in for the CAN hardware of a virtual ECU.
 * Every process on the same bus joins one UDP multicast group on this host, 239.255.86.71, on port 47100, or on
 * the port given in the environment variable VGT_VCAN_BUS. The TTL is 0, so no frame ever leaves the host.
 *
 * One datagram is one CAN frame, 24 bytes (multi-byte fields big endian):
 *   0..1   'V' 'G'          magic
 *   2      1                format version
 *   3      flags            bit 0: extended (29 bit) id, the other bits 0
 *   4..7   id               the CAN id, 11 or 29 bits
 *   8      dlc              0..8 data bytes
 *   9..11  0                reserved
 *   12..15 sender token     who sent it, so a sender drops its own frames when they loop back
 *   16..23 data             dlc bytes used, the rest 0
 */
#ifndef VCAN_H
#define VCAN_H


/******************* Includes *******************/

/*uint8, uint32, Std_ReturnType*/
#include "Std_Types.h"


/******************* Defines *******************/

/*the bus everyone uses unless VGT_VCAN_BUS names another port*/
#define VCAN_GROUP                      "239.255.86.71"
#define VCAN_DEFAULT_PORT               47100u

/*the datagram layout described above*/
#define VCAN_DATAGRAM_SIZE              24u
#define VCAN_MAX_DATA                   8u


/******************* Types *******************/

/*one classic CAN frame*/
typedef struct
{
	uint32 u32Id;
	boolean bExtended;
	uint8 u8Dlc;
	uint8 au8Data[VCAN_MAX_DATA];
} VCan_Frame_t;

/*one open connection to the bus; a process may open several, each one hears the others*/
typedef struct
{
	sint64 s64Socket; /*an int on POSIX, a SOCKET (pointer sized) on Windows; -1 when closed*/
	uint32 u32Token;
	uint16 u16Port;
} VCan_Bus_t;


/******************* Function Prototypes *******************/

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
Std_ReturnType VCan_Open(VCan_Bus_t *Copy_pBus);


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
Std_ReturnType VCan_Send(const VCan_Bus_t *Copy_pBus, const VCan_Frame_t *Copy_pFrame);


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
Std_ReturnType VCan_Receive(const VCan_Bus_t *Copy_pBus, VCan_Frame_t *Copy_pFrame);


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
void VCan_Close(VCan_Bus_t *Copy_pBus);


#endif /* VCAN_H */
