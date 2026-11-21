/***************************************************************************************************
 * @file:           Os_Host.h
 * @brief:          This file contains the host layer of the OS: the host's clock, sleeping and ending the process
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     02:51 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Private to Os. Plain C types only, on purpose: the Windows headers define their own "boolean", which clashes
 * with Platform_Types.h, so Os_Host.c (system headers) and Os.c (AUTOSAR types) never meet in one file.
 */
#ifndef OS_HOST_H
#define OS_HOST_H


/******************* Function Prototypes *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to read the host's monotonic clock, the timer unit of the
 * 								HARDWARE counters
 * 	Parameters:                 - void
 * 	Returns:                    - unsigned long long: microseconds since some fixed point, never going back
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
unsigned long long Os_u64HostMicros(void);


/**************************************************************************************************************
 * 	Description:                This Function is used to let the host run other processes while no task is ready
 * 	Parameters:                 - unsigned int Copy_u32Micros: how long, at least; Windows sleeps whole milliseconds
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Blocks the calling thread
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
void Os_vidHostSleep(unsigned int Copy_u32Micros);


/**************************************************************************************************************
 * 	Description:                This Function is used to end the virtual ECU's process, what ShutdownOS does on the host
 * 	Parameters:                 - int Copy_s32Code: the exit code
 * 	Returns:                    - void, it doesn't return
 * 	Preconditions:              - None
 * 	Side effects:               Flushes stdout and ends the process
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void Os_vidHostExit(int Copy_s32Code);


#endif /* OS_HOST_H */
