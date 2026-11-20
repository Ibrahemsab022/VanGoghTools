/***************************************************************************************************
 * @file:           ComStack_Test.c
 * @brief:          This file contains the tests of ComStack_Types.h, built against the 16/32-bit ComStack_Cfg.h of test/fixtures/det-hooks.arxml
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           20-11-2026
 * Last Update:     01:29 PM, Friday, November 20, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

#include "ComStack_Types.h"
#include "Test.h"


/******************* Main *******************/

int main(void)
{
	uint8 Local_au8Data[4] = { 1u, 2u, 3u, 4u };
	PduInfoType Local_stPdu = { Local_au8Data, NULL_PTR, 4u };
	RetryInfoType Local_stRetry = { TP_DATARETRY, 2u };

	/*[SWS_Comtype_00030] the base types come from ComStack_Cfg.h: UINT16 and UINT32 in the fixture*/
	TEST_CHECK(sizeof(PduIdType) == 2u);
	TEST_CHECK(sizeof(PduLengthType) == 4u);

	/*[SWS_COMTYPE_00036, 00038, 91001] the fixed ones*/
	TEST_CHECK(sizeof(PNCHandleType) == 1u);
	TEST_CHECK(sizeof(NetworkHandleType) == 1u);
	TEST_CHECK(sizeof(CbkHandleIdType) == 2u);

	/*[SWS_COMTYPE_00011, SWS_COMTYPE_00037] the members*/
	TEST_CHECK((Local_stPdu.SduDataPtr[3] == 4u) && (Local_stPdu.MetaDataPtr == NULL_PTR) && (Local_stPdu.SduLength == 4u));
	TEST_CHECK((Local_stRetry.TpDataState == TP_DATARETRY) && (Local_stRetry.TxTpDataCnt == 2u));

	/*[SWS_COMTYPE_00012] the buffer request results*/
	TEST_CHECK((BUFREQ_OK == 0) && (BUFREQ_E_NOT_OK == 1) && (BUFREQ_E_BUSY == 2) && (BUFREQ_E_OVFL == 3));

	/*[SWS_COMTYPE_00031, SWS_COMTYPE_00027] the TP values*/
	TEST_CHECK((TP_STMIN == 0) && (TP_BS == 1) && (TP_BC == 2));
	TEST_CHECK((TP_DATACONF == 0) && (TP_DATARETRY == 1) && (TP_CONFPENDING == 2));

	return Test_s32Exit();
}
