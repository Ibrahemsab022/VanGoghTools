/***************************************************************************************************
 * @file:           Com.h
 * @brief:          Test-only stand-in for Com.h: the declarations Rte.c and PduR call, with the exact SWS_COM signatures, until X3c
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           18-11-2026
 * Last Update:     10:53 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*test-only: declarations, no implementation. Rte.c compiles against these, so a wrong call or type fails the build*/
#ifndef COM_H
#define COM_H


/******************* Includes *******************/

/*Std_ReturnType, uint8, uint16*/
#include "Std_Types.h"

/*PduIdType, PduInfoType for the PduR callbacks*/
#include "ComStack_Types.h"

/*the ComConf_ComSignal_<name> handles of this ECU [TPS_ECUC_02108]*/
#include "Com_Cfg.h"


/******************* Return codes *******************/

/*[SWS_Com_00865] the codes Com returns on top of E_OK*/
#define COM_SERVICE_NOT_AVAILABLE ((uint8)0x80u)
#define COM_BUSY ((uint8)0x81u)


/******************* Types *******************/

/*[SWS_Com_00820] the signal object identifier*/
typedef uint16 Com_SignalIdType;


/******************* Function Prototypes *******************/

/*[SWS_Com_00197]*/
uint8 Com_SendSignal(Com_SignalIdType SignalId, const void *SignalDataPtr);

/*[SWS_Com_00198]*/
uint8 Com_ReceiveSignal(Com_SignalIdType SignalId, void *SignalDataPtr);

/*[SWS_Com_00123] PduR passes a received I-PDU (X3b)*/
void Com_RxIndication(PduIdType RxPduId, const PduInfoType *PduInfoPtr);

/*[SWS_Com_00124] PduR confirms a sent I-PDU (X3b)*/
void Com_TxConfirmation(PduIdType TxPduId, Std_ReturnType result);


#endif /* COM_H */
