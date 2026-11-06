/***************************************************************************************************
 * @file:           check-headers.mjs
 * @brief:          Fails the build if a source file is missing the project header or SPDX line
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     02:31 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';


/******************* Constants *******************/

const SOURCE_EXTENSIONS = /\.(ts|js|mjs|cjs|py)$/;

/*the header has to sit at the very top, so we only look at the first lines*/
const HEADER_LINES = 12;

const REQUIRED_FIELDS = ['@file:', '@brief:', '@author:', '@version:', '@date:', 'Last Update:', 'SPDX-License-Identifier: Apache-2.0'];


/******************* Main *******************/

/*tracked files plus new ones that aren't ignored yet, so a fresh file can't sneak past*/
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
	.split('\n')
	.filter((file) => SOURCE_EXTENSIONS.test(file));

const problems = [];

for (const file of files)
{
	const top = readFileSync(file, 'utf8').split('\n').slice(0, HEADER_LINES).join('\n');
	const missing = REQUIRED_FIELDS.filter((field) => !top.includes(field));

	if (missing.length > 0)
	{
		problems.push(`${file}: missing ${missing.join(', ')}`);
	}
}

if (problems.length > 0)
{
	console.error('Every source file needs the project header (see CONTRIBUTING.md, "Coding style") followed by the SPDX line.\n');
	console.error(problems.join('\n'));
	process.exitCode = 1;
}

else
{
	console.log(`Headers OK (${files.length} files checked)`);
}
