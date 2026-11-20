/***************************************************************************************************
 * @file:           Can_Prv.h
 * @brief:          This file contains the private macros of the Can driver
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     02:50 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*only Can.c includes this file*/
#ifndef CAN_PRV_H
#define CAN_PRV_H


/******************* Defines *******************/

/*[SWS_Can_00103] the driver state machine: CAN_UNINIT, CAN_READY*/
#define CAN_DRIVER_UNINIT               ((uint8)0u)
#define CAN_DRIVER_READY                ((uint8)1u)

/*the state kept per controller and per hardware object; "vgt generate config" refuses bigger configurations*/
#define CAN_MAX_CONTROLLERS             8u
#define CAN_MAX_HARDWARE_OBJECTS        64u

/*[SWS_Can_00416] the id bits: 11 for standard, 29 for extended ids*/
#define CAN_STANDARD_ID_MASK            0x000007FFuL
#define CAN_EXTENDED_ID_MASK            0x1FFFFFFFuL

/*[SWS_Can_00218] a classic CAN frame carries at most 8 bytes*/
#define CAN_MAX_DATA_LENGTH             8u

/*the service ids of the APIs, for the Det reports [SWS_Can_00223 - 91014]*/
#define CAN_SID_INIT                    ((uint8)0x00u)
#define CAN_SID_SET_CONTROLLER_MODE     ((uint8)0x03u)
#define CAN_SID_WRITE                   ((uint8)0x06u)
#define CAN_SID_GET_VERSION_INFO        ((uint8)0x07u)
#define CAN_SID_DEINIT                  ((uint8)0x10u)
#define CAN_SID_GET_ERROR_STATE         ((uint8)0x11u)
#define CAN_SID_GET_CONTROLLER_MODE     ((uint8)0x12u)


#endif /* CAN_PRV_H */
