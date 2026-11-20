/***************************************************************************************************
 * @file:           CanIf_Prv.h
 * @brief:          This file contains the private macros of the CAN Interface (CanIf)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:30 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*only CanIf.c includes this file*/
#ifndef CANIF_PRV_H
#define CANIF_PRV_H


/******************* Defines *******************/

/*whether CanIf_Init ran [SWS_CANIF_00661]*/
#define CANIF_UNINIT                    ((uint8)0u)
#define CANIF_INIT                      ((uint8)1u)

/*the state kept per controller and per Tx L-PDU; "vgt generate config" refuses bigger configurations*/
#define CANIF_MAX_CONTROLLERS           8u
#define CANIF_MAX_TX_PDUS               64u

/*[SWS_CANIF_00893] a classic CAN frame carries at most 8 bytes*/
#define CANIF_MAX_DATA_LENGTH           8u

/*[SWS_Can_00416] the flag bits and the id bits of Can_IdType*/
#define CANIF_ID_FLAGS_MASK             0xC0000000uL
#define CANIF_ID_BITS_MASK              0x1FFFFFFFuL

/*the service ids of the APIs, for the Det reports [SWS_CANIF_00001 - 00699]*/
#define CANIF_SID_INIT                  ((uint8)0x01u)
#define CANIF_SID_SET_CONTROLLER_MODE   ((uint8)0x03u)
#define CANIF_SID_GET_CONTROLLER_MODE   ((uint8)0x04u)
#define CANIF_SID_SET_PDU_MODE          ((uint8)0x09u)
#define CANIF_SID_GET_PDU_MODE          ((uint8)0x0Au)
#define CANIF_SID_GET_VERSION_INFO      ((uint8)0x0Bu)
#define CANIF_SID_TX_CONFIRMATION       ((uint8)0x13u)
#define CANIF_SID_RX_INDICATION         ((uint8)0x14u)
#define CANIF_SID_CONTROLLER_BUS_OFF    ((uint8)0x16u)
#define CANIF_SID_CONTROLLER_MODE_IND   ((uint8)0x17u)
#define CANIF_SID_TRANSMIT              ((uint8)0x49u)
#define CANIF_SID_GET_ERROR_STATE       ((uint8)0x4Bu)


#endif /* CANIF_PRV_H */
