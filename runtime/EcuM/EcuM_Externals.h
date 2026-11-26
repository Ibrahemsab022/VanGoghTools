/***************************************************************************************************
 * @file:           EcuM_Externals.h
 * @brief:          This file contains the prototypes of the EcuM callouts, generated into EcuM_Callout_Stubs.c
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           26-11-2026
 * Last Update:     05:30 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*[SWS_BSW_00249] protected against multiple inclusion*/
#ifndef ECUM_EXTERNALS_H
#define ECUM_EXTERNALS_H


/******************* Includes *******************/

/*void and the like*/
#include "Std_Types.h"


/******************* Function Prototypes *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to initialize the drivers of init block 0 [SWS_EcuM_02905],
 * 								generated from EcuMDriverInitListZero
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None, it's the first thing EcuM_Init does
 * 	Side effects:               Calls each module's init function in INDEX order
 * 	Post Conditions:            Those modules are initialized
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void EcuM_AL_DriverInitZero(void);

/**************************************************************************************************************
 * 	Description:                This Function is used to initialize the drivers of init block I [SWS_EcuM_02907],
 * 								generated from EcuMDriverInitListOne
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - EcuM_AL_DriverInitZero ran
 * 	Side effects:               Calls each module's init function in INDEX order
 * 	Post Conditions:            Those modules are initialized, the OS can start
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void EcuM_AL_DriverInitOne(void);


#endif /* ECUM_EXTERNALS_H */
