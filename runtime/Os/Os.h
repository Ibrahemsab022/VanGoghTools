/***************************************************************************************************
 * @file:           Os.h
 * @brief:          This file contains the interface of the OS: the OSEK services for tasks, alarms, counters and start-up
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     02:51 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Scope (SWS_OS R22-11 on top of OSEK OS 2.2.3, the free text of ISO 17356-3 [SWS_Os_00001]): basic tasks with one
 * activation each, any priority, FULL and NON scheduling, RES_SCHEDULER, HARDWARE counters driven by the host's clock
 * and SOFTWARE counters driven by IncrementCounter, alarms that activate a task, autostart of tasks and alarms per
 * application mode, all five hooks. Every service checks its arguments, as in EXTENDED status.
 * Not here: extended tasks and events, ChainTask, other resources, ISRs and the interrupt services, schedule tables,
 * OS-Applications, protection, multicore. "vgt generate config" refuses configurations that need any of these.
 *
 * The virtual ECU is one host thread, so tasks only switch at the points of rescheduling (ActivateTask,
 * TerminateTask, Schedule, ReleaseResource, IncrementCounter) and in the idle loop, where the HARDWARE counters
 * tick. Two host deviations, both because a task body is a plain C function on the host:
 * - TerminateTask returns E_OK to the body, which has to end right after it (the RTE's task bodies do);
 * - ShutdownOS ends the process with <Error> as its exit code instead of an endless loop [SWS_Os_00425].
 */

/*protected against multiple inclusion [SWS_BSW_00249]*/
#ifndef OS_H
#define OS_H


/******************* Includes *******************/

/*StatusType, E_OK [SWS_Std_00005, SWS_Std_00006], boolean and the uint types*/
#include "Std_Types.h"


/******************* Published information *******************/

/*[SWS_BSW_00059, SWS_BSW_00161] VanGoghTools isn't on the AUTOSAR vendor list, so the vendor id is 0 for now*/
#define OS_VENDOR_ID 0u
#define OS_MODULE_ID 1u /* Os in the AUTOSAR BSW module list */

/*based on AUTOSAR Classic R22-11, release 4.8.0*/
#define OS_AR_RELEASE_MAJOR_VERSION 4u
#define OS_AR_RELEASE_MINOR_VERSION 8u
#define OS_AR_RELEASE_REVISION_VERSION 0u

/*this implementation*/
#define OS_SW_MAJOR_VERSION 1u
#define OS_SW_MINOR_VERSION 0u
#define OS_SW_PATCH_VERSION 0u


/******************* Status codes *******************/

/*[OSEK OS 2.2.3 13.1] the errors of the OSEK services, E_OK is 0 and comes from Std_Types.h*/
#define E_OS_ACCESS ((StatusType)1u)
#define E_OS_CALLEVEL ((StatusType)2u)
#define E_OS_ID ((StatusType)3u)
#define E_OS_LIMIT ((StatusType)4u)
#define E_OS_NOFUNC ((StatusType)5u)
#define E_OS_RESOURCE ((StatusType)6u)
#define E_OS_STATE ((StatusType)7u)
#define E_OS_VALUE ((StatusType)8u)

/*[SWS_Os_91025] the AUTOSAR errors this OS reports, values "assigned by implementation", after OSEK's*/
#define E_OS_PARAM_POINTER ((StatusType)9u)
#define E_OS_MISSINGEND ((StatusType)10u)


/******************* Types *******************/

/*[OSEK OS 2.2.3 13.2.1] a task, and where GetTaskID writes one*/
typedef uint8 TaskType;
typedef TaskType *TaskRefType;

/*[OSEK OS 2.2.3 13.2.1] the state of a task, and where GetTaskState writes it*/
typedef uint8 TaskStateType;
typedef TaskStateType *TaskStateRefType;

/*[OSEK OS 2.2.3 13.4.1] a resource; only RES_SCHEDULER here*/
typedef uint8 ResourceType;

/*[OSEK OS 2.2.3 13.6.1] count values in ticks, and where a service writes one*/
typedef uint32 TickType;
typedef TickType *TickRefType;

/*[OSEK OS 2.2.3 13.6.1] the constants of an alarm's counter, what GetAlarmBase gives*/
typedef struct
{
	TickType maxallowedvalue;
	TickType ticksperbase;
	TickType mincycle;
} AlarmBaseType;
typedef AlarmBaseType *AlarmBaseRefType;

/*[OSEK OS 2.2.3 13.6.1] an alarm*/
typedef uint8 AlarmType;

/*[SWS_Os_00786] a counter*/
typedef uint32 CounterType;

/*[OSEK OS 2.2.3 13.7.1] an application mode*/
typedef uint8 AppModeType;


/******************* Constants *******************/

/*[OSEK OS 2.2.3 13.2.4] the task states (no WAITING here, basic tasks never wait) and "no task"*/
#define SUSPENDED ((TaskStateType)0u)
#define READY ((TaskStateType)1u)
#define RUNNING ((TaskStateType)2u)
#define WAITING ((TaskStateType)3u)
#define INVALID_TASK ((TaskType)0xFFu)


/******************* Configuration *******************/

/*the OS object names (Task_10ms, OSDEFAULTAPPMODE, RES_SCHEDULER...) and the hook switches of this ECU*/
#include "Os_Cfg.h"


/******************* Macros *******************/

/*
 * SWS_OS 7.1.2.1: the OS doesn't depend on the OSEK declarations and supplies them "without functionality".
 * Each one declares one unused function, so the ";" after it is a legal declaration in C99.
 */
#define DeclareTask(TaskIdentifier) extern void Os_vidDeclared(void)
#define DeclareAlarm(AlarmIdentifier) extern void Os_vidDeclared(void)
#define DeclareResource(ResourceIdentifier) extern void Os_vidDeclared(void)

/*[OSEK OS 2.2.3 13.2.5] the body of a task, Os_Cfg.c points the task's row at it (## is how OSEK names it, MISRA 20.10 deviation)*/
#define TASK(TaskName) void Os_Task_##TaskName(void)


/******************* Function Prototypes *******************/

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
StatusType ActivateTask(TaskType TaskID);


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
StatusType TerminateTask(void);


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
StatusType Schedule(void);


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
StatusType GetTaskID(TaskRefType TaskID);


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
StatusType GetTaskState(TaskType TaskID, TaskStateRefType State);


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
StatusType GetResource(ResourceType ResID);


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
StatusType ReleaseResource(ResourceType ResID);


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
StatusType GetAlarmBase(AlarmType AlarmID, AlarmBaseRefType Info);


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
StatusType GetAlarm(AlarmType AlarmID, TickRefType Tick);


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
StatusType SetRelAlarm(AlarmType AlarmID, TickType increment, TickType cycle);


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
StatusType SetAbsAlarm(AlarmType AlarmID, TickType start, TickType cycle);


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
StatusType CancelAlarm(AlarmType AlarmID);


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
StatusType IncrementCounter(CounterType CounterID);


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
StatusType GetCounterValue(CounterType CounterID, TickRefType Value);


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
AppModeType GetActiveApplicationMode(void);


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
void StartOS(AppModeType Mode);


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
void ShutdownOS(StatusType Error);


/******************* Hooks *******************/

/**************************************************************************************************************
 * 	Description:                This Function is the application's ErrorHook (OsErrorHook = true): called when a service
 * 								fails, or an alarm's task activation does [OSEK OS 2.2.3 13.8.2.1], and with
 * 								E_OS_MISSINGEND for a task that ends without TerminateTask [SWS_Os_00069]
 * 	Parameters:                 - StatusType Error: the error
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               The application's
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void ErrorHook(StatusType Error);


/**************************************************************************************************************
 * 	Description:                This Function is the application's PreTaskHook (OsPreTaskHook = true): called each time
 * 								a task enters the running state [OSEK OS 2.2.3 13.8.2.2]
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               The application's
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void PreTaskHook(void);


/**************************************************************************************************************
 * 	Description:                This Function is the application's PostTaskHook (OsPostTaskHook = true): called each
 * 								time a task is about to leave the running state [OSEK OS 2.2.3 13.8.2.3]
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               The application's
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void PostTaskHook(void);


/**************************************************************************************************************
 * 	Description:                This Function is the application's StartupHook (OsStartupHook = true): called by StartOS
 * 								before the scheduler runs [OSEK OS 2.2.3 13.8.2.4]
 * 	Parameters:                 - void
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               The application's
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void StartupHook(void);


/**************************************************************************************************************
 * 	Description:                This Function is the application's ShutdownHook (OsShutdownHook = true): called by
 * 								ShutdownOS [OSEK OS 2.2.3 13.8.2.5]
 * 	Parameters:                 - StatusType Error: what ShutdownOS was given
 * 	Returns:                    - void
 * 	Preconditions:              - None
 * 	Side effects:               The application's
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Reentrant/NonReentrant:     Non
 *************************************************************************************************************/
void ShutdownHook(StatusType Error);


#endif /* OS_H */
