/***************************************************************************************************
 * @file:           Rte_Cbk.h
 * @brief:          Test-only stand-in for Rte_Cbk.h: the COM callback of the RTE, with the signature "vgt generate rte" writes
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     10:49 AM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*test-only: the Com tests have no SWCs, so no generated RTE; the test programs define Rte_COMCbk themselves*/
#ifndef RTE_CBK_H
#define RTE_CBK_H


/******************* Includes *******************/

/*CbkHandleIdType [SWS_COMTYPE_91001]*/
#include "ComStack_Types.h"


/******************* Function Prototypes *******************/

/*[SWS_Rte_91123, SWS_Rte_04616] (draft) the COM_RX_ACK callback of the RTE's ComUserModuleCnf*/
void Rte_COMCbk(CbkHandleIdType Copy_ComUserCbkHandleId);


#endif /* RTE_CBK_H */
