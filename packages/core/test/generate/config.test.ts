/***************************************************************************************************
 * @file:           config.test.ts
 * @brief:          Tests for the BSW pre-compile configuration header generator (<Module>_Cfg.h)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           17-11-2026
 * Last Update:     07:11 AM, Thursday, November 26, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { generateConfig } from '../../src/generate/config.js';
import { fileHeader } from '../../src/generate/templates.js';
import { VERSION } from '../../src/index.js';


/******************* Helpers *******************/

const EXAMPLE_URL = new URL('../../../../examples/vehicle-speed/', import.meta.url);
const EXAMPLE = readdirSync(EXAMPLE_URL).filter((name) => name.endsWith('.arxml')).sort().map((name) => ({ name, text: readFileSync(new URL(name, EXAMPLE_URL), 'utf8') }));

/*a small module of our own: module-wide values, a multi-instance container with a symbolic name, one sub-container*/
const MINI_DEFS = `<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES><AR-PACKAGE><SHORT-NAME>MiniDefs</SHORT-NAME><ELEMENTS>
<ECUC-MODULE-DEF><SHORT-NAME>Mini</SHORT-NAME><CONTAINERS>
  <ECUC-PARAM-CONF-CONTAINER-DEF><SHORT-NAME>MiniGeneral</SHORT-NAME><LOWER-MULTIPLICITY>1</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><PARAMETERS>
    <!-- [ECUC_Mini_00001] -->
    <ECUC-BOOLEAN-PARAM-DEF><SHORT-NAME>MiniDevErrorDetect</SHORT-NAME><LOWER-MULTIPLICITY>1</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY></ECUC-BOOLEAN-PARAM-DEF>
    <!-- [ECUC_Mini_00002] -->
    <ECUC-INTEGER-PARAM-DEF><SHORT-NAME>MiniCount</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><MAX>100</MAX><MIN>-10</MIN></ECUC-INTEGER-PARAM-DEF>
    <ECUC-FLOAT-PARAM-DEF><SHORT-NAME>MiniPeriod</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY></ECUC-FLOAT-PARAM-DEF>
    <ECUC-FLOAT-PARAM-DEF><SHORT-NAME>MiniRatio</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY></ECUC-FLOAT-PARAM-DEF>
    <ECUC-ENUMERATION-PARAM-DEF><SHORT-NAME>MiniMode</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><LITERALS><ECUC-ENUMERATION-LITERAL-DEF><SHORT-NAME>FAST</SHORT-NAME></ECUC-ENUMERATION-LITERAL-DEF></LITERALS></ECUC-ENUMERATION-PARAM-DEF>
  </PARAMETERS></ECUC-PARAM-CONF-CONTAINER-DEF>
  <ECUC-PARAM-CONF-CONTAINER-DEF><SHORT-NAME>MiniChannel</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY-INFINITE>true</UPPER-MULTIPLICITY-INFINITE><PARAMETERS>
    <ECUC-INTEGER-PARAM-DEF><SHORT-NAME>MiniChannelGain</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY></ECUC-INTEGER-PARAM-DEF>
    <!-- [ECUC_Mini_00010] -->
    <ECUC-INTEGER-PARAM-DEF><SHORT-NAME>MiniChannelId</SHORT-NAME><LOWER-MULTIPLICITY>1</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><SYMBOLIC-NAME-VALUE>true</SYMBOLIC-NAME-VALUE><MAX>255</MAX><MIN>0</MIN></ECUC-INTEGER-PARAM-DEF>
  </PARAMETERS><SUB-CONTAINERS>
    <ECUC-PARAM-CONF-CONTAINER-DEF><SHORT-NAME>MiniSub</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY><PARAMETERS>
      <ECUC-BOOLEAN-PARAM-DEF><SHORT-NAME>MiniSubFlag</SHORT-NAME><LOWER-MULTIPLICITY>0</LOWER-MULTIPLICITY><UPPER-MULTIPLICITY>1</UPPER-MULTIPLICITY></ECUC-BOOLEAN-PARAM-DEF>
    </PARAMETERS></ECUC-PARAM-CONF-CONTAINER-DEF>
  </SUB-CONTAINERS></ECUC-PARAM-CONF-CONTAINER-DEF>
</CONTAINERS></ECUC-MODULE-DEF>
</ELEMENTS></AR-PACKAGE></AR-PACKAGES></AUTOSAR>
`;

const D = '/MiniDefs/Mini';

/*one parameter value, numerical or textual*/
function param(tag: string, name: string, value: string, container = 'MiniGeneral'): string
{
	const kind = (tag === 'ECUC-ENUMERATION-PARAM-DEF') ? 'TEXTUAL' : 'NUMERICAL';

	return `<ECUC-${kind}-PARAM-VALUE><DEFINITION-REF DEST="${tag}">${D}/${container}/${name}</DEFINITION-REF><VALUE>${value}</VALUE></ECUC-${kind}-PARAM-VALUE>`;
}

/*a channel container with its symbolic name id, a gain and a sub-container that must not show up*/
function channel(name: string, id: number): string
{
	return `<ECUC-CONTAINER-VALUE><SHORT-NAME>${name}</SHORT-NAME><DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">${D}/MiniChannel</DEFINITION-REF>
<PARAMETER-VALUES>${param('ECUC-INTEGER-PARAM-DEF', 'MiniChannelGain', '7', 'MiniChannel')}${param('ECUC-INTEGER-PARAM-DEF', 'MiniChannelId', String(id), 'MiniChannel')}</PARAMETER-VALUES>
<SUB-CONTAINERS><ECUC-CONTAINER-VALUE><SHORT-NAME>Sub</SHORT-NAME><DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">${D}/MiniChannel/MiniSub</DEFINITION-REF>
<PARAMETER-VALUES>${param('ECUC-BOOLEAN-PARAM-DEF', 'MiniSubFlag', 'true', 'MiniChannel/MiniSub')}</PARAMETER-VALUES></ECUC-CONTAINER-VALUE></SUB-CONTAINERS></ECUC-CONTAINER-VALUE>`;
}

/*the module-wide values every mini test starts from*/
const GENERAL = [
	param('ECUC-BOOLEAN-PARAM-DEF', 'MiniDevErrorDetect', '1'),
	param('ECUC-INTEGER-PARAM-DEF', 'MiniCount', '-3'),
	param('ECUC-FLOAT-PARAM-DEF', 'MiniPeriod', '2'),
	param('ECUC-FLOAT-PARAM-DEF', 'MiniRatio', '5e-3'),
	param('ECUC-ENUMERATION-PARAM-DEF', 'MiniMode', 'FAST'),
].join('');

/*a package MiniEcu with one or more module configurations of Mini*/
function miniValues(general = GENERAL, variant = 'VARIANT-PRE-COMPILE', modules = ['MiniCfg']): { name: string; text: string }
{
	const module = (name: string): string => `<ECUC-MODULE-CONFIGURATION-VALUES><SHORT-NAME>${name}</SHORT-NAME><DEFINITION-REF DEST="ECUC-MODULE-DEF">${D}</DEFINITION-REF>
<IMPLEMENTATION-CONFIG-VARIANT>${variant}</IMPLEMENTATION-CONFIG-VARIANT><CONTAINERS>
<ECUC-CONTAINER-VALUE><SHORT-NAME>MiniGeneral</SHORT-NAME><DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">${D}/MiniGeneral</DEFINITION-REF><PARAMETER-VALUES>${general}</PARAMETER-VALUES></ECUC-CONTAINER-VALUE>
${channel('ChB', 1)}${channel('ChA', 0)}</CONTAINERS></ECUC-MODULE-CONFIGURATION-VALUES>`;

	return { name: 'mini.arxml', text: `<AUTOSAR xmlns="http://autosar.org/schema/r4.0"><AR-PACKAGES>
<AR-PACKAGE><SHORT-NAME>MiniEcu</SHORT-NAME><ELEMENTS>${modules.map(module).join('\n')}</ELEMENTS></AR-PACKAGE>
<AR-PACKAGE><SHORT-NAME>Empty</SHORT-NAME></AR-PACKAGE>
</AR-PACKAGES></AUTOSAR>
` };
}

function generateMini(values = miniValues()): ReturnType<typeof generateConfig>
{
	return generateConfig([{ name: 'mini-defs.arxml', text: MINI_DEFS }, values], '/MiniEcu', VERSION);
}


/******************* Tests *******************/

describe('generateConfig: <Module>_Cfg.h of every module configuration in a package', () =>
{
	it('writes the module-wide values and the symbolic names, sorted, each with its ECUC ID', () =>
	{
		const result = generateMini();

		expect(result.issues).toEqual([]);
		expect(result.files).toEqual([{ name: 'Mini_Cfg.h', text: `${fileHeader('Mini_Cfg.h', VERSION)}/*[SWS_BSW_00249] protected against multiple inclusion*/
#ifndef MINI_CFG_H
#define MINI_CFG_H


/******************* Includes *******************/

/*STD_ON and STD_OFF [SWS_Std_00010]*/
#include "Std_Types.h"


/******************* Pre-compile values *******************/

/*[SWS_BSW_00183, SWS_BSW_00126] the module-wide values of /MiniEcu/MiniCfg, named like their parameter*/
#define MiniCount (-3) /* [ECUC_Mini_00002] */
#define MiniDevErrorDetect STD_ON /* [ECUC_Mini_00001] */
#define MiniPeriod 2.0
#define MiniRatio 0.005


/******************* Symbolic names *******************/

/*[TPS_ECUC_02108, SWS_BSW_00200] <Mip>Conf_<container definition>_<container>, for the modules using these handles*/
#define MiniConf_MiniChannel_ChA 0u /* [ECUC_Mini_00010] MiniChannelId */
#define MiniConf_MiniChannel_ChB 1u /* [ECUC_Mini_00010] MiniChannelId */


#endif /* MINI_CFG_H */
` }]);
	});


	it('leaves out enumerations, values of multi-instance containers and everything below them', () =>
	{
		const text = generateMini().files[0]?.text ?? '';

		expect(text).not.toContain('MiniMode');
		expect(text).not.toContain('MiniChannelGain');
		expect(text).not.toContain('MiniSubFlag');
	});


	it('writes false/0 as STD_OFF [TPS_ECUC_02127], hex integers in decimal and negative floats in parentheses', () =>
	{
		const general = [
			param('ECUC-BOOLEAN-PARAM-DEF', 'MiniDevErrorDetect', 'false'),
			param('ECUC-INTEGER-PARAM-DEF', 'MiniCount', '0x1F'),
			param('ECUC-FLOAT-PARAM-DEF', 'MiniPeriod', '-0.5'),
		].join('');
		const text = generateMini(miniValues(general)).files[0]?.text ?? '';

		expect(text).toContain('#define MiniDevErrorDetect STD_OFF /* [ECUC_Mini_00001] */\n');
		expect(text).toContain('#define MiniCount 31u /* [ECUC_Mini_00002] */\n');
		expect(text).toContain('#define MiniPeriod (-0.5)\n');
	});


	it('says "none" for an empty section', () =>
	{
		const text = generateMini(miniValues(param('ECUC-BOOLEAN-PARAM-DEF', 'MiniDevErrorDetect', 'true'))).files[0]?.text ?? '';

		expect(text).toContain('/******************* Pre-compile values *******************/\n\n/*[SWS_BSW_00183, SWS_BSW_00126] the module-wide values of /MiniEcu/MiniCfg, named like their parameter*/\n#define MiniDevErrorDetect STD_ON /* [ECUC_Mini_00001] */\n');

		const noSymbols = generateConfig([{ name: 'mini-defs.arxml', text: MINI_DEFS }, { name: 'mini.arxml', text: miniValues().text.replace(/<ECUC-CONTAINER-VALUE><SHORT-NAME>Ch[AB][\s\S]*?<\/SUB-CONTAINERS><\/ECUC-CONTAINER-VALUE>/g, '') }], '/MiniEcu', VERSION);

		expect(noSymbols.issues).toEqual([]);
		expect(noSymbols.files[0]?.text).toContain('/******************* Symbolic names *******************/\n\n/*none in this configuration*/\n');
	});


	it('refuses a missing mandatory value: a warning while editing, but code can\'t be generated without it [TPS_ECUC_06010]', () =>
	{
		const result = generateMini(miniValues(param('ECUC-INTEGER-PARAM-DEF', 'MiniCount', '1')));

		expect(result.files).toEqual([]);
		expect(result.issues).toMatchObject([{ severity: 'error', file: 'mini.arxml', message: expect.stringContaining('MiniDevErrorDetect is missing') }]);
		expect(result.issues[0]?.message).toContain('TPS_ECUC_06010');
	});


	it('refuses a model with errors, e.g. a value out of its range [TPS_ECUC_02027]', () =>
	{
		const result = generateMini(miniValues(GENERAL.replace('<VALUE>-3</VALUE>', '<VALUE>500</VALUE>')));

		expect(result.files).toEqual([]);
		expect(result.issues).toMatchObject([{ severity: 'error', message: expect.stringContaining('[TPS_ECUC_02027]') }]);
	});


	it('refuses a configuration that isn\'t VARIANT-PRE-COMPILE: only pre-compile values become #defines [TPS_ECUC_02108]', () =>
	{
		const result = generateMini(miniValues(GENERAL, 'VARIANT-POST-BUILD'));

		expect(result.files).toEqual([]);
		expect(result.issues).toMatchObject([{ severity: 'error', file: 'mini.arxml', message: expect.stringContaining('VARIANT-POST-BUILD') }]);
		expect(result.issues[0]?.message).toContain('[TPS_ECUC_02108]');
	});


	it('refuses two configurations of the same module, both would be Mini_Cfg.h [SWS_BSW_00249]', () =>
	{
		const result = generateMini(miniValues(GENERAL, 'VARIANT-PRE-COMPILE', ['MiniCfg', 'MiniCfg2']));

		expect(result.files).toEqual([]);
		expect(result.issues).toMatchObject([{ severity: 'error', file: 'mini.arxml', message: expect.stringContaining('/MiniEcu/MiniCfg2') }]);
		expect(result.issues[0]?.message).toContain('[SWS_BSW_00249]');
	});


	it('refuses INF and NaN, C has no literal for them [TPS_ECUC_06034]', () =>
	{
		const result = generateMini(miniValues(GENERAL.replace('<VALUE>2</VALUE>', '<VALUE>INF</VALUE>')));

		expect(result.files).toEqual([]);
		expect(result.issues).toMatchObject([{ severity: 'error', message: expect.stringContaining('MiniPeriod = INF') }]);
		expect(result.issues[0]?.message).toContain('[TPS_ECUC_06034]');
	});


	it('explains an unknown package and a package without module configurations', () =>
	{
		expect(() => generateConfig([{ name: 'mini-defs.arxml', text: MINI_DEFS }, miniValues()], '/Nope', VERSION))
			.toThrow('"/Nope" isn\'t a package of this folder. Give the package that holds the ECU\'s module configurations, e.g. /SensorEcu_Bsw (what "vgt config derive" writes).');
		expect(() => generateConfig([{ name: 'mini-defs.arxml', text: MINI_DEFS }, miniValues()], '/Empty', VERSION))
			.toThrow('"/Empty" has no ECUC-MODULE-CONFIGURATION-VALUES, so there\'s nothing to generate. Add one with "vgt config add" or "vgt config derive".');
	});
});


describe('generateConfig: Det hook lists, Det_Externals.h and ComStack_Cfg.h', () =>
{
	const HOOKS = { name: 'det-hooks.arxml', text: readFileSync(new URL('../fixtures/det-hooks.arxml', import.meta.url), 'utf8') };
	const files = (input = HOOKS): ReturnType<typeof generateConfig> => generateConfig([input], '/TestEcu_Bsw', VERSION);

	it('writes each function list as one macro in configuration order, the order Det calls them [ECUC_Det_00005, SWS_Det_00018]', () =>
	{
		const result = files();

		expect(result.issues).toEqual([]);
		expect(result.files.map((file) => file.name)).toEqual(['ComStack_Cfg.h', 'Det_Cfg.h', 'Det_Externals.h', 'EcuC_Cfg.h']);
		expect(result.files[1]?.text).toContain(`#define DetErrorHook Test_ErrorHookB, Test_ErrorHookA /* [ECUC_Det_00005] */
#define DetReportRuntimeErrorCallout Test_RuntimeCallout /* [ECUC_Det_00010] */
#define DetReportTransientFaultCallout Test_TransientCallout, Test_RuntimeCallout /* [ECUC_Det_00011] */
#define DetVersionInfoApi STD_ON /* [ECUC_Det_00003] */
`);
	});


	it('declares every hook once with the signature of its list [SWS_Det_00181, SWS_Det_00184, SWS_Det_00187]', () =>
	{
		expect(files().files[2]?.text).toBe(`${fileHeader('Det_Externals.h', VERSION)}/*[SWS_BSW_00249] protected against multiple inclusion*/
#ifndef DET_EXTERNALS_H
#define DET_EXTERNALS_H


/******************* Includes *******************/

/*Std_ReturnType, uint8 and uint16*/
#include "Std_Types.h"


/******************* Function Prototypes *******************/

/*[SWS_Det_00181, ECUC_Det_00005] DetErrorHook*/
Std_ReturnType Test_ErrorHookB(uint16 ModuleId, uint8 InstanceId, uint8 ApiId, uint8 ErrorId);
Std_ReturnType Test_ErrorHookA(uint16 ModuleId, uint8 InstanceId, uint8 ApiId, uint8 ErrorId);

/*[SWS_Det_00184, ECUC_Det_00010] DetReportRuntimeErrorCallout*/
Std_ReturnType Test_RuntimeCallout(uint16 ModuleId, uint8 InstanceId, uint8 ApiId, uint8 ErrorId);

/*[SWS_Det_00187, ECUC_Det_00011] DetReportTransientFaultCallout*/
Std_ReturnType Test_TransientCallout(uint16 ModuleId, uint8 InstanceId, uint8 ApiId, uint8 FaultId);


#endif /* DET_EXTERNALS_H */
`);
	});


	it('types PduIdType and PduLengthType from the EcuC enums in ComStack_Cfg.h [SWS_Comtype_00015, SWS_Comtype_00030]', () =>
	{
		const text = files().files[0]?.text ?? '';

		expect(text).toContain('/*[SWS_COMTYPE_00005, SWS_Comtype_00030] PduIdTypeEnum = UINT16 [ECUC_EcuC_00041]*/\ntypedef uint16 PduIdType;\n');
		expect(text).toContain('/*[SWS_COMTYPE_00008, SWS_Comtype_00030] PduLengthTypeEnum = UINT32 [ECUC_EcuC_00042]*/\ntypedef uint32 PduLengthType;\n');
		expect(text).toContain('#include "Std_Types.h"');
	});


	it('refuses a hook name that isn\'t a C identifier [TPS_ECUC_06075]', () =>
	{
		const result = files({ ...HOOKS, text: HOOKS.text.replace('<VALUE>Test_ErrorHookA</VALUE>', '<VALUE>1Hook</VALUE>') });

		expect(result.files).toEqual([]);
		expect(result.issues).toMatchObject([{ severity: 'error', message: expect.stringContaining('DetErrorHook = "1Hook"') }]);
		expect(result.issues[0]?.message).toContain('[TPS_ECUC_06075]');
	});
});


describe('generateConfig: Can_Cfg.c, the tables of the runtime\'s Can driver', () =>
{
	/*the example with one change in DashboardEcu's configuration (its only CAN object receives)*/
	function dashboard(pattern: RegExp, replacement: string): ReturnType<typeof generateConfig>
	{
		return generateConfig(EXAMPLE.map((file) =>
		{
			if (file.name !== 'DashboardEcu_Bsw.arxml')
			{
				return file;
			}

			expect(file.text).toMatch(pattern);
			return { name: file.name, text: file.text.replace(pattern, replacement) };
		}), '/DashboardEcu_Bsw', VERSION);
	}

	/*the first issue's message, the one the change caused*/
	const refusal = (result: ReturnType<typeof generateConfig>): string =>
	{
		expect(result.files).toEqual([]);
		return result.issues[0]?.message ?? '';
	};


	it('writes one row per hardware object in CanObjectId order, with the receive filter, and the config set Can_Config [ECUC_Can_00326, SWS_Can_00413]', () =>
	{
		const text = generateConfig(EXAMPLE, '/DashboardEcu_Bsw', VERSION).files.find((file) => file.name === 'Can_Cfg.c')?.text ?? '';

		expect(text).toContain(`static const Can_HardwareObject_t Can_astHardwareObjects[2] =
{
	/*0: SpeedFrame_Rx, RECEIVE STANDARD on VehicleCan_Channel*/
	{ 0u, FALSE, FALSE, 0x100u, 0x7FFu },
	/*1: WarningFrame_Tx, TRANSMIT STANDARD on VehicleCan_Channel*/
	{ 0u, TRUE, FALSE, 0x0u, 0x0u }
};`);
		expect(text).toContain('const Can_ConfigType Can_Config =\n{\n\t1u, /* CanControllers [ECUC_Can_00316] */\n\t2u, /* CanHardwareObjects */\n\tCan_astHardwareObjects\n};\n');
		expect(text).not.toContain('Last Update');
	});


	it('refuses a BASIC object [ECUC_Can_00323] and a MIXED id type [ECUC_Can_00065]', () =>
	{
		expect(refusal(dashboard(/(CanHandleType<\/DEFINITION-REF>\s*<VALUE>)FULL/, '$1BASIC'))).toContain('CanHandleType = BASIC');
		expect(refusal(dashboard(/(CanHardwareObject\/CanIdType<\/DEFINITION-REF>\s*<VALUE>)STANDARD/, '$1MIXED'))).toContain('[ECUC_Can_00065]');
	});


	it('refuses interrupt processing, the virtual ECU polls [SWS_Can_00108]', () =>
	{
		expect(refusal(dashboard(/(CanRxProcessing<\/DEFINITION-REF>\s*<VALUE>)POLLING/, '$1INTERRUPT'))).toContain('CanRxProcessing = INTERRUPT');
	});


	it('refuses a receive object without a filter [ECUC_Can_00468]', () =>
	{
		const message = refusal(dashboard(/<SUB-CONTAINERS>\s*<ECUC-CONTAINER-VALUE>\s*<SHORT-NAME>Filter<\/SHORT-NAME>[\s\S]*?<\/SUB-CONTAINERS>/, ''));

		expect(message).toContain('RECEIVE object with 0 CanHwFilters');
		expect(message).toContain('[ECUC_Can_00468]');
	});


	it('refuses CanObjectIds that don\'t start at 0 without gaps [ECUC_Can_00326]', () =>
	{
		/*0, 3 instead of 0, 1: a gap*/
		expect(refusal(dashboard(/(CanObjectId<\/DEFINITION-REF>\s*<VALUE>)1/, '$13'))).toContain('CanObjectId = 3, but the CanObjectIds of Can start at 0');
	});
});


describe('generateConfig: CanIf_Cfg.c, the L-PDU tables of the runtime\'s CanIf', () =>
{
	/*the example with one change in an ECU's configuration, generated for that ECU*/
	function changed(ecu: string, pattern: RegExp, replacement: string): ReturnType<typeof generateConfig>
	{
		return generateConfig(EXAMPLE.map((file) =>
		{
			if (file.name !== `${ecu}_Bsw.arxml`)
			{
				return file;
			}

			expect(file.text).toMatch(pattern);
			return { name: file.name, text: file.text.replace(pattern, replacement) };
		}), `/${ecu}_Bsw`, VERSION);
	}

	/*the first issue's message, the one the change caused*/
	const refusal = (result: ReturnType<typeof generateConfig>): string =>
	{
		expect(result.files).toEqual([]);
		return result.issues[0]?.message ?? '';
	};

	const canIf = (ecu: string): string => generateConfig(EXAMPLE, `/${ecu}_Bsw`, VERSION).files.find((file) => file.name === 'CanIf_Cfg.c')?.text ?? '';


	it('writes the Tx L-PDU with its HTH and the PduR destination id it confirms to [ECUC_CanIf_00248, ECUC_PduR_00322]', () =>
	{
		const text = canIf('SensorEcu');

		/*HTH 1: SensorEcu's Can numbers its receive object (WarningFrame_Rx) first*/
		expect(text).toContain('\t/*0: SpeedPdu, PduR destination SpeedPdu_ToCanIf*/\n\t{ 0x100u, FALSE, 1u, 0u, 2u, TRUE, 0u }\n};');
		expect(text).toContain('const CanIf_ConfigType CanIf_Config =\n{\n\t1u, /* CanIfCtrlCfgs [ECUC_CanIf_00546] */\n\t1u, /* Tx L-PDUs */\n\tCanIf_astTxPdus,\n\t1u, /* Rx L-PDUs */\n\tCanIf_astRxPdus\n};');
	});


	it('writes the Rx L-PDU with its HRH, length check and the PduR source id it indicates to [ECUC_CanIf_00249, ECUC_PduR_00311]', () =>
	{
		expect(canIf('DashboardEcu')).toContain('\t/*0: SpeedPdu, PduR source SpeedPdu_FromCanIf*/\n\t{ 0x100u, FALSE, 0u, 0u, 2u, TRUE, 0u }\n};');
	});


	it('refuses an upper layer other than PduR [ECUC_CanIf_00527, 00529]', () =>
	{
		expect(refusal(changed('SensorEcu', /(CanIfTxPduUserTxConfirmationUL<\/DEFINITION-REF>\s*<VALUE>)PDUR/, '$1CDD'))).toContain('CanIfTxPduUserTxConfirmationUL = CDD');
		expect(refusal(changed('DashboardEcu', /(CanIfRxPduUserRxIndicationUL<\/DEFINITION-REF>\s*<VALUE>)PDUR/, '$1CAN_TP'))).toContain('CanIfRxPduUserRxIndicationUL = CAN_TP');
	});


	it('refuses CAN FD id types and dynamic CAN ids [ECUC_CanIf_00590, 00596, 00593]', () =>
	{
		expect(refusal(changed('SensorEcu', /(CanIfTxPduCanIdType<\/DEFINITION-REF>\s*<VALUE>)STANDARD_CAN/, '$1STANDARD_FD_CAN'))).toContain('[ECUC_CanIf_00590]');
		expect(refusal(changed('DashboardEcu', /(CanIfRxPduCanIdType<\/DEFINITION-REF>\s*<VALUE>)STANDARD_NO_FD_CAN/, '$1EXTENDED_FD_CAN'))).toContain('[ECUC_CanIf_00596]');
		expect(refusal(changed('SensorEcu', /(CanIfTxPduType<\/DEFINITION-REF>\s*<VALUE>)STATIC/, '$1DYNAMIC'))).toContain('CanIfTxPduType = DYNAMIC');
	});


	it('refuses a public switch whose API isn\'t there, e.g. Tx buffering', () =>
	{
		expect(refusal(changed('SensorEcu', /(CanIfPublicTxBuffering<\/DEFINITION-REF>\s*<VALUE>)false/, '$1true'))).toContain('CanIfPublicTxBuffering = true');
	});


	it('refuses an L-PDU without a PduR id to pass on [ECUC_PduR_00322]', () =>
	{
		const message = refusal(changed('SensorEcu', /<ECUC-NUMERICAL-PARAM-VALUE>\s*<DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">[^<]*PduRDestPduHandleId<\/DEFINITION-REF>\s*<VALUE>0<\/VALUE>\s*<\/ECUC-NUMERICAL-PARAM-VALUE>/, ''));

		expect(message).toContain('no PduR destination Pdu with PduRDestPduHandleId');
	});
});


describe('generateConfig: PduR_Cfg.c, the routing tables of the runtime\'s PduR', () =>
{
	/*the example with one change in an ECU's configuration, generated for that ECU*/
	function changed(ecu: string, pattern: RegExp, replacement: string): ReturnType<typeof generateConfig>
	{
		return generateConfig(EXAMPLE.map((file) =>
		{
			if (file.name !== `${ecu}_Bsw.arxml`)
			{
				return file;
			}

			expect(file.text).toMatch(pattern);
			return { name: file.name, text: file.text.replace(pattern, replacement) };
		}), `/${ecu}_Bsw`, VERSION);
	}

	const refusal = (result: ReturnType<typeof generateConfig>): string =>
	{
		expect(result.files).toEqual([]);
		return result.issues.map((issue) => issue.message).join('\n');
	};

	const pdur = (ecu: string): string => generateConfig(EXAMPLE, `/${ecu}_Bsw`, VERSION).files.find((file) => file.name === 'PduR_Cfg.c')?.text ?? '';


	it('routes the sent I-PDU from Com to its CanIf Tx L-PDU, and its confirmation back to the Com I-PDU [ECUC_PduR_00311, 00322, 00339]', () =>
	{
		const text = pdur('SensorEcu');

		expect(text).toContain('\t/*0: SpeedPdu_FromCom, from Com SpeedPdu to CanIf Tx L-PDU SpeedPdu*/\n\t{ PDUR_MODULE_COM, PDUR_MODULE_CANIF, 0u },\n');
		expect(text).toContain('\t/*0: SpeedPdu_ToCanIf*/\n\t{ TRUE, 0u },\n');
		expect(text).toContain('const PduR_PBConfigType PduR_Config =\n{\n\t0u, /* PduRConfigurationId [ECUC_PduR_00327] */');
	});


	it('routes the received I-PDU from CanIf to its Com I-PDU, without a confirmation', () =>
	{
		const text = pdur('DashboardEcu');

		expect(text).toContain('\t/*0: SpeedPdu_FromCanIf, from CanIf SpeedPdu to Com I-PDU SpeedPdu*/\n\t{ PDUR_MODULE_CANIF, PDUR_MODULE_COM, 0u },\n');
		expect(text).toContain('\t/*0: SpeedPdu_ToCom*/\n\t{ FALSE, 0u },\n');
	});


	it('refuses a transport protocol module and an I-PDU no module owns', () =>
	{
		expect(refusal(changed('SensorEcu', /(PduRTransportProtocol<\/DEFINITION-REF>\s*<VALUE>)false/, '$1true'))).toContain('PduRTransportProtocol = true');
		expect(refusal(changed('SensorEcu', /(ComIPduDirection<\/DEFINITION-REF>\s*<VALUE>)SEND/, '$1RECEIVE'))).toContain('no CanIf Rx L-PDU or Com SEND I-PDU uses its EcuC Pdu');
	});


	it('refuses 1:n fan-out: a source with two routing paths [SWS_PduR_00164]', () =>
	{
		const route = /\n *<ECUC-CONTAINER-VALUE>\s*<SHORT-NAME>SpeedPdu_Route<\/SHORT-NAME>[\s\S]*?<\/ECUC-CONTAINER-VALUE>/;
		const sensor = EXAMPLE.find((file) => file.name === 'SensorEcu_Bsw.arxml')?.text ?? '';
		const copy = route.exec(sensor)?.[0] ?? '';
		const result = changed('SensorEcu', route, `${copy}${copy.replace('SpeedPdu_Route', 'SpeedPdu_Route2')}`);

		expect(copy).not.toBe('');
		expect(refusal(result)).toContain('is the source of 2 PduRRoutingPaths');
	});
});


describe('generateConfig: Com_Cfg.c and SchM_Com.h, the tables and main functions of the runtime\'s Com', () =>
{
	/*the example with one change in an ECU's configuration, generated for that ECU*/
	function changed(ecu: string, pattern: RegExp, replacement: string): ReturnType<typeof generateConfig>
	{
		return generateConfig(EXAMPLE.map((file) =>
		{
			if (file.name !== `${ecu}_Bsw.arxml`)
			{
				return file;
			}

			expect(file.text).toMatch(pattern);
			return { name: file.name, text: file.text.replace(pattern, replacement) };
		}), `/${ecu}_Bsw`, VERSION);
	}

	const refusal = (result: ReturnType<typeof generateConfig>): string =>
	{
		expect(result.files).toEqual([]);
		return result.issues.map((issue) => issue.message).join('\n');
	};

	const generated = (ecu: string, name: string): string => generateConfig(EXAMPLE, `/${ecu}_Bsw`, VERSION).files.find((file) => file.name === name)?.text ?? '';
	const value = (name: string): RegExp => new RegExp(`(${name}</DEFINITION-REF>\\s*<VALUE>)[^<]*`);

	/*a parameter of the VehicleSpeed signal, not of OverSpeed, which comes first in SensorEcu's Com*/
	const speed = (name: string): RegExp => new RegExp(`(<SHORT-NAME>VehicleSpeed</SHORT-NAME>[\\s\\S]*?${name}</DEFINITION-REF>\\s*<VALUE>)[^<]*`);


	it('writes the sent signal and its DIRECT I-PDU with the PduR id Com sends with [ECUC_Com_00165, 00175, SWS_Com_00138]', () =>
	{
		const text = generated('SensorEcu', 'Com_Cfg.c');

		expect(text).toContain('static uint8 Com_au8Pdu_SpeedPdu[2];');
		expect(text).toContain('\t/*0: VehicleSpeed, in I-PDU 0*/\n\t{ 0u, 0u, 16u, COM_LITTLE_ENDIAN, COM_UINT16, COM_TRIGGERED_WITHOUT_REPETITION, 0xFFu, 0u },\n');
		expect(text).toContain('\t/*0: SpeedPdu*/\n\t{ COM_SEND, COM_TX_DIRECT, COM_IMMEDIATE, 0x0u, 0u, 2u, Com_au8Pdu_SpeedPdu, NULL_PTR, 0u },\n');
		expect(text).toContain('void Com_MainFunctionTx_MainTx(void)\n{\n\tCom_vidMainTx(0u);\n}');
		expect(generated('SensorEcu', 'SchM_Com.h')).toContain('/*[SWS_Com_00399]*/\nvoid Com_MainFunctionTx_MainTx(void);');
	});


	it('calls the RTE\'s COM_RX_ACK callback with the ComUserCbkHandleId of the received signal [SWS_Com_91019, SWS_Rte_03796]', () =>
	{
		const text = generated('DashboardEcu', 'Com_Cfg.c');

		expect(text).toContain('#include "Rte_Cbk.h"');
		expect(text).toContain('{ 0u, 0u, 16u, COM_LITTLE_ENDIAN, COM_UINT16, COM_PENDING, 0u, 0u }');
		expect(text).toContain('static const Com_RxAckCallback_t Com_apfCallbacks[1] =\n{\n\tRte_COMCbk\n};');
		expect(generated('DashboardEcu', 'SchM_Com.h')).toContain('/*[SWS_Com_00398]*/\nvoid Com_MainFunctionRx_MainRx(void);');
	});


	it('refuses TP I-PDUs [SWS_Com_00760], PERIODIC transmission and a sent signal without a transfer property [ECUC_Com_00232]', () =>
	{
		expect(refusal(changed('SensorEcu', value('ComIPduType'), '$1TP'))).toContain('[SWS_Com_00760]');
		expect(refusal(changed('SensorEcu', value('ComTxModeMode'), '$1PERIODIC'))).toContain('ComTxModeMode = PERIODIC');
		expect(refusal(changed('SensorEcu', /\s*<ECUC-TEXTUAL-PARAM-VALUE>\s*<DEFINITION-REF[^>]*>[^<]*ComTransferProperty<\/DEFINITION-REF>\s*<VALUE>[^<]*<\/VALUE>\s*<\/ECUC-TEXTUAL-PARAM-VALUE>/, ''))).toContain('has no ComTransferProperty');
	});


	it('refuses float, array and opaque signals and sizes beyond the type [SWS_Com_00675, 00472, 00098]', () =>
	{
		expect(refusal(changed('SensorEcu', speed('ComSignalType'), '$1FLOAT32'))).toContain('[SWS_Com_00675]');
		expect(refusal(changed('SensorEcu', speed('ComSignalEndianness'), '$1OPAQUE'))).toContain('[SWS_Com_00472]');
		expect(refusal(changed('SensorEcu', speed('ComSignalType'), '$1UINT8'))).toContain('ComBitSize = 16, but a UINT8 signal has 1 to 8 bits');
	});


	it('refuses a signal outside its I-PDU, counting big endian down from the MSB [ECUC_Com_00259, TPS_SystemTemplate startPosition]', () =>
	{
		/*little endian: bits 1..16 need a third byte*/
		expect(refusal(changed('SensorEcu', speed('ComBitPosition'), '$11'))).toContain('ComBitPosition 1 with 16 bits doesn\'t fit');

		/*big endian from bit 0: the MSB alone fills byte 0, the other 15 bits need two more bytes*/
		expect(refusal(changed('SensorEcu', speed('ComSignalEndianness'), '$1BIG_ENDIAN'))).toContain('BIG_ENDIAN: the position is the most significant bit');

		/*big endian from bit 7: bytes 0 and 1 exactly*/
		const fits = changed('SensorEcu', /(<SHORT-NAME>VehicleSpeed<\/SHORT-NAME>[\s\S]*?ComBitPosition<\/DEFINITION-REF>\s*<VALUE>)0([\s\S]*?ComSignalEndianness<\/DEFINITION-REF>\s*<VALUE>)LITTLE_ENDIAN/, '$17$2BIG_ENDIAN');

		expect(fits.issues).toEqual([]);
		expect(fits.files.find((file) => file.name === 'Com_Cfg.c')?.text).toContain('{ 0u, 7u, 16u, COM_BIG_ENDIAN, COM_UINT16,');
	});


	it('refuses a callback type other than COM_RX_ACK [SWS_Com_91019]', () =>
	{
		expect(refusal(changed('DashboardEcu', value('ComUserCallbackType'), '$1COM_TX_ACK'))).toContain('ComUserCallbackType = COM_TX_ACK');
	});
});


describe('generateConfig: Os_Cfg.c and the OS object names in Os_Cfg.h', () =>
{
	/*the example with one change in SensorEcu's configuration, generated for SensorEcu*/
	function changed(pattern: RegExp, replacement: string): ReturnType<typeof generateConfig>
	{
		return generateConfig(EXAMPLE.map((file) =>
		{
			if (file.name !== 'SensorEcu_Bsw.arxml')
			{
				return file;
			}

			expect(file.text).toMatch(pattern);
			return { name: file.name, text: file.text.replace(pattern, replacement) };
		}), '/SensorEcu_Bsw', VERSION);
	}

	const refusal = (result: ReturnType<typeof generateConfig>): string =>
	{
		expect(result.files).toEqual([]);
		return result.issues.map((issue) => issue.message).join('\n');
	};

	const generated = (name: string): string => generateConfig(EXAMPLE, '/SensorEcu_Bsw', VERSION).files.find((file) => file.name === name)?.text ?? '';
	const value = (name: string): RegExp => new RegExp(`(${name}</DEFINITION-REF>\\s*<VALUE>)[^<]*`);


	it('writes the tasks, the 1 ms HARDWARE counter and the cyclic alarm in configuration order [ECUC_Os_00073, 00026, 00003]', () =>
	{
		const text = generated('Os_Cfg.c');

		expect(text).toContain('TASK(Task_10ms);\nTASK(Task_Bsw);\nTASK(Task_Init);\nTASK(Task_Startup);');
		expect(text).toContain('\t/*0: Task_10ms*/\n\t{ Os_Task_Task_10ms, 0u, OS_SCHEDULE_FULL, 0x00000000u },\n\t/*1: Task_Bsw*/\n\t{ Os_Task_Task_Bsw, 1u, OS_SCHEDULE_FULL, 0x00000000u },');
		expect(text).toContain('\t/*3: Task_Startup*/\n\t{ Os_Task_Task_Startup, 3u, OS_SCHEDULE_FULL, 0x00000001u }\n};');
		expect(text).toContain('\t/*0: SystemTimer*/\n\t{ 65535u, 1u, 1u, OS_COUNTER_HARDWARE, 1000u }\n};');
		expect(text).toContain('\t/*0: Alarm_10ms, activates Task_10ms*/\n\t{ 0u, 0u, OS_AUTOSTART_RELATIVE, 10u, 10u, 0x00000001u },\n\t/*1: Alarm_Bsw, activates Task_Bsw*/\n\t{ 0u, 1u, OS_AUTOSTART_RELATIVE, 10u, 10u, 0x00000001u }\n};');
	});


	it('names each OS object by its container, so TASK(x) and ActivateTask(x) use one name [OSEK OS 2.2.3 13.2.5, 13.6.4, 13.7.3]', () =>
	{
		const text = generated('Os_Cfg.h');

		expect(text).toContain('#define Task_10ms 0u /* [ECUC_Os_00073] OsTask */\n#define Task_Bsw 1u /* [ECUC_Os_00073] OsTask */\n#define Task_Init 2u /* [ECUC_Os_00073] OsTask */');
		expect(text).toContain('#define OSDEFAULTAPPMODE 0u /* [ECUC_Os_00022] OsAppMode */');
		expect(text).toContain('#define OSMAXALLOWEDVALUE_SystemTimer 65535u /* [ECUC_Os_00027, OSEK OS 2.2.3 13.6.4] */');
		expect(text).toContain('#define RES_SCHEDULER 0u /* [ECUC_Os_00049] OsUseResScheduler */');
	});


	it('refuses multiple activations, STANDARD status and a HARDWARE counter without a whole-microsecond tick [ECUC_Os_00074, 00046, 00255]', () =>
	{
		expect(refusal(changed(value('OsTaskActivation'), '$12'))).toContain('OsTaskActivation = 2, but VanGoghTools\' Os runs basic tasks of conformance class BCC1');
		expect(refusal(changed(value('OsStatus'), '$1STANDARD'))).toContain('OsStatus = STANDARD');
		expect(refusal(changed(value('OsSecondsPerTick'), '$10.0000005'))).toContain('in whole microseconds');
	});


	it('refuses a relative alarm after 0 ticks [SWS_Os_00304] and a cycle the counter can\'t hold [OSEK OS 2.2.3 13.6.3.3]', () =>
	{
		expect(refusal(changed(value('OsAlarmAlarmTime'), '$10'))).toContain('[SWS_Os_00304]');
		expect(refusal(changed(value('OsAlarmCycleTime'), '$170000'))).toContain('OsAlarmCycleTime = 70000');

		const single = changed(value('OsAlarmCycleTime'), '$10');

		expect(single.issues).toEqual([]);
		expect(single.files.find((file) => file.name === 'Os_Cfg.c')?.text).toContain('{ 0u, 0u, OS_AUTOSTART_RELATIVE, 10u, 0u, 0x00000001u }');
	});
});


describe('generateConfig: EcuM_Callout_Stubs.c and the default application mode in EcuM_Cfg.h', () =>
{
	/*the example with one change in SensorEcu's configuration, generated for SensorEcu*/
	function changed(pattern: RegExp, replacement: string): ReturnType<typeof generateConfig>
	{
		return generateConfig(EXAMPLE.map((file) => ((file.name === 'SensorEcu_Bsw.arxml') ? { name: file.name, text: file.text.replace(pattern, replacement) } : file)), '/SensorEcu_Bsw', VERSION);
	}

	const refusal = (result: ReturnType<typeof generateConfig>): string =>
	{
		expect(result.files).toEqual([]);
		return result.issues.map((issue) => issue.message).join('\n');
	};

	const generated = (name: string): string => generateConfig(EXAMPLE, '/SensorEcu_Bsw', VERSION).files.find((file) => file.name === name)?.text ?? '';
	const ONE = '/SensorEcu_Bsw/EcuM/EcuMConfiguration/EcuMCommonConfiguration/EcuMDriverInitListOne';


	it('calls the init list items in INDEX order with NULL_PTR, and gives the startup task its body [SWS_EcuM_02905, 02907, 02559, 02806]', () =>
	{
		const text = generated('EcuM_Callout_Stubs.c');

		expect(text).toContain('void EcuM_AL_DriverInitZero(void)\n{\n\tDet_Init(NULL_PTR);\n}');
		expect(text).toContain('void EcuM_AL_DriverInitOne(void)\n{\n\tCan_Init(NULL_PTR);\n\tCanIf_Init(NULL_PTR);\n\tPduR_Init(NULL_PTR);\n\tCom_Init(NULL_PTR);\n}');
		expect(text).toContain('TASK(Task_Startup)\n{\n\tEcuM_StartupTwo();');
		expect(generated('EcuM_Cfg.h')).toContain('#define ECUM_DEFAULT_APP_MODE OSDEFAULTAPPMODE /* [SWS_EcuM_02411, ECUC_EcuM_00104] EcuMDefaultAppMode */');
	});


	it('follows INDEX, not the order in the file, and takes EcuMModuleService and VOID [ECUC_EcuM_00124, 00224]', () =>
	{
		const swapped = changed(/(<SHORT-NAME>Can<\/SHORT-NAME>\s*<INDEX>)0/, '$15');
		const service = changed(/(<SHORT-NAME>Com<\/SHORT-NAME>\s*<INDEX>3<\/INDEX>[\s\S]*?<VALUE>)NULL_PTR/, '$1VOID');

		expect(swapped.issues).toEqual([]);
		expect(swapped.files.find((file) => file.name === 'EcuM_Callout_Stubs.c')?.text).toContain('\tCom_Init(NULL_PTR);\n\tCan_Init(NULL_PTR);\n}');
		expect(service.files.find((file) => file.name === 'EcuM_Callout_Stubs.c')?.text).toContain('\tCom_Init();\n}');
	});


	it('refuses two items at one INDEX [TPS_ECUC_06067], POSTBUILD_PTR [ECUC_EcuM_00224] and a module of another package [ECUC_EcuM_00223]', () =>
	{
		expect(refusal(changed(/(<SHORT-NAME>CanIf<\/SHORT-NAME>\s*<INDEX>)1/, '$10'))).toContain(`${ONE}/CanIf has INDEX 0, the same as Can, so their initialization order is undefined [ECUC_EcuM_00110, TPS_ECUC_06067]`);
		expect(refusal(changed(/(<SHORT-NAME>Com<\/SHORT-NAME>\s*<INDEX>3<\/INDEX>[\s\S]*?<VALUE>)NULL_PTR/, '$1POSTBUILD_PTR'))).toContain('EcuMModuleParameter = POSTBUILD_PTR');
		expect(refusal(changed(/(<SHORT-NAME>Com<\/SHORT-NAME>\s*<INDEX>3<\/INDEX>[\s\S]*?<VALUE-REF DEST="ECUC-MODULE-CONFIGURATION-VALUES">)\/SensorEcu_Bsw\/Com/, '$1/DashboardEcu_Bsw/Com'))).toContain('EcuMModuleRef /DashboardEcu_Bsw/Com isn\'t a module configuration of this package, so there\'s no module to initialize');
	});
});


describe('generateConfig: the vehicle-speed example (golden files)', () =>
{
	it.each(['SensorEcu', 'DashboardEcu'])('%s: exactly the committed headers in bsw/, one per module plus ComStack_Cfg.h, Det_Externals.h, SchM_Com.h, the Can, CanIf, PduR, Com and Os tables and EcuM\'s callouts', (ecu) =>
	{
		const result = generateConfig(EXAMPLE, `/${ecu}_Bsw`, VERSION);
		const golden = readdirSync(new URL(`bsw/${ecu}/`, EXAMPLE_URL)).sort();

		expect(result.issues).toEqual([]);
		const names = ['CanIf_Cfg.c', 'CanIf_Cfg.h', 'Can_Cfg.c', 'Can_Cfg.h', 'ComStack_Cfg.h', 'Com_Cfg.c', 'Com_Cfg.h', 'Det_Cfg.h', 'Det_Externals.h', 'EcuC_Cfg.h', 'EcuM_Callout_Stubs.c', 'EcuM_Cfg.h', 'Os_Cfg.c', 'Os_Cfg.h', 'PduR_Cfg.c', 'PduR_Cfg.h', 'Rte_Cfg.h', 'SchM_Com.h'];

		expect(result.files.map((file) => file.name)).toEqual(names);
		expect(golden).toEqual(names);

		for (const file of result.files)
		{
			expect(file.text, file.name).toBe(readFileSync(new URL(`bsw/${ecu}/${file.name}`, EXAMPLE_URL), 'utf8'));
		}
	});


	it('gives byte-identical files on every run (rule 11)', () =>
	{
		expect(generateConfig(EXAMPLE, '/SensorEcu_Bsw', VERSION)).toEqual(generateConfig(EXAMPLE, '/SensorEcu_Bsw', VERSION));
	});
});
