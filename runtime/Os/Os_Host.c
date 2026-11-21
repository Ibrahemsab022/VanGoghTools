/***************************************************************************************************
 * @file:           Os_Host.c
 * @brief:          This file contains the host layer of the OS on POSIX and Windows: clock, sleep, exit
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     02:51 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Host platform code, like VCan_Os.c. It deliberately leaves the MISRA C:2012 subset (system clocks, exit),
 * which is why Os.c never does this itself. No AUTOSAR header in here: see Os_Host.h.
 */

/******************* Includes *******************/

/*POSIX: clock_gettime and nanosleep are only declared with this before the first system header*/
#if !defined(_WIN32)
#define _POSIX_C_SOURCE 199309L
#endif

#include <stdio.h>
#include <stdlib.h>

#if defined(_WIN32)
#include <windows.h>
#else
#include <time.h>
#endif

#include "Os_Host.h"


/******************* Implementations *******************/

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
unsigned long long Os_u64HostMicros(void)
{
	unsigned long long Local_u64Micros = 0uLL;

#if defined(_WIN32)
	LARGE_INTEGER Local_stCount;
	LARGE_INTEGER Local_stFrequency;

	/*the performance counter is monotonic; split the division so the multiplication can't overflow*/
	if ((QueryPerformanceCounter(&Local_stCount) != 0) && (QueryPerformanceFrequency(&Local_stFrequency) != 0) && (Local_stFrequency.QuadPart > 0))
	{
		unsigned long long Local_u64Count = (unsigned long long)Local_stCount.QuadPart;
		unsigned long long Local_u64Frequency = (unsigned long long)Local_stFrequency.QuadPart;

		Local_u64Micros = ((Local_u64Count / Local_u64Frequency) * 1000000uLL) + (((Local_u64Count % Local_u64Frequency) * 1000000uLL) / Local_u64Frequency);
	}

#else
	struct timespec Local_stNow;

	if (clock_gettime(CLOCK_MONOTONIC, &Local_stNow) == 0)
	{
		Local_u64Micros = ((unsigned long long)Local_stNow.tv_sec * 1000000uLL) + ((unsigned long long)Local_stNow.tv_nsec / 1000uLL);
	}
#endif

	return Local_u64Micros;
}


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
void Os_vidHostSleep(unsigned int Copy_u32Micros)
{
#if defined(_WIN32)
	/*rounded up, Sleep(0) would only give the rest of the time slice away*/
	Sleep((DWORD)((Copy_u32Micros + 999u) / 1000u));

#else
	struct timespec Local_stWait;

	Local_stWait.tv_sec = (time_t)(Copy_u32Micros / 1000000u);
	Local_stWait.tv_nsec = (long)(Copy_u32Micros % 1000000u) * 1000L;
	(void)nanosleep(&Local_stWait, NULL);
#endif
}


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
void Os_vidHostExit(int Copy_s32Code)
{
	(void)fflush(stdout);
	exit(Copy_s32Code);
}
