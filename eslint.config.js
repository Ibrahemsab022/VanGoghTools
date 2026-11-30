/***************************************************************************************************
 * @file:           eslint.config.js
 * @brief:          Lint rules: strict TypeScript plus the project's style (Allman braces, tabs)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     01:04 PM, Monday, November 30, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import stylistic from '@stylistic/eslint-plugin';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';


/******************* Config *******************/

export default defineConfig(
	{ ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**', '**/.vscode-test/**'] },

	tseslint.configs.strict,

	/*the style rules, these are what make the code look like ours*/
	{
		plugins: { '@stylistic': stylistic },
		rules:
		{
			'@stylistic/brace-style': ['error', 'allman', { allowSingleLine: true }],
			'@stylistic/indent': ['error', 'tab', { SwitchCase: 1 }],
			'@stylistic/semi': ['error', 'always'],
			'@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
			'@stylistic/no-trailing-spaces': 'error',
			'@stylistic/eol-last': 'error',
		},
	},
);
