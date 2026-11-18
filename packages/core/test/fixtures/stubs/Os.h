/***************************************************************************************************
 * @file:           Os.h
 * @brief:          Test-only stand-in for Os.h: the ISO 17356-3 services Rte.c's task bodies use, until X4 brings our OS
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           18-11-2026
 * Last Update:     10:14 PM, Wednesday, November 18, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*test-only: declarations, no implementation. SWS_OS builds on ISO 17356-3 (its reference [2]) for these services*/
#ifndef OS_H
#define OS_H


/******************* Includes *******************/

/*StatusType, E_OK*/
#include "Std_Types.h"


/******************* Types *******************/

/*a task's identifier*/
typedef uint8 TaskType;


/******************* Macros *******************/

/*makes a task's identifier usable in this file*/
#define DeclareTask(TaskIdentifier) extern const TaskType TaskIdentifier

/*the function header of a task body*/
#define TASK(TaskName) void TaskName##_Body(void)


/******************* Function Prototypes *******************/

/*moves a task from suspended to ready*/
StatusType ActivateTask(TaskType TaskID);

/*ends the running task*/
StatusType TerminateTask(void);


#endif /* OS_H */
