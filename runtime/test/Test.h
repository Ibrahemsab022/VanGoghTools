/***************************************************************************************************
 * @file:           Test.h
 * @brief:          This file contains the small test harness of the C runtime tests (test code only, not shipped in an ECU)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     01:29 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*test code: printf is fine here, the MISRA rules apply to the runtime, not to its tests*/
#ifndef TEST_H
#define TEST_H


/******************* Includes *******************/

#include <stdio.h>


/******************* Defines *******************/

/*checks one condition and remembers where it failed; the text of the condition is printed with it*/
#define TEST_CHECK(Cond)                Test_vidCheck(((Cond) ? 1 : 0), #Cond, __FILE__, __LINE__)


/******************* Globals *******************/

/*one test program is one file, so the counters can live here*/
static unsigned int Test_u32Checks = 0u;
static unsigned int Test_u32Failures = 0u;


/******************* Implementations *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to count one check and print it when it failed
 * 	Parameters:                 - int Copy_s32Passed: 1 if the condition held
 * 								- const char *Copy_pText, *Copy_pFile, int Copy_s32Line: the condition and where it is
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Prints a failed check to stdout
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static inline void Test_vidCheck(int Copy_s32Passed, const char *Copy_pText, const char *Copy_pFile, int Copy_s32Line)
{
	Test_u32Checks++;

	if (Copy_s32Passed == 0)
	{
		Test_u32Failures++;
		printf("%s:%d: check failed: %s\n", Copy_pFile, Copy_s32Line, Copy_pText);
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to print the result and give main() its exit code
 * 	Parameters:                 - void
 * 	Returns:                    - int: 0 when every check passed, 1 otherwise
 * 	Preconditions:              - None
 * 	Side effects:               Prints "<n> checks, <m> failed"
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static inline int Test_s32Exit(void)
{
	printf("%u checks, %u failed\n", Test_u32Checks, Test_u32Failures);

	return (Test_u32Failures == 0u) ? 0 : 1;
}


#endif /* TEST_H */
