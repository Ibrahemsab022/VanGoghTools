/***************************************************************************************************
 * @file:           Os_Prv.h
 * @brief:          This file contains the private part of the OS: the table types of Os_Cfg.c and its config set
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           21-11-2026
 * Last Update:     02:51 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*only Os.c and the generated Os_Cfg.c include this file*/
#ifndef OS_PRV_H
#define OS_PRV_H


/******************* Includes *******************/

/*the OS types*/
#include "Os.h"


/******************* Table values *******************/

/*[ECUC_Os_00076] whether a higher priority task may preempt the task*/
#define OS_SCHEDULE_FULL                ((uint8)0u)
#define OS_SCHEDULE_NON                 ((uint8)1u)

/*[ECUC_Os_00255] who advances the counter: the host's clock, or IncrementCounter*/
#define OS_COUNTER_HARDWARE             ((uint8)0u)
#define OS_COUNTER_SOFTWARE             ((uint8)1u)

/*[ECUC_Os_00011] how an autostarted alarm reads OsAlarmAlarmTime; NONE: the alarm isn't autostarted*/
#define OS_AUTOSTART_NONE               ((uint8)0u)
#define OS_AUTOSTART_ABSOLUTE           ((uint8)1u)
#define OS_AUTOSTART_RELATIVE           ((uint8)2u)


/******************* Types *******************/

/*one task, index = TaskType*/
typedef struct
{
	void (*pfBody)(void);
	uint32 u32Priority;
	uint8 u8Schedule;
	uint32 u32AutostartModes;
} Os_Task_t;

/*what the OS remembers about a task: its state and when it was activated (for the order within a priority)*/
typedef struct
{
	TaskStateType u8State;
	boolean bTerminated;
	uint32 u32Activation;
} Os_TaskState_t;

/*one counter, index = CounterType*/
typedef struct
{
	TickType u32MaxAllowedValue;
	TickType u32TicksPerBase;
	TickType u32MinCycle;
	uint8 u8Type;
	uint32 u32MicrosPerTick;
} Os_Counter_t;

/*what the OS remembers about a counter: its value and, for a HARDWARE one, the host time of its last tick*/
typedef struct
{
	TickType u32Value;
	uint64 u64LastMicros;
} Os_CounterState_t;

/*one alarm, index = AlarmType*/
typedef struct
{
	CounterType u32Counter;
	TaskType u8Task;
	uint8 u8AutostartType;
	TickType u32AlarmTime;
	TickType u32CycleTime;
	uint32 u32AutostartModes;
} Os_Alarm_t;

/*what the OS remembers about an alarm: whether it's set, the counter value it expires at, and its cycle*/
typedef struct
{
	boolean bActive;
	TickType u32Expiry;
	TickType u32Cycle;
} Os_AlarmState_t;

/*the tables of Os_Cfg.c*/
typedef struct
{
	uint8 u8TaskCount;
	const Os_Task_t *pTasks;
	Os_TaskState_t *pTaskStates;
	uint8 u8CounterCount;
	const Os_Counter_t *pCounters;
	Os_CounterState_t *pCounterStates;
	uint8 u8AlarmCount;
	const Os_Alarm_t *pAlarms;
	Os_AlarmState_t *pAlarmStates;
	uint8 u8AppModeCount;
} Os_ConfigType;


/******************* Globals *******************/

/*the generated Os_Cfg.c*/
extern const Os_ConfigType Os_Config;


#endif /* OS_PRV_H */
