/***************************************************************************************************
 * @file:           Os_MemMap.h
 * @brief:          This file contains the memory mapping of the OS: the OS_START/STOP_SEC_CODE pair the task bodies use
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           18-11-2026
 * Last Update:     02:42 PM, Saturday, November 21, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/*[SWS_MemMap_00003] included before and after every mapped block, so on purpose it has no include guard*/
#if defined(OS_START_SEC_CODE)
#undef OS_START_SEC_CODE
#elif defined(OS_STOP_SEC_CODE)
#undef OS_STOP_SEC_CODE
#else
#error "Os_MemMap.h included without OS_START_SEC_CODE or OS_STOP_SEC_CODE"
#endif
