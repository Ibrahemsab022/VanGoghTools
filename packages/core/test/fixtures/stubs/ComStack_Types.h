/***************************************************************************************************
 * @file:           ComStack_Types.h
 * @brief:          Test-only stand-in for ComStack_Types.h: the one type Rte_Cbk.h needs, until X1 brings the real file
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           18-11-2026
 * Last Update:     10:14 PM, Wednesday, November 18, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*test-only: the real ComStack_Types.h replaces this file in X1*/
#ifndef COMSTACK_TYPES_H
#define COMSTACK_TYPES_H


/******************* Includes *******************/

/*uint16*/
#include "Std_Types.h"


/******************* Types *******************/

/*[SWS_COMTYPE_91001] (draft) the handle ids of Com user callbacks*/
typedef uint16 CbkHandleIdType;


#endif /* COMSTACK_TYPES_H */
