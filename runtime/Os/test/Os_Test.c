/***************************************************************************************************
 * @file:           Os_Test.c
 * @brief:          This file contains the unit test of the OS against os-loop.arxml: scheduling, RES_SCHEDULER, counters, alarms, hooks
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     02:51 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * "Os_Test" starts the OS in OSDEFAULTAPPMODE: Task_Main runs the checks, the tasks log one letter each time they run
 * (S StartupHook, M/m Task_Main start/end, H Task_High, N/n Task_NonPre, r RES_SCHEDULER taken, X Task_MissingEnd,
 * l Task_Low2, L Task_Low, W Task_Hw), and Task_Hw, 20 host milliseconds after Task_Main set its alarm, checks the
 * whole log and shuts down. "Os_Test other" starts in AppMode_Other, "Os_Test bad" with a mode the OS doesn't know.
 * The exit code is what ShutdownOS was given.
 */

/******************* Includes *******************/

#include <string.h>

/*TEST_CHECK, Test_s32Exit*/
#include "Test.h"

/*the OS and this configuration's object names*/
#include "Os.h"

/*the host's clock, to see Task_Hw come on time*/
#include "Os_Host.h"


/******************* Defines *******************/

/*checks a failing call: its status, and that the ErrorHook got the same one*/
#define TEST_ERROR(Call, Status)        do { TEST_CHECK((Call) == (Status)); TEST_CHECK(Test_u8LastError == (Status)); Test_u8LastError = E_OK; } while (0)

/*a mode os-loop.arxml doesn't have*/
#define TEST_BAD_MODE                   ((AppModeType)7u)


/******************* Globals *******************/

/*the letters of what ran, in order*/
static char Test_acLog[64];
static unsigned int Test_u32LogLength = 0u;

/*what the hooks saw*/
static StatusType Test_u8LastError = E_OK;
static unsigned int Test_u32Pre = 0u;
static unsigned int Test_u32Post = 0u;
static unsigned int Test_u32PreWithoutTask = 0u;

/*the mode main started the OS in*/
static AppModeType Test_u8Mode = 0u;

/*how often Task_High ran, and when Task_Main set Alarm_Hw*/
static unsigned int Test_u32HighRuns = 0u;
static unsigned long long Test_u64HwStart = 0uLL;


/******************* Helpers *******************/

/*adds one letter to the log*/
static void Test_vidLog(char Copy_cLetter)
{
	if (Test_u32LogLength < (sizeof(Test_acLog) - 1u))
	{
		Test_acLog[Test_u32LogLength] = Copy_cLetter;
		Test_u32LogLength++;
		Test_acLog[Test_u32LogLength] = '\0';
	}
}


/*checks the log so far, and prints it when it differs*/
static void Test_vidLogIs(const char *Copy_pExpected)
{
	TEST_CHECK(strcmp(Test_acLog, Copy_pExpected) == 0);

	if (strcmp(Test_acLog, Copy_pExpected) != 0)
	{
		printf("log is \"%s\", expected \"%s\"\n", Test_acLog, Copy_pExpected);
	}
}


/*SOFTWARE ticks on Counter_Sw*/
static void Test_vidTicks(unsigned int Copy_u32Ticks)
{
	unsigned int Local_u32Tick;

	for (Local_u32Tick = 0u; Local_u32Tick < Copy_u32Ticks; Local_u32Tick++)
	{
		TEST_CHECK(IncrementCounter(Counter_Sw) == E_OK);
	}
}


/******************* Hooks *******************/

/*[OSEK OS 2.2.3 13.8.2.1] every failing service lands here*/
void ErrorHook(StatusType Error)
{
	Test_u8LastError = Error;
}


/*[OSEK OS 2.2.3 13.8.2.2] a task is running already, GetTaskID knows it*/
void PreTaskHook(void)
{
	TaskType Local_u8Task = INVALID_TASK;

	Test_u32Pre++;

	if ((GetTaskID(&Local_u8Task) != E_OK) || (Local_u8Task == INVALID_TASK))
	{
		Test_u32PreWithoutTask++;
	}
}


/*[OSEK OS 2.2.3 13.8.2.3]*/
void PostTaskHook(void)
{
	Test_u32Post++;
}


/*[OSEK OS 2.2.3 13.8.2.4, 11.3] the OS is set up, but no task is running or even activated yet*/
void StartupHook(void)
{
	TaskType Local_u8Task = 0u;
	TaskStateType Local_u8State = RUNNING;

	Test_vidLog('S');
	TEST_CHECK(GetActiveApplicationMode() == Test_u8Mode);
	TEST_CHECK((GetTaskID(&Local_u8Task) == E_OK) && (Local_u8Task == INVALID_TASK));
	TEST_CHECK((GetTaskState(Task_Main, &Local_u8State) == E_OK) && (Local_u8State == SUSPENDED));
	TEST_ERROR(TerminateTask(), E_OS_CALLEVEL);
	TEST_ERROR(GetResource(RES_SCHEDULER), E_OS_CALLEVEL);
}


/*[OSEK OS 2.2.3 13.8.2.5] the exit code follows*/
void ShutdownHook(StatusType Error)
{
	printf("ShutdownHook %u\n", (unsigned int)Error);
}


/******************* Tasks *******************/

/*priority 1, FULL, autostart in OSDEFAULTAPPMODE: the checks*/
TASK(Task_Main)
{
	TaskType Local_u8Task = INVALID_TASK;
	TaskStateType Local_u8State = SUSPENDED;
	TickType Local_u32Tick = 0u;
	AlarmBaseType Local_stBase = { 0u, 0u, 0u };
	unsigned int Local_u32Runs;

	Test_vidLog('M');

	/*[OSEK OS 2.2.3 13.2.3.5, 13.2.3.6] who runs*/
	TEST_CHECK((GetTaskID(&Local_u8Task) == E_OK) && (Local_u8Task == Task_Main));
	TEST_CHECK((GetTaskState(Task_Main, &Local_u8State) == E_OK) && (Local_u8State == RUNNING));
	TEST_CHECK(GetActiveApplicationMode() == OSDEFAULTAPPMODE);

	/*EXTENDED status: wrong arguments, and each error reaches the ErrorHook [SWS_Os_00566]*/
	TEST_ERROR(ActivateTask(99u), E_OS_ID);
	TEST_ERROR(ActivateTask(Task_Main), E_OS_LIMIT);
	TEST_ERROR(GetTaskID(NULL_PTR), E_OS_PARAM_POINTER);
	TEST_ERROR(GetTaskState(99u, &Local_u8State), E_OS_ID);
	TEST_ERROR(GetTaskState(Task_Main, NULL_PTR), E_OS_PARAM_POINTER);

	/*[OSEK OS 2.2.3 4.6.1] FULL: the higher priority task runs inside ActivateTask*/
	TEST_CHECK(ActivateTask(Task_High) == E_OK);
	Test_vidLogIs("SMH");

	/*[OSEK OS 2.2.3 4.6.2, 13.2.3.4] NON: Task_NonPre holds Task_High back until Schedule and until its end*/
	TEST_CHECK(ActivateTask(Task_NonPre) == E_OK);
	Test_vidLogIs("SMHNnHH");

	/*[OSEK OS 2.2.3 13.4.3] RES_SCHEDULER: nothing preempts the holder*/
	TEST_CHECK(GetResource(RES_SCHEDULER) == E_OK);
	TEST_ERROR(GetResource(RES_SCHEDULER), E_OS_ACCESS);
	TEST_ERROR(GetResource(7u), E_OS_ID);
	TEST_CHECK(ActivateTask(Task_High) == E_OK);
	TEST_CHECK((GetTaskState(Task_High, &Local_u8State) == E_OK) && (Local_u8State == READY));
	TEST_ERROR(TerminateTask(), E_OS_RESOURCE);
	TEST_ERROR(Schedule(), E_OS_RESOURCE);
	Test_vidLog('r');
	TEST_CHECK(ReleaseResource(RES_SCHEDULER) == E_OK);
	TEST_ERROR(ReleaseResource(RES_SCHEDULER), E_OS_NOFUNC);
	TEST_ERROR(ReleaseResource(7u), E_OS_ID);
	Test_vidLogIs("SMHNnHHrH");

	/*Schedule in a FULL task changes nothing*/
	TEST_CHECK(Schedule() == E_OK);

	/*[SWS_Os_00052, 00069, 00070] Task_MissingEnd returns holding RES_SCHEDULER: E_OS_MISSINGEND, ended, released*/
	TEST_CHECK(ActivateTask(Task_MissingEnd) == E_OK);
	TEST_CHECK(Test_u8LastError == E_OS_MISSINGEND);
	Test_u8LastError = E_OK;
	TEST_CHECK((GetTaskState(Task_MissingEnd, &Local_u8State) == E_OK) && (Local_u8State == SUSPENDED));
	TEST_CHECK(GetResource(RES_SCHEDULER) == E_OK);
	TEST_CHECK(ReleaseResource(RES_SCHEDULER) == E_OK);
	Test_vidLogIs("SMHNnHHrHX");

	/*[SWS_Os_00383, 00376, 00566] Counter_Sw starts at 0 [OSEK OS 2.2.3 11.3]*/
	TEST_CHECK((GetCounterValue(Counter_Sw, &Local_u32Tick) == E_OK) && (Local_u32Tick == 0u));
	TEST_ERROR(GetCounterValue(99u, &Local_u32Tick), E_OS_ID);
	TEST_ERROR(GetCounterValue(Counter_Sw, NULL_PTR), E_OS_PARAM_POINTER);

	/*[SWS_Os_00476] Alarm_Auto autostarted ABSOLUTE at 3; Alarm_Other only autostarts in AppMode_Other*/
	TEST_CHECK((GetAlarm(Alarm_Auto, &Local_u32Tick) == E_OK) && (Local_u32Tick == 3u));
	TEST_ERROR(GetAlarm(Alarm_Other, &Local_u32Tick), E_OS_NOFUNC);

	/*[SWS_Os_00285] only a SOFTWARE counter is incremented by software*/
	TEST_ERROR(IncrementCounter(Counter_Hw), E_OS_ID);
	TEST_ERROR(IncrementCounter(99u), E_OS_ID);

	/*[SWS_Os_00304, OSEK OS 2.2.3 13.6.3.3] increment 1..9, cycle 0 or 2..9 on Counter_Sw*/
	TEST_ERROR(SetRelAlarm(Alarm_Sw, 0u, 0u), E_OS_VALUE);
	TEST_ERROR(SetRelAlarm(Alarm_Sw, 10u, 0u), E_OS_VALUE);
	TEST_ERROR(SetRelAlarm(Alarm_Sw, 2u, 1u), E_OS_VALUE);
	TEST_ERROR(SetRelAlarm(Alarm_Sw, 2u, 10u), E_OS_VALUE);
	TEST_ERROR(SetRelAlarm(99u, 2u, 0u), E_OS_ID);
	TEST_ERROR(GetAlarm(Alarm_Sw, &Local_u32Tick), E_OS_NOFUNC);
	TEST_ERROR(GetAlarm(Alarm_Sw, NULL_PTR), E_OS_PARAM_POINTER);
	TEST_ERROR(CancelAlarm(Alarm_Sw), E_OS_NOFUNC);
	TEST_ERROR(CancelAlarm(99u), E_OS_ID);

	/*a cyclic alarm: at 2, then every 4 ticks: 6, 0 (after 9), 4*/
	TEST_CHECK(SetRelAlarm(Alarm_Sw, 2u, 4u) == E_OK);
	TEST_ERROR(SetRelAlarm(Alarm_Sw, 2u, 4u), E_OS_STATE);
	Local_u32Runs = Test_u32HighRuns;
	Test_vidTicks(1u);
	TEST_CHECK(Test_u32HighRuns == Local_u32Runs);

	/*[SWS_Os_00286, 00529] 2: Task_High runs inside IncrementCounter; 3: Alarm_Auto, a single alarm, is done after it*/
	Test_vidTicks(1u);
	TEST_CHECK(Test_u32HighRuns == (Local_u32Runs + 1u));
	Test_vidTicks(1u);
	TEST_CHECK(Test_u32HighRuns == (Local_u32Runs + 2u));
	TEST_ERROR(GetAlarm(Alarm_Auto, &Local_u32Tick), E_OS_NOFUNC);
	TEST_CHECK((GetAlarm(Alarm_Sw, &Local_u32Tick) == E_OK) && (Local_u32Tick == 3u));

	/*6, then 4 ticks to 0 across the wrap*/
	Test_vidTicks(3u);
	TEST_CHECK(Test_u32HighRuns == (Local_u32Runs + 3u));
	TEST_CHECK((GetAlarm(Alarm_Sw, &Local_u32Tick) == E_OK) && (Local_u32Tick == 4u));
	Test_vidTicks(4u);
	TEST_CHECK(Test_u32HighRuns == (Local_u32Runs + 4u));
	TEST_CHECK((GetCounterValue(Counter_Sw, &Local_u32Tick) == E_OK) && (Local_u32Tick == 0u));

	/*[OSEK OS 2.2.3 13.6.3.5] cancelled, it doesn't come at 4*/
	TEST_CHECK(CancelAlarm(Alarm_Sw) == E_OK);
	Test_vidTicks(4u);
	TEST_CHECK(Test_u32HighRuns == (Local_u32Runs + 4u));

	/*[OSEK OS 2.2.3 13.6.3.4] absolute at 2 with the counter at 4: after the wrap, 8 ticks later*/
	TEST_CHECK(SetAbsAlarm(Alarm_Sw, 2u, 0u) == E_OK);
	TEST_CHECK((GetAlarm(Alarm_Sw, &Local_u32Tick) == E_OK) && (Local_u32Tick == 8u));
	Test_vidTicks(7u);
	TEST_CHECK(Test_u32HighRuns == (Local_u32Runs + 4u));
	Test_vidTicks(1u);
	TEST_CHECK(Test_u32HighRuns == (Local_u32Runs + 5u));
	TEST_ERROR(GetAlarm(Alarm_Sw, &Local_u32Tick), E_OS_NOFUNC);
	TEST_ERROR(SetAbsAlarm(Alarm_Sw, 10u, 0u), E_OS_VALUE);

	/*[OSEK OS 2.2.3 13.6.3.1] the constants of Counter_Sw*/
	TEST_CHECK((GetAlarmBase(Alarm_Sw, &Local_stBase) == E_OK) && (Local_stBase.maxallowedvalue == 9u) && (Local_stBase.ticksperbase == 1u) && (Local_stBase.mincycle == 2u));
	TEST_CHECK((OSMAXALLOWEDVALUE_Counter_Sw == 9u) && (OSMINCYCLE_Counter_Sw == 2u) && (OSTICKSPERBASE_Counter_Sw == 1u));
	TEST_ERROR(GetAlarmBase(Alarm_Sw, NULL_PTR), E_OS_PARAM_POINTER);
	TEST_ERROR(GetAlarmBase(99u, &Local_stBase), E_OS_ID);

	/*[SWS_Os_00321] the alarm's task is still ready: E_OS_LIMIT goes to the ErrorHook, IncrementCounter gives E_OK*/
	TEST_CHECK(SetRelAlarm(Alarm_Sw, 1u, 0u) == E_OK);
	TEST_CHECK(GetResource(RES_SCHEDULER) == E_OK);
	TEST_CHECK(ActivateTask(Task_High) == E_OK);
	Test_vidTicks(1u);
	TEST_CHECK(Test_u8LastError == E_OS_LIMIT);
	Test_u8LastError = E_OK;
	TEST_CHECK(ReleaseResource(RES_SCHEDULER) == E_OK);
	TEST_CHECK(Test_u32HighRuns == (Local_u32Runs + 6u));

	/*the task of the other mode never started*/
	TEST_CHECK((GetTaskState(Task_Other, &Local_u8State) == E_OK) && (Local_u8State == SUSPENDED));

	/*[OSEK OS 2.2.3 4.5] one priority: in the order of activation, once Task_Main is done*/
	TEST_CHECK(ActivateTask(Task_Low2) == E_OK);
	TEST_CHECK(ActivateTask(Task_Low) == E_OK);
	TEST_ERROR(ActivateTask(Task_Low), E_OS_LIMIT);
	TEST_CHECK((GetTaskState(Task_Low, &Local_u8State) == E_OK) && (Local_u8State == READY));

	/*the HARDWARE counter: Task_Hw in 20 ticks of the host's clock*/
	Test_u64HwStart = Os_u64HostMicros();
	TEST_CHECK(SetRelAlarm(Alarm_Hw, 20u, 0u) == E_OK);

	Test_vidLog('m');
	(void)TerminateTask();
}


/*priority 5, FULL*/
TASK(Task_High)
{
	Test_u32HighRuns++;
	Test_vidLog('H');
	(void)TerminateTask();
}


/*priority 2, NON: holds Task_High back*/
TASK(Task_NonPre)
{
	TaskStateType Local_u8State = SUSPENDED;

	Test_vidLog('N');
	TEST_CHECK(ActivateTask(Task_High) == E_OK);
	TEST_CHECK((GetTaskState(Task_High, &Local_u8State) == E_OK) && (Local_u8State == READY));

	/*[OSEK OS 2.2.3 4.5] the task it preempted is ready, not running*/
	TEST_CHECK((GetTaskState(Task_Main, &Local_u8State) == E_OK) && (Local_u8State == READY));
	Test_vidLog('n');

	/*Task_High runs here, then once more after this task ends*/
	TEST_CHECK(Schedule() == E_OK);
	TEST_CHECK(ActivateTask(Task_High) == E_OK);
	(void)TerminateTask();
}


/*priority 6: takes RES_SCHEDULER and returns without TerminateTask*/
TASK(Task_MissingEnd)
{
	Test_vidLog('X');
	(void)GetResource(RES_SCHEDULER);
}


/*priority 0, activated second*/
TASK(Task_Low)
{
	Test_vidLog('L');
	(void)TerminateTask();
}


/*priority 0, activated first*/
TASK(Task_Low2)
{
	Test_vidLog('l');
	(void)TerminateTask();
}


/*priority 3, autostart only in AppMode_Other*/
TASK(Task_Other)
{
	TaskStateType Local_u8State = RUNNING;
	TickType Local_u32Tick = 0u;

	Test_vidLog('O');
	TEST_CHECK(GetActiveApplicationMode() == AppMode_Other);
	TEST_CHECK((GetTaskState(Task_Main, &Local_u8State) == E_OK) && (Local_u8State == SUSPENDED));

	/*Alarm_Other autostarted RELATIVE 1, Alarm_Auto didn't*/
	TEST_CHECK((GetAlarm(Alarm_Other, &Local_u32Tick) == E_OK) && (Local_u32Tick == 1u));
	TEST_ERROR(GetAlarm(Alarm_Auto, &Local_u32Tick), E_OS_NOFUNC);
	Test_vidLogIs("SO");

	ShutdownOS((Test_s32Exit() == 0) ? E_OK : E_OS_STATE);
}


/*priority 4, activated by Alarm_Hw: the last checks, then the end*/
TASK(Task_Hw)
{
	unsigned long long Local_u64Elapsed = Os_u64HostMicros() - Test_u64HwStart;
	TickType Local_u32Tick = 0u;

	Test_vidLog('W');

	/*20 ticks of 1 ms; the tick running when the alarm was set counts in, so at least 19 ms*/
	TEST_CHECK((GetCounterValue(Counter_Hw, &Local_u32Tick) == E_OK) && (Local_u32Tick >= 20u));
	TEST_CHECK(Local_u64Elapsed >= 19000uLL);
	TEST_CHECK(Local_u64Elapsed < 2000000uLL);

	Test_vidLogIs("SMHNnHHrHXHHHHHHmlLW");

	/*[OSEK OS 2.2.3 11.5] the hooks come in pairs, and Task_Hw is still running*/
	TEST_CHECK(Test_u32Pre == (Test_u32Post + 1u));
	TEST_CHECK(Test_u32PreWithoutTask == 0u);

	ShutdownOS((Test_s32Exit() == 0) ? E_OK : E_OS_STATE);
}


/******************* Main *******************/

int main(int Copy_s32Argc, char *Copy_apArgv[])
{
	Test_u8Mode = OSDEFAULTAPPMODE;

	if ((Copy_s32Argc > 1) && (strcmp(Copy_apArgv[1], "other") == 0))
	{
		Test_u8Mode = AppMode_Other;
	}

	else if ((Copy_s32Argc > 1) && (strcmp(Copy_apArgv[1], "bad") == 0))
	{
		Test_u8Mode = TEST_BAD_MODE;
	}

	else
	{
		/*OSDEFAULTAPPMODE*/
	}

	/*[SWS_Os_00424] it doesn't return, ShutdownOS ends the process*/
	StartOS(Test_u8Mode);

	return 1;
}
