/***************************************************************************************************
 * @file:           Com_Prv.h
 * @brief:          This file contains the private macros of the COM module and what the generated main functions call
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     10:49 AM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*only Com.c and the generated Com_Cfg.c include this file*/
#ifndef COM_PRV_H
#define COM_PRV_H


/******************* Defines *******************/

/*[SWS_Com_00442] Com's Det instance is always 0*/
#define COM_INSTANCE_ID                 ((uint8)0u)

/*the signal table's "no ComUser callback"*/
#define COM_NO_CALLBACK                 ((uint8)0xFFu)

/*the service ids of the APIs, for the Det reports [SWS_Com_00432 - 00399]*/
#define COM_SID_INIT                    ((uint8)0x01u)
#define COM_SID_DEINIT                  ((uint8)0x02u)
#define COM_SID_GET_VERSION_INFO        ((uint8)0x09u)
#define COM_SID_SEND_SIGNAL             ((uint8)0x0Au)
#define COM_SID_RECEIVE_SIGNAL          ((uint8)0x0Bu)
#define COM_SID_TX_CONFIRMATION         ((uint8)0x40u)
#define COM_SID_RX_INDICATION           ((uint8)0x42u)


/******************* Function Prototypes *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used by the generated Com_MainFunctionTx_<name> to send the DIRECT
 * 								I-PDUs a signal asked for [SWS_Com_00399, 00625], through PduR_ComTransmit [SWS_Com_00138]
 * 	Parameters:                 - uint8 Copy_u8Instance: the index of the ComMainFunctionTx (by short name)
 * 	Returns:                    - void
 * 	Preconditions:              - None; before Com_Init it simply returns [SWS_Com_00665]
 * 	Side effects:               Calls PduR_ComTransmit
 * 	Post Conditions:            No send request left; a failed one isn't retried (no ComRetryFailedTransmitRequests, SWS_Com_00773)
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non for the same instance
 *************************************************************************************************************/
void Com_vidMainTx(uint8 Copy_u8Instance);


/**************************************************************************************************************
 * 	Description:                This Function is used by the generated Com_MainFunctionRx_<name> to unpack and notify
 * 								the DEFERRED I-PDUs received since the last call [SWS_Com_00398, 00301]
 * 	Parameters:                 - uint8 Copy_u8Instance: the index of the ComMainFunctionRx (by short name)
 * 	Returns:                    - void
 * 	Preconditions:              - None; before Com_Init it simply returns [SWS_Com_00664]
 * 	Side effects:               Updates the I-PDU buffers, calls the COM_RX_ACK callbacks
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non for the same instance
 *************************************************************************************************************/
void Com_vidMainRx(uint8 Copy_u8Instance);


#endif /* COM_PRV_H */
