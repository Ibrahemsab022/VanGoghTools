/***************************************************************************************************
 * @file:           PduR_Prv.h
 * @brief:          This file contains the private macros of the PDU Router (PduR)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     10:53 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*only PduR.c includes this file*/
#ifndef PDUR_PRV_H
#define PDUR_PRV_H


/******************* Defines *******************/

/*[SWS_PduR_00742] PDUR_UNINIT, PDUR_ONLINE*/
#define PDUR_UNINIT                     ((uint8)0u)
#define PDUR_ONLINE                     ((uint8)1u)

/*[SWS_PduR_00824] the Det instance is the caller's module id; 0 for PduR's own services*/
#define PDUR_INSTANCE_OWN               ((uint8)0u)
#define PDUR_INSTANCE_COM               ((uint8)50u)
#define PDUR_INSTANCE_CANIF             ((uint8)60u)

/*the service ids of the APIs, for the Det reports [SWS_PduR_00334 - 00406]*/
#define PDUR_SID_INIT                   ((uint8)0xF0u)
#define PDUR_SID_GET_VERSION_INFO       ((uint8)0xF1u)
#define PDUR_SID_GET_CONFIGURATION_ID   ((uint8)0xF2u)
#define PDUR_SID_TX_CONFIRMATION        ((uint8)0x40u)
#define PDUR_SID_RX_INDICATION          ((uint8)0x42u)
#define PDUR_SID_TRANSMIT               ((uint8)0x49u)


#endif /* PDUR_PRV_H */
