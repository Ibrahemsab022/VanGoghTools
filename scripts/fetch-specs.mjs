/***************************************************************************************************
 * @file:           fetch-specs.mjs
 * @brief:          Downloads the R22-11 SWS PDFs the ECUC ID test checks against (dev tooling, not shipped)
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           11-11-2026
 * Last Update:     08:18 PM, Wednesday, November 11, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { schemaCacheDir } from '../packages/core/dist/index.js';


/******************* Constants *******************/

/*the documents and their pinned hashes, the ID test reads the same file*/
const SPECS = JSON.parse(readFileSync(new URL('./specs-R22-11.json', import.meta.url), 'utf8'));

/*the PDFs sit next to the cached schema: <cache>/specs/<release>, never in the repo (AUTOSAR's license)*/
const DIR = join(dirname(dirname(schemaCacheDir(process.env, process.platform, homedir()))), 'specs', SPECS.release);


/******************* Functions *******************/

/**
 * 	Description:                This Function is used to compute a file's SHA-256 as hex
 * 	Parameters:                 - bytes: the file content
 * 	Returns:                    - string: the hash, lower-case hex
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
function sha256(bytes)
{
	return createHash('sha256').update(bytes).digest('hex');
}


/**
 * 	Description:                This Function is used to download every missing or modified PDF and check its hash
 * 	Parameters:                 - None
 * 	Returns:                    - Promise<void>
 * 	Preconditions:              - Network access to autosar.org (only for files not cached yet)
 * 	Side effects:               Writes the PDFs into DIR, each one atomically (temp file, then rename)
 * 	Post Conditions:            Every file in DIR matches its pinned hash, or the script exits with 1
 * 	Synch/Asynch:               Asynch.
 */
async function main()
{
	mkdirSync(DIR, { recursive: true });

	for (const doc of SPECS.documents)
	{
		const path = join(DIR, doc.file);

		/*a cached file only counts when its bytes are still the pinned ones*/
		if (existsSync(path) && (sha256(readFileSync(path)) === doc.sha256))
		{
			console.log(`${doc.file}: already cached`);
			continue;
		}

		const response = await fetch(SPECS.baseUrl + doc.file);
		const bytes = Buffer.from(await response.arrayBuffer());
		const actual = sha256(bytes);

		if (!response.ok || (actual !== doc.sha256))
		{
			console.error(`${doc.file}: HTTP ${response.status}, SHA-256 ${actual}, expected ${doc.sha256}. Nothing written; if AUTOSAR republished the document, the pin in scripts/specs-R22-11.json needs a review.`);
			process.exit(1);
		}

		writeFileSync(`${path}.tmp`, bytes);
		renameSync(`${path}.tmp`, path);
		console.log(`${doc.file}: downloaded and verified`);
	}

	console.log(`Specs ready in ${DIR}`);
}


await main();
