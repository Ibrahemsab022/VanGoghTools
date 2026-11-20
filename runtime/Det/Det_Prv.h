/***************************************************************************************************
 * @file:           Det_Prv.h
 * @brief:          This file contains the private macros and types of the Default Error Tracer (Det)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     01:29 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*only Det.c includes this file*/
#ifndef DET_PRV_H
#define DET_PRV_H


/******************* Defines *******************/

/*whether Det_Init ran [SWS_Det_00024, SWS_Det_00208]*/
#define DET_UNINIT                      ((uint8)0u)
#define DET_INIT                        ((uint8)1u)

/*whether a report is calling its hooks right now [SWS_Det_00026]*/
#define DET_IDLE                        ((uint8)0u)
#define DET_BUSY                        ((uint8)1u)

/*[SWS_Det_00011] the service id of Det_GetVersionInfo, for its own DET_E_PARAM_POINTER report*/
#define DET_SID_GET_VERSION_INFO        ((uint8)0x03u)


/******************* Types *******************/

/*[SWS_Det_00180] every hook and callout has the signature of the report that calls it*/
typedef Std_ReturnType (*Det_pfHook_t)(uint16 Copy_u16ModuleId, uint8 Copy_u8InstanceId, uint8 Copy_u8ApiId, uint8 Copy_u8ErrorId);


#endif /* DET_PRV_H */
