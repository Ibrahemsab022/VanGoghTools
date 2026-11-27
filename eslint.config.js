/***************************************************************************************************
 * @file:           eslint.config.js
 * @brief:          Lint rules: strict TypeScript plus the project's style (Allman braces, tabs)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     06:08 PM, Friday, November 27, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import stylistic from '@stylistic/eslint-plugin';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';


/******************* Config *******************/

export default defineConfig(
	{ ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**'] },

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

	/*a .cts file is CommonJS, and with verbatimModuleSyntax "import x = require()" is the only way it can import*/
	{
		files: ['**/*.cts'],
		rules: { '@typescript-eslint/no-require-imports': 'off' },
	},
);
