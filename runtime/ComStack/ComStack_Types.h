/***************************************************************************************************
 * @file:           ComStack_Types.h
 * @brief:          This file contains the types shared by the communication stack modules (SWS_CommunicationStackTypes)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     01:29 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*protected against multiple inclusion [SWS_BSW_00249]*/
#ifndef COMSTACK_TYPES_H
#define COMSTACK_TYPES_H


/******************* Includes *******************/

/*the standard types, and with them the platform types [SWS_CommunicationStackTypes 5.1]*/
#include "Std_Types.h"

/*PduIdType and PduLengthType, generated per ECU from EcuC [SWS_Comtype_00015, SWS_Comtype_00030]*/
#include "ComStack_Cfg.h"


/******************* Types *******************/

/*[SWS_COMTYPE_00011] a Pdu: where its payload and meta data are, and how long the payload is in bytes*/
typedef struct
{
	uint8 *SduDataPtr;
	uint8 *MetaDataPtr;
	PduLengthType SduLength;
} PduInfoType;

/*[SWS_COMTYPE_00036] the identifier of a partial network cluster*/
typedef uint8 PNCHandleType;

/*[SWS_COMTYPE_00031] the transport protocol parameter that has to be changed*/
typedef enum
{
	TP_STMIN = 0x00,
	TP_BS = 0x01,
	TP_BC = 0x02
} TPParameterType;

/*[SWS_COMTYPE_00012] the result of a buffer request*/
typedef enum
{
	BUFREQ_OK = 0x00,
	BUFREQ_E_NOT_OK = 0x01,
	BUFREQ_E_BUSY = 0x02,
	BUFREQ_E_OVFL = 0x03
} BufReq_ReturnType;

/*[SWS_COMTYPE_00027] the state of a transport protocol buffer*/
typedef enum
{
	TP_DATACONF = 0x00,
	TP_DATARETRY = 0x01,
	TP_CONFPENDING = 0x02
} TpDataStateType;

/*[SWS_COMTYPE_00037] what to do with a transport protocol buffer, and how many bytes to send again*/
typedef struct
{
	TpDataStateType TpDataState;
	PduLengthType TxTpDataCnt;
} RetryInfoType;

/*[SWS_COMTYPE_00038] the identifier of a communication channel, zero based*/
typedef uint8 NetworkHandleType;

/*[SWS_COMTYPE_91001] (draft) the handle ids of Com and LdCom user callbacks*/
typedef uint16 CbkHandleIdType;


#endif /* COMSTACK_TYPES_H */
