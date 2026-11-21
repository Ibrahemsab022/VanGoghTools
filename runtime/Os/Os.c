/***************************************************************************************************
 * @file:           Os.c
 * @brief:          This file contains the implementation of the OS: scheduler, tasks, RES_SCHEDULER, counters and alarms
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     02:51 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * One host thread runs everything. A task body is a C function: when a task preempts another, the OS simply calls
 * the new body from inside the service that caused it (ActivateTask, Schedule, ReleaseResource, IncrementCounter),
 * so the preempted task waits on the C stack and goes on when the call returns, as OSEK wants it, first of its
 * priority [OSEK OS 2.2.3 4.5]. Between tasks StartOS's idle loop ticks the HARDWARE counters from the host's clock.
 */

/******************* Includes *******************/

/*the services, the table types and the config set of Os_Cfg.c*/
#include "Os.h"
#include "Os_Prv.h"

/*the host's clock, sleep and exit*/
#include "Os_Host.h"


/******************* Defines *******************/

/*how long the idle loop lets the host do other things before it looks at the clock again*/
#define OS_IDLE_MICROS                  250u


/******************* Globals *******************/

/*TRUE once StartOS has started the scheduler*/
static boolean Os_bStarted = FALSE;

/*the mode StartOS was given*/
static AppModeType Os_u8AppMode = 0u;

/*the task in the running state, INVALID_TASK in the idle loop and the hooks outside of tasks*/
static TaskType Os_u8Running = INVALID_TASK;

/*counts the activations, so tasks of one priority start in the order they were activated [OSEK OS 2.2.3 4.5]*/
static uint32 Os_u32Activations = 0u;

/*the NON task inside Schedule, which may be preempted for that call [OSEK OS 2.2.3 13.2.3.4]*/
static TaskType Os_u8Yielding = INVALID_TASK;

/*the task holding RES_SCHEDULER, which nothing may preempt*/
static TaskType Os_u8SchedulerOwner = INVALID_TASK;

#if (OsErrorHook == STD_ON)
/*[OSEK OS 2.2.3 13.8.2.1] a service failing inside the ErrorHook doesn't call it again*/
static boolean Os_bInErrorHook = FALSE;
#endif


/******************* Private Functions *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to give a service's status to the ErrorHook when it isn't E_OK
 * 								[OSEK OS 2.2.3 13.8.2.1]
 * 	Parameters:                 - StatusType Copy_u8Status: the status
 * 	Returns:                    - StatusType: the same status
 * 	Preconditions:              - None
 * 	Side effects:               Calls ErrorHook when OsErrorHook = true
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static StatusType Os_u8Report(StatusType Copy_u8Status)
{
#if (OsErrorHook == STD_ON)
	if ((Copy_u8Status != E_OK) && (Os_bInErrorHook == FALSE))
	{
		Os_bInErrorHook = TRUE;
		ErrorHook(Copy_u8Status);
		Os_bInErrorHook = FALSE;
	}
#endif

	return Copy_u8Status;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to add ticks to a counter value, wrapping after OsCounterMaxAllowedValue
 * 	Parameters:                 - CounterType Copy_u32Counter: the counter
 * 								- TickType Copy_u32Value: a value of it
 * 								- TickType Copy_u32Ticks: 0 to its maximum
 * 	Returns:                    - TickType: the value that many ticks later
 * 	Preconditions:              - Both arguments within the counter's range
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static TickType Os_u32Add(CounterType Copy_u32Counter, TickType Copy_u32Value, TickType Copy_u32Ticks)
{
	TickType Local_u32Max = Os_Config.pCounters[Copy_u32Counter].u32MaxAllowedValue;
	TickType Local_u32Result;

	/*written so it never overflows, even when the maximum is 0xFFFFFFFF*/
	if (Copy_u32Ticks > (Local_u32Max - Copy_u32Value))
	{
		Local_u32Result = Copy_u32Ticks - (Local_u32Max - Copy_u32Value) - 1u;
	}

	else
	{
		Local_u32Result = Copy_u32Value + Copy_u32Ticks;
	}

	return Local_u32Result;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to move a task from suspended to ready, without rescheduling
 * 	Parameters:                 - TaskType Copy_u8Task: the task
 * 	Returns:                    - StatusType: E_OK, E_OS_LIMIT, E_OS_ID [OSEK OS 2.2.3 13.2.3.1]
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            The task is ready
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static StatusType Os_u8Activate(TaskType Copy_u8Task)
{
	StatusType Local_u8ErrorState = E_OK;

	if (Copy_u8Task >= Os_Config.u8TaskCount)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	/*BCC1: one activation at a time, another one is ignored*/
	else if (Os_Config.pTaskStates[Copy_u8Task].u8State != SUSPENDED)
	{
		Local_u8ErrorState = E_OS_LIMIT;
	}

	else
	{
		/*uint32 wraps after 4 billion activations; the order is only wrong across that one wrap*/
		Os_u32Activations++;
		Os_Config.pTaskStates[Copy_u8Task].u8State = READY;
		Os_Config.pTaskStates[Copy_u8Task].u32Activation = Os_u32Activations;
	}

	return Local_u8ErrorState;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to find the task that may run now [OSEK OS 2.2.3 4.5, 4.6]: the
 * 								ready one with the highest priority, the oldest activation first; it preempts the running
 * 								task only if that one is FULL (or inside Schedule), doesn't hold RES_SCHEDULER, and has
 * 								a lower priority
 * 	Parameters:                 - void
 * 	Returns:                    - TaskType: the task, INVALID_TASK when the running task goes on (or nothing is ready)
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static TaskType Os_u8NextTask(void)
{
	TaskType Local_u8Next = INVALID_TASK;
	TaskType Local_u8Task;

	for (Local_u8Task = 0u; Local_u8Task < Os_Config.u8TaskCount; Local_u8Task++)
	{
		const Os_TaskState_t *Local_pState = &Os_Config.pTaskStates[Local_u8Task];

		if (Local_pState->u8State == READY)
		{
			if ((Local_u8Next == INVALID_TASK)
				|| (Os_Config.pTasks[Local_u8Task].u32Priority > Os_Config.pTasks[Local_u8Next].u32Priority)
				|| ((Os_Config.pTasks[Local_u8Task].u32Priority == Os_Config.pTasks[Local_u8Next].u32Priority) && (Local_pState->u32Activation < Os_Config.pTaskStates[Local_u8Next].u32Activation)))
			{
				Local_u8Next = Local_u8Task;
			}
		}
	}

	/*the running task keeps the CPU unless it can be preempted, and only by a higher priority [OSEK OS 2.2.3 4.6.1, 4.6.2]*/
	if ((Local_u8Next != INVALID_TASK) && (Os_u8Running != INVALID_TASK))
	{
		if ((Os_u8SchedulerOwner != INVALID_TASK)
			|| ((Os_Config.pTasks[Os_u8Running].u8Schedule == OS_SCHEDULE_NON) && (Os_u8Yielding != Os_u8Running))
			|| (Os_Config.pTasks[Local_u8Next].u32Priority <= Os_Config.pTasks[Os_u8Running].u32Priority))
		{
			Local_u8Next = INVALID_TASK;
		}
	}

	return Local_u8Next;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to run one task from start to end, on top of the task it preempts
 * 	Parameters:                 - TaskType Copy_u8Task: a ready task
 * 	Returns:                    - void
 * 	Preconditions:              - Os_u8NextTask chose it
 * 	Side effects:               Runs the body and the Pre/PostTaskHooks
 * 	Post Conditions:            The task is suspended, the preempted task (if any) runs again
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static void Os_vidRun(TaskType Copy_u8Task)
{
	TaskType Local_u8Preempted = Os_u8Running;
	Os_TaskState_t *Local_pState = &Os_Config.pTaskStates[Copy_u8Task];

	/*[OSEK OS 2.2.3 4.5, 11.5] the preempted task leaves the running state, it's ready again*/
	if (Local_u8Preempted != INVALID_TASK)
	{
#if (OsPostTaskHook == STD_ON)
		PostTaskHook();
#endif
		Os_Config.pTaskStates[Local_u8Preempted].u8State = READY;
	}

	Os_u8Running = Copy_u8Task;
	Local_pState->u8State = RUNNING;
	Local_pState->bTerminated = FALSE;

	/*[OSEK OS 2.2.3 13.8.2.2] after the task is running, so GetTaskID gives it*/
#if (OsPreTaskHook == STD_ON)
	PreTaskHook();
#endif

	Os_Config.pTasks[Copy_u8Task].pfBody();

	/*[SWS_Os_00052, 00069, 00070] the body ended without TerminateTask: the OS ends the task and frees RES_SCHEDULER*/
	if (Local_pState->bTerminated == FALSE)
	{
		(void)Os_u8Report(E_OS_MISSINGEND);

		if (Os_u8SchedulerOwner == Copy_u8Task)
		{
			Os_u8SchedulerOwner = INVALID_TASK;
		}
	}

	/*[OSEK OS 2.2.3 13.8.2.3] before the task leaves the running state*/
#if (OsPostTaskHook == STD_ON)
	PostTaskHook();
#endif

	Local_pState->u8State = SUSPENDED;
	Os_u8Running = Local_u8Preempted;

	/*the preempted task goes on where it was*/
	if (Local_u8Preempted != INVALID_TASK)
	{
		Os_Config.pTaskStates[Local_u8Preempted].u8State = RUNNING;
#if (OsPreTaskHook == STD_ON)
		PreTaskHook();
#endif
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to reschedule: run every task that may run now, one after the other
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None; before StartOS has started the scheduler it does nothing
 * 	Side effects:               Runs tasks
 * 	Post Conditions:            No ready task may preempt the running one
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static void Os_vidDispatch(void)
{
	TaskType Local_u8Next = INVALID_TASK;

	if (Os_bStarted == TRUE)
	{
		Local_u8Next = Os_u8NextTask();
	}

	while (Local_u8Next != INVALID_TASK)
	{
		Os_vidRun(Local_u8Next);
		Local_u8Next = Os_u8NextTask();
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to advance a counter by one tick and activate the tasks of the
 * 								alarms that expire on it; a cyclic alarm is set again right away [OSEK OS 2.2.3 13.6.3.3]
 * 	Parameters:                 - CounterType Copy_u32Counter: the counter
 * 	Returns:                    - void
 * 	Preconditions:              - A valid counter
 * 	Side effects:               Activates tasks without rescheduling; a failed activation goes to the ErrorHook
 * 								[OSEK OS 2.2.3 13.8.2.1, SWS_Os_00321]
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static void Os_vidTick(CounterType Copy_u32Counter)
{
	Os_CounterState_t *Local_pCounter = &Os_Config.pCounterStates[Copy_u32Counter];
	AlarmType Local_u8Alarm;

	/*0 follows OsCounterMaxAllowedValue*/
	Local_pCounter->u32Value = (Local_pCounter->u32Value >= Os_Config.pCounters[Copy_u32Counter].u32MaxAllowedValue) ? 0u : (Local_pCounter->u32Value + 1u);

	for (Local_u8Alarm = 0u; Local_u8Alarm < Os_Config.u8AlarmCount; Local_u8Alarm++)
	{
		Os_AlarmState_t *Local_pAlarm = &Os_Config.pAlarmStates[Local_u8Alarm];

		if ((Os_Config.pAlarms[Local_u8Alarm].u32Counter == Copy_u32Counter) && (Local_pAlarm->bActive == TRUE) && (Local_pAlarm->u32Expiry == Local_pCounter->u32Value))
		{
			if (Local_pAlarm->u32Cycle != 0u)
			{
				Local_pAlarm->u32Expiry = Os_u32Add(Copy_u32Counter, Local_pCounter->u32Value, Local_pAlarm->u32Cycle);
			}

			else
			{
				Local_pAlarm->bActive = FALSE;
			}

			(void)Os_u8Report(Os_u8Activate(Os_Config.pAlarms[Local_u8Alarm].u8Task));
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to tick the HARDWARE counters for the host time that passed: one
 * 								tick per OsSecondsPerTick, catching up when the host was busy
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               Activates tasks without rescheduling
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
static void Os_vidHostTicks(void)
{
	uint64 Local_u64Now = (uint64)Os_u64HostMicros();
	CounterType Local_u32Counter;

	for (Local_u32Counter = 0u; Local_u32Counter < Os_Config.u8CounterCount; Local_u32Counter++)
	{
		const Os_Counter_t *Local_pCounter = &Os_Config.pCounters[Local_u32Counter];
		Os_CounterState_t *Local_pState = &Os_Config.pCounterStates[Local_u32Counter];

		if (Local_pCounter->u8Type == OS_COUNTER_HARDWARE)
		{
			while ((Local_u64Now - Local_pState->u64LastMicros) >= (uint64)Local_pCounter->u32MicrosPerTick)
			{
				Local_pState->u64LastMicros += (uint64)Local_pCounter->u32MicrosPerTick;
				Os_vidTick(Local_u32Counter);
			}
		}
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to check the arguments SetRelAlarm and SetAbsAlarm share
 * 								[OSEK OS 2.2.3 13.6.3.3, 13.6.3.4]
 * 	Parameters:                 - AlarmType Copy_u8Alarm: the alarm
 * 								- TickType Copy_u32Ticks: the increment or start, Copy_u32Lowest: its smallest valid value
 * 								- TickType Copy_u32Cycle: 0 or the cycle
 * 	Returns:                    - StatusType: E_OK, E_OS_ID, E_OS_VALUE, E_OS_STATE (already set)
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
static StatusType Os_u8CheckAlarm(AlarmType Copy_u8Alarm, TickType Copy_u32Ticks, TickType Copy_u32Lowest, TickType Copy_u32Cycle)
{
	StatusType Local_u8ErrorState = E_OK;

	if (Copy_u8Alarm >= Os_Config.u8AlarmCount)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else
	{
		const Os_Counter_t *Local_pCounter = &Os_Config.pCounters[Os_Config.pAlarms[Copy_u8Alarm].u32Counter];

		/*the ticks within the counter's range; a cycle 0 (single alarm) or from mincycle to the maximum*/
		if ((Copy_u32Ticks < Copy_u32Lowest) || (Copy_u32Ticks > Local_pCounter->u32MaxAllowedValue)
			|| ((Copy_u32Cycle != 0u) && ((Copy_u32Cycle < Local_pCounter->u32MinCycle) || (Copy_u32Cycle > Local_pCounter->u32MaxAllowedValue))))
		{
			Local_u8ErrorState = E_OS_VALUE;
		}

		/*an alarm in use has to be cancelled first*/
		else if (Os_Config.pAlarmStates[Copy_u8Alarm].bActive == TRUE)
		{
			Local_u8ErrorState = E_OS_STATE;
		}

		else
		{
			/*E_OK*/
		}
	}

	return Local_u8ErrorState;
}


/******************* Task services *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to move a task from suspended to ready [OSEK OS 2.2.3 13.2.3.1];
 * 								a higher priority task preempts a FULL task right away
 * 	Parameters:                 - TaskType TaskID: the task, by its name in Os_Cfg.h
 * 	Returns:                    - StatusType: E_OK, E_OS_LIMIT (already activated, the activation is ignored), E_OS_ID
 * 	Preconditions:              - None
 * 	Side effects:               May run the task before it returns
 * 	Post Conditions:            The task is ready, or has already run
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType ActivateTask(TaskType TaskID)
{
	StatusType Local_u8ErrorState = Os_u8Activate(TaskID);

	if (Local_u8ErrorState == E_OK)
	{
		Os_vidDispatch();
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to end the calling task [OSEK OS 2.2.3 13.2.3.2]. Host deviation:
 * 								it returns E_OK and the body has to end right after it
 * 	Parameters:                 - void
 * 	Returns:                    - StatusType: E_OK, E_OS_RESOURCE (RES_SCHEDULER still taken), E_OS_CALLEVEL (no task runs)
 * 	Preconditions:              - Called by a task
 * 	Side effects:               No side effects until the body returns
 * 	Post Conditions:            When the body returns, the task is suspended and the OS reschedules
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType TerminateTask(void)
{
	StatusType Local_u8ErrorState = E_OK;

	if (Os_u8Running == INVALID_TASK)
	{
		Local_u8ErrorState = E_OS_CALLEVEL;
	}

	else if (Os_u8SchedulerOwner == Os_u8Running)
	{
		Local_u8ErrorState = E_OS_RESOURCE;
	}

	else
	{
		/*Os_vidRun suspends it when the body returns, and the dispatcher reschedules*/
		Os_Config.pTaskStates[Os_u8Running].bTerminated = TRUE;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to let a NON task give the CPU to a higher priority ready task
 * 								[OSEK OS 2.2.3 13.2.3.4]; a FULL task is never held up, so for it nothing happens
 * 	Parameters:                 - void
 * 	Returns:                    - StatusType: E_OK, E_OS_RESOURCE (RES_SCHEDULER taken), E_OS_CALLEVEL (no task runs)
 * 	Preconditions:              - Called by a task
 * 	Side effects:               May run higher priority tasks before it returns
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType Schedule(void)
{
	StatusType Local_u8ErrorState = E_OK;

	if (Os_u8Running == INVALID_TASK)
	{
		Local_u8ErrorState = E_OS_CALLEVEL;
	}

	else if (Os_u8SchedulerOwner == Os_u8Running)
	{
		Local_u8ErrorState = E_OS_RESOURCE;
	}

	else
	{
		/*for this call the running task may be preempted; a task Schedule runs can itself be inside Schedule*/
		TaskType Local_u8Outer = Os_u8Yielding;

		Os_u8Yielding = Os_u8Running;
		Os_vidDispatch();
		Os_u8Yielding = Local_u8Outer;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read which task is running [OSEK OS 2.2.3 13.2.3.5]
 * 	Parameters:                 - TaskRefType TaskID: where the task goes, INVALID_TASK when none runs
 * 	Returns:                    - StatusType: E_OK, E_OS_PARAM_POINTER [SWS_Os_00566]
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType GetTaskID(TaskRefType TaskID)
{
	StatusType Local_u8ErrorState = E_OK;

	if (TaskID == NULL_PTR)
	{
		Local_u8ErrorState = E_OS_PARAM_POINTER;
	}

	else
	{
		*TaskID = Os_u8Running;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read the state of a task [OSEK OS 2.2.3 13.2.3.6]
 * 	Parameters:                 - TaskType TaskID: the task
 * 								- TaskStateRefType State: where SUSPENDED, READY or RUNNING goes
 * 	Returns:                    - StatusType: E_OK, E_OS_ID, E_OS_PARAM_POINTER [SWS_Os_00566]
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType GetTaskState(TaskType TaskID, TaskStateRefType State)
{
	StatusType Local_u8ErrorState = E_OK;

	if (TaskID >= Os_Config.u8TaskCount)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else if (State == NULL_PTR)
	{
		Local_u8ErrorState = E_OS_PARAM_POINTER;
	}

	else
	{
		*State = Os_Config.pTaskStates[TaskID].u8State;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/******************* Resource services *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to take RES_SCHEDULER: no other task runs until it's released
 * 								[OSEK OS 2.2.3 13.4.3.1, ECUC_Os_00049]
 * 	Parameters:                 - ResourceType ResID: RES_SCHEDULER
 * 	Returns:                    - StatusType: E_OK, E_OS_ID (not RES_SCHEDULER, or it isn't configured), E_OS_ACCESS
 * 								(already taken), E_OS_CALLEVEL (no task runs)
 * 	Preconditions:              - Called by a task
 * 	Side effects:               No side effects
 * 	Post Conditions:            The calling task can't be preempted
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType GetResource(ResourceType ResID)
{
	StatusType Local_u8ErrorState = E_OK;

#if defined(RES_SCHEDULER)
	if (ResID != RES_SCHEDULER)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else if (Os_u8Running == INVALID_TASK)
	{
		Local_u8ErrorState = E_OS_CALLEVEL;
	}

	/*no nesting of one resource [OSEK OS 2.2.3 13.4.3.1]*/
	else if (Os_u8SchedulerOwner != INVALID_TASK)
	{
		Local_u8ErrorState = E_OS_ACCESS;
	}

	else
	{
		Os_u8SchedulerOwner = Os_u8Running;
	}

#else
	/*SWS_OS 7.1.2.1: RES_SCHEDULER only exists when it's configured (OsUseResScheduler = true)*/
	(void)ResID;
	Local_u8ErrorState = E_OS_ID;
#endif

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to release RES_SCHEDULER [OSEK OS 2.2.3 13.4.3.2]
 * 	Parameters:                 - ResourceType ResID: RES_SCHEDULER
 * 	Returns:                    - StatusType: E_OK, E_OS_ID, E_OS_NOFUNC (the caller doesn't hold it), E_OS_CALLEVEL
 * 	Preconditions:              - GetResource(RES_SCHEDULER) by the calling task
 * 	Side effects:               May run higher priority tasks before it returns
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType ReleaseResource(ResourceType ResID)
{
	StatusType Local_u8ErrorState = E_OK;

#if defined(RES_SCHEDULER)
	if (ResID != RES_SCHEDULER)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else if (Os_u8Running == INVALID_TASK)
	{
		Local_u8ErrorState = E_OS_CALLEVEL;
	}

	else if (Os_u8SchedulerOwner != Os_u8Running)
	{
		Local_u8ErrorState = E_OS_NOFUNC;
	}

	else
	{
		/*the tasks held back may run now*/
		Os_u8SchedulerOwner = INVALID_TASK;
		Os_vidDispatch();
	}

#else
	(void)ResID;
	Local_u8ErrorState = E_OS_ID;
#endif

	return Os_u8Report(Local_u8ErrorState);
}


/******************* Alarm services *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to read the constants of an alarm's counter [OSEK OS 2.2.3 13.6.3.1]
 * 	Parameters:                 - AlarmType AlarmID: the alarm
 * 								- AlarmBaseRefType Info: where the counter's constants go
 * 	Returns:                    - StatusType: E_OK, E_OS_ID, E_OS_PARAM_POINTER [SWS_Os_00566]
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType GetAlarmBase(AlarmType AlarmID, AlarmBaseRefType Info)
{
	StatusType Local_u8ErrorState = E_OK;

	if (AlarmID >= Os_Config.u8AlarmCount)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else if (Info == NULL_PTR)
	{
		Local_u8ErrorState = E_OS_PARAM_POINTER;
	}

	else
	{
		const Os_Counter_t *Local_pCounter = &Os_Config.pCounters[Os_Config.pAlarms[AlarmID].u32Counter];

		Info->maxallowedvalue = Local_pCounter->u32MaxAllowedValue;
		Info->ticksperbase = Local_pCounter->u32TicksPerBase;
		Info->mincycle = Local_pCounter->u32MinCycle;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read how many ticks are left until an alarm expires [OSEK OS 2.2.3 13.6.3.2]
 * 	Parameters:                 - AlarmType AlarmID: the alarm
 * 								- TickRefType Tick: where the ticks go
 * 	Returns:                    - StatusType: E_OK, E_OS_NOFUNC (the alarm isn't set), E_OS_ID, E_OS_PARAM_POINTER
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType GetAlarm(AlarmType AlarmID, TickRefType Tick)
{
	StatusType Local_u8ErrorState = E_OK;

	if (AlarmID >= Os_Config.u8AlarmCount)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else if (Tick == NULL_PTR)
	{
		Local_u8ErrorState = E_OS_PARAM_POINTER;
	}

	else if (Os_Config.pAlarmStates[AlarmID].bActive == FALSE)
	{
		Local_u8ErrorState = E_OS_NOFUNC;
	}

	else
	{
		CounterType Local_u32Counter = Os_Config.pAlarms[AlarmID].u32Counter;
		TickType Local_u32Now = Os_Config.pCounterStates[Local_u32Counter].u32Value;
		TickType Local_u32Expiry = Os_Config.pAlarmStates[AlarmID].u32Expiry;

		/*an expiry at or before the counter's value comes after the wrap*/
		*Tick = (Local_u32Expiry > Local_u32Now) ? (Local_u32Expiry - Local_u32Now) : ((Os_Config.pCounters[Local_u32Counter].u32MaxAllowedValue - Local_u32Now) + Local_u32Expiry + 1u);
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to set an alarm <increment> ticks from now [OSEK OS 2.2.3 13.6.3.3]
 * 	Parameters:                 - AlarmType AlarmID: the alarm
 * 								- TickType increment: 1 to the counter's maximum [SWS_Os_00304]
 * 								- TickType cycle: 0 for a single alarm, else the counter's min cycle to its maximum
 * 	Returns:                    - StatusType: E_OK, E_OS_STATE (already set), E_OS_ID, E_OS_VALUE
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            The alarm is set
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType SetRelAlarm(AlarmType AlarmID, TickType increment, TickType cycle)
{
	/*[SWS_Os_00304] an increment of 0 is E_OS_VALUE*/
	StatusType Local_u8ErrorState = Os_u8CheckAlarm(AlarmID, increment, 1u, cycle);

	if (Local_u8ErrorState == E_OK)
	{
		CounterType Local_u32Counter = Os_Config.pAlarms[AlarmID].u32Counter;
		Os_AlarmState_t *Local_pAlarm = &Os_Config.pAlarmStates[AlarmID];

		Local_pAlarm->u32Expiry = Os_u32Add(Local_u32Counter, Os_Config.pCounterStates[Local_u32Counter].u32Value, increment);
		Local_pAlarm->u32Cycle = cycle;
		Local_pAlarm->bActive = TRUE;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to set an alarm to expire when its counter reaches <start>
 * 								[OSEK OS 2.2.3 13.6.3.4]; a value already passed comes again after the counter wraps
 * 	Parameters:                 - AlarmType AlarmID: the alarm
 * 								- TickType start: 0 to the counter's maximum
 * 								- TickType cycle: 0 for a single alarm, else the counter's min cycle to its maximum
 * 	Returns:                    - StatusType: E_OK, E_OS_STATE (already set), E_OS_ID, E_OS_VALUE
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            The alarm is set
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType SetAbsAlarm(AlarmType AlarmID, TickType start, TickType cycle)
{
	StatusType Local_u8ErrorState = Os_u8CheckAlarm(AlarmID, start, 0u, cycle);

	if (Local_u8ErrorState == E_OK)
	{
		Os_AlarmState_t *Local_pAlarm = &Os_Config.pAlarmStates[AlarmID];

		Local_pAlarm->u32Expiry = start;
		Local_pAlarm->u32Cycle = cycle;
		Local_pAlarm->bActive = TRUE;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to cancel an alarm [OSEK OS 2.2.3 13.6.3.5]
 * 	Parameters:                 - AlarmType AlarmID: the alarm
 * 	Returns:                    - StatusType: E_OK, E_OS_NOFUNC (the alarm isn't set), E_OS_ID
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            The alarm isn't set
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType CancelAlarm(AlarmType AlarmID)
{
	StatusType Local_u8ErrorState = E_OK;

	if (AlarmID >= Os_Config.u8AlarmCount)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else if (Os_Config.pAlarmStates[AlarmID].bActive == FALSE)
	{
		Local_u8ErrorState = E_OS_NOFUNC;
	}

	else
	{
		Os_Config.pAlarmStates[AlarmID].bActive = FALSE;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/******************* Counter services *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to advance a SOFTWARE counter by one tick and run the alarms
 * 								that expire on it [SWS_Os_00399, 00286]
 * 	Parameters:                 - CounterType CounterID: the counter
 * 	Returns:                    - StatusType: E_OK, also when an alarm's activation failed (that goes to the ErrorHook
 * 								[SWS_Os_00321]), E_OS_ID (invalid or HARDWARE [SWS_Os_00285])
 * 	Preconditions:              - None
 * 	Side effects:               Activates tasks; called by a task, it may run them before it returns [SWS_Os_00529]
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType IncrementCounter(CounterType CounterID)
{
	StatusType Local_u8ErrorState = E_OK;

	if ((CounterID >= Os_Config.u8CounterCount) || (Os_Config.pCounters[CounterID].u8Type != OS_COUNTER_SOFTWARE))
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else
	{
		Os_vidTick(CounterID);
		Os_vidDispatch();
	}

	return Os_u8Report(Local_u8ErrorState);
}


/**************************************************************************************************************
 * 	Description:                This Function is used to read the tick value of a counter [SWS_Os_00383, 00377]
 * 	Parameters:                 - CounterType CounterID: the counter
 * 								- TickRefType Value: where the ticks go
 * 	Returns:                    - StatusType: E_OK, E_OS_ID [SWS_Os_00376], E_OS_PARAM_POINTER [SWS_Os_00566]
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
StatusType GetCounterValue(CounterType CounterID, TickRefType Value)
{
	StatusType Local_u8ErrorState = E_OK;

	if (CounterID >= Os_Config.u8CounterCount)
	{
		Local_u8ErrorState = E_OS_ID;
	}

	else if (Value == NULL_PTR)
	{
		Local_u8ErrorState = E_OS_PARAM_POINTER;
	}

	else
	{
		/*[SWS_Os_00531] HARDWARE or SOFTWARE, the OS's own tick value*/
		*Value = Os_Config.pCounterStates[CounterID].u32Value;
	}

	return Os_u8Report(Local_u8ErrorState);
}


/******************* Execution control *******************/

/**************************************************************************************************************
 * 	Description:                This Function is used to read the application mode StartOS was given [OSEK OS 2.2.3 13.7.2.1]
 * 	Parameters:                 - void
 * 	Returns:                    - AppModeType: the mode
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Reentrant
 *************************************************************************************************************/
AppModeType GetActiveApplicationMode(void)
{
	return Os_u8AppMode;
}


/**************************************************************************************************************
 * 	Description:                This Function is used to start the OS [OSEK OS 2.2.3 13.7.2.2, 11.3]: counters at 0,
 * 								StartupHook, autostart tasks, then autostart alarms, then the scheduler; it doesn't
 * 								return [SWS_Os_00424]
 * 	Parameters:                 - AppModeType Mode: the application mode, e.g. OSDEFAULTAPPMODE
 * 	Returns:                    - void
 * 	Preconditions:              - Called once, outside of the OS; an invalid mode shuts down with E_OS_VALUE
 * 	Side effects:               Runs the tasks forever, ShutdownOS ends the process
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void StartOS(AppModeType Mode)
{
	uint64 Local_u64Now = (uint64)Os_u64HostMicros();
	uint32 Local_u32Mode;
	uint8 Local_u8Index;

	/*the OS never knew this mode, nothing sensible can run*/
	if (Mode >= Os_Config.u8AppModeCount)
	{
		ShutdownOS(E_OS_VALUE);
	}

	Os_u8AppMode = Mode;
	Local_u32Mode = (uint32)1u << Mode;

	/*[OSEK OS 2.2.3 11.3] counters start at 0, the HARDWARE ones count host time from now*/
	for (Local_u8Index = 0u; Local_u8Index < Os_Config.u8CounterCount; Local_u8Index++)
	{
		Os_Config.pCounterStates[Local_u8Index].u32Value = 0u;
		Os_Config.pCounterStates[Local_u8Index].u64LastMicros = Local_u64Now;
	}

	for (Local_u8Index = 0u; Local_u8Index < Os_Config.u8TaskCount; Local_u8Index++)
	{
		Os_Config.pTaskStates[Local_u8Index].u8State = SUSPENDED;
		Os_Config.pTaskStates[Local_u8Index].bTerminated = FALSE;
	}

	for (Local_u8Index = 0u; Local_u8Index < Os_Config.u8AlarmCount; Local_u8Index++)
	{
		Os_Config.pAlarmStates[Local_u8Index].bActive = FALSE;
	}

	/*[OSEK OS 2.2.3 13.8.2.4] after the OS is initialized, before the scheduler runs*/
#if (OsStartupHook == STD_ON)
	StartupHook();
#endif

	/*[OSEK OS 2.2.3 11.3] the autostart tasks of this mode first [ECUC_Os_00080]*/
	for (Local_u8Index = 0u; Local_u8Index < Os_Config.u8TaskCount; Local_u8Index++)
	{
		if ((Os_Config.pTasks[Local_u8Index].u32AutostartModes & Local_u32Mode) != 0u)
		{
			(void)Os_u8Report(Os_u8Activate(Local_u8Index));
		}
	}

	/*then the alarms [ECUC_Os_00009]: relative from 0, or absolute [SWS_Os_00476]*/
	for (Local_u8Index = 0u; Local_u8Index < Os_Config.u8AlarmCount; Local_u8Index++)
	{
		const Os_Alarm_t *Local_pAlarm = &Os_Config.pAlarms[Local_u8Index];

		if ((Local_pAlarm->u8AutostartType != OS_AUTOSTART_NONE) && ((Local_pAlarm->u32AutostartModes & Local_u32Mode) != 0u))
		{
			Os_Config.pAlarmStates[Local_u8Index].u32Expiry = (Local_pAlarm->u8AutostartType == OS_AUTOSTART_RELATIVE) ? Os_u32Add(Local_pAlarm->u32Counter, 0u, Local_pAlarm->u32AlarmTime) : Local_pAlarm->u32AlarmTime;
			Os_Config.pAlarmStates[Local_u8Index].u32Cycle = Local_pAlarm->u32CycleTime;
			Os_Config.pAlarmStates[Local_u8Index].bActive = TRUE;
		}
	}

	/*the scheduler runs: ready tasks first, the HARDWARE counters tick in between*/
	Os_bStarted = TRUE;

	for (;;)
	{
		Os_vidDispatch();
		Os_vidHostTicks();
		Os_vidDispatch();
		Os_vidHostSleep(OS_IDLE_MICROS);
	}
}


/**************************************************************************************************************
 * 	Description:                This Function is used to shut down the OS [OSEK OS 2.2.3 13.7.2.3]: ShutdownHook, then
 * 								(host deviation from SWS_Os_00425) the process ends with <Error> as its exit code
 * 	Parameters:                 - StatusType Error: why, E_OK for a normal end
 * 	Returns:                    - void, it doesn't return
 * 	Preconditions:              - None
 * 	Side effects:               Ends the process
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void ShutdownOS(StatusType Error)
{
#if (OsShutdownHook == STD_ON)
	ShutdownHook(Error);
#endif

	Os_vidHostExit((int)Error);
}
