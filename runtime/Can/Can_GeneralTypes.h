/***************************************************************************************************
 * @file:           Can_GeneralTypes.h
 * @brief:          This file contains the types shared by the CAN modules Can, CanIf and CanTrcv
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:50 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*[SWS_Can_00436] the types Can, CanIf and CanTrcv share; protected against multiple inclusion [SWS_BSW_00249]*/
#ifndef CAN_GENERALTYPES_H
#define CAN_GENERALTYPES_H


/******************* Includes *******************/

/*[SWS_Can_00222] PduIdType, PduInfoType and with them Std_Types.h*/
#include "ComStack_Types.h"


/******************* Defines *******************/

/*[SWS_Can_00039] Can_Write's extra return value: no free transmit object*/
#define CAN_BUSY                        ((Std_ReturnType)0x02u)

/*[SWS_Can_00416] the two most significant bits of Can_IdType: extended id, CAN FD*/
#define CAN_ID_EXTENDED_FLAG            0x80000000uL
#define CAN_ID_FD_FLAG                  0x40000000uL


/******************* Types *******************/

/*[SWS_Can_00416] the id of an L-PDU, its two most significant bits say extended and CAN FD*/
typedef uint32 Can_IdType;

/*[SWS_Can_00429] a hardware object handle; the extended range, CanObjectId goes up to 65535 [ECUC_Can_00326]*/
typedef uint16 Can_HwHandleType;

/*[SWS_Can_00415] one L-PDU for Can_Write*/
typedef struct
{
	PduIdType swPduHandle;
	uint8 length;
	Can_IdType id;
	uint8 *sdu;
} Can_PduType;

/*[SWS_CAN_00496] which hardware object of which controller got a frame, and its id*/
typedef struct
{
	Can_IdType CanId;
	Can_HwHandleType Hoh;
	uint8 ControllerId;
} Can_HwType;

/*[SWS_Can_91003] the error states of a CAN controller*/
typedef enum
{
	CAN_ERRORSTATE_ACTIVE,
	CAN_ERRORSTATE_PASSIVE,
	CAN_ERRORSTATE_BUSOFF
} Can_ErrorStateType;

/*[SWS_Can_91013] the states of a CAN controller*/
typedef enum
{
	CAN_CS_UNINIT = 0x00,
	CAN_CS_STARTED = 0x01,
	CAN_CS_STOPPED = 0x02,
	CAN_CS_SLEEP = 0x03
} Can_ControllerStateType;

/*[SWS_Can_91021] the CAN error types hardware can report*/
typedef enum
{
	CAN_ERROR_BIT_MONITORING1 = 0x01,
	CAN_ERROR_BIT_MONITORING0 = 0x02,
	CAN_ERROR_BIT = 0x03,
	CAN_ERROR_CHECK_ACK_FAILED = 0x04,
	CAN_ERROR_ACK_DELIMITER = 0x05,
	CAN_ERROR_ARBITRATION_LOST = 0x06,
	CAN_ERROR_OVERLOAD = 0x07,
	CAN_ERROR_CHECK_FORM_FAILED = 0x08,
	CAN_ERROR_CHECK_STUFFING_FAILED = 0x09,
	CAN_ERROR_CHECK_CRC_FAILED = 0x0A,
	CAN_ERROR_BUS_LOCK = 0x0B
} Can_ErrorType;


#endif /* CAN_GENERALTYPES_H */
