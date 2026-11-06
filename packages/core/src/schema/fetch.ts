/***************************************************************************************************
 * @file:           fetch.ts
 * @brief:          Downloads the official AUTOSAR schema once, checks its hashes and keeps it in a local cache
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:02 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { unzipSync } from 'fflate';


/******************* Types *******************/

/** Where a schema comes from and what its files must hash to */
export interface SchemaSource
{
	release: string;
	url: string;
	zipSha256: string;

	/*the schema file B2 validates against*/
	mainXsd: string;

	/*every file we keep from the zip, name -> SHA-256, nothing unlisted gets extracted*/
	files: Readonly<Record<string, string>>;
}


export interface FetchSchemaOptions
{
	/*the final cache folder, e.g. schemaCacheDir(...)*/
	dir: string;
	source?: SchemaSource;

	/*how to download, injectable so tests never touch the network*/
	download?: (url: string) => Promise<Uint8Array>;

	/*a zip the user downloaded by hand, skips the download*/
	fromZip?: string;
}


/******************* Constants *******************/

/*the AUTOSAR Classic R22-11 XML schema, hashes taken from the official download on 06-11-2026*/
export const R22_11_SCHEMA: SchemaSource = {
	release: 'R22-11',
	url: 'https://www.autosar.org/fileadmin/standards/R22-11/FO/AUTOSAR_MMOD_XMLSchema.zip',
	zipSha256: '24641076354d973c13c43f947ed25a8c09aa84e8a41f0036e88087c4bd2acae7',
	mainXsd: 'AUTOSAR_00051.xsd',
	files: {
		'AUTOSAR_00051.xsd': '3317a4cf161869c000be489e30746ecab368ef8793adfe0e2af33723a0f5351b',
		'xml.xsd': '70a3c67959f9ad2333016328716101bf8b476e682f29830cc9ee8da63dca7cc2',
		'_disclaimer.txt': '6dd58abb6e01aebfe4c77fe0bf50fc44e2de38d281f7293b78460aea6738a5c6',
	},
};


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to pick the per-user cache folder for the schema
 * 	Parameters:                 - env: the environment variables (process.env)
 * 								- platform: process.platform
 * 								- home: the user's home folder (os.homedir())
 * 	Returns:                    - string: <cache>/schema/<release>
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, it only computes the path
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function schemaCacheDir(env: Readonly<Record<string, string | undefined>>, platform: string, home: string, release = R22_11_SCHEMA.release): string
{
	/*Windows paths need backslashes even when we compute them on Linux (tests)*/
	const path = (platform === 'win32') ? win32 : posix;
	let base: string;

	if (env['VGT_CACHE_DIR'])
	{
		base = env['VGT_CACHE_DIR'];
	}

	else if (platform === 'win32')
	{
		base = path.join(env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local'), 'VanGoghTools');
	}

	else if (platform === 'darwin')
	{
		base = path.join(home, 'Library', 'Caches', 'VanGoghTools');
	}

	else
	{
		base = path.join(env['XDG_CACHE_HOME'] ?? path.join(home, '.cache'), 'vangoghtools');
	}

	return path.join(base, 'schema', release);
}


/**
 * 	Description:                This Function is used to find a verified cached schema
 * 	Parameters:                 - dir: the cache folder
 * 								- source: which schema (default R22-11)
 * 	Returns:                    - string | undefined: path of the main XSD, undefined if missing or modified
 * 	Preconditions:              - None
 * 	Side effects:               Reads the cached files
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function findSchema(dir: string, source: SchemaSource = R22_11_SCHEMA): string | undefined
{
	for (const [name, expected] of Object.entries(source.files))
	{
		const full = joinNative(dir, name);

		/*a hand-edited or half-deleted cache isn't trusted, it gets fetched again*/
		if (!existsSync(full) || (sha256(readFileSync(full)) !== expected))
		{
			return undefined;
		}
	}

	return joinNative(dir, source.mainXsd);
}


/**
 * 	Description:                This Function is used to download (or take a local zip), verify and cache the schema
 * 	Parameters:                 - options: target folder, source, download function or a local zip
 * 	Returns:                    - Promise of { dir, xsdPath, alreadyCached }
 * 	Preconditions:              - None
 * 	Side effects:               Network access (unless fromZip or already cached), writes the cache folder
 * 	Post Conditions:            Either the whole verified cache exists, or nothing was written
 * 	Synch/Asynch:               Asynch.
 * 	Throws:                     Error with an explanation when downloading or verifying fails
 */
export async function fetchSchema(options: FetchSchemaOptions): Promise<{ dir: string; xsdPath: string; alreadyCached: boolean }>
{
	const source = options.source ?? R22_11_SCHEMA;
	const { dir } = options;
	const cached = findSchema(dir, source);

	if (cached !== undefined)
	{
		return { dir, xsdPath: cached, alreadyCached: true };
	}

	const zip = (options.fromZip !== undefined) ? readLocalZip(options.fromZip) : await download(source, options.download ?? httpDownload);
	const files = verify(zip, source, options.fromZip ?? source.url);

	/*everything checked in memory, now write to a temp folder next to the target and swap it in*/
	const parent = joinNative(dir, '..');
	const temp = `${dir}.tmp-${process.pid}-${Date.now()}`;

	mkdirSync(parent, { recursive: true });

	try
	{
		mkdirSync(temp);

		for (const [name, bytes] of files)
		{
			writeFileSync(joinNative(temp, name), bytes);
		}

		rmSync(dir, { recursive: true, force: true });
		renameSync(temp, dir);
	}

	finally
	{
		rmSync(temp, { recursive: true, force: true });
	}

	return { dir, xsdPath: joinNative(dir, source.mainXsd), alreadyCached: false };
}


/******************* Helpers *******************/

function sha256(bytes: Uint8Array): string
{
	return createHash('sha256').update(bytes).digest('hex');
}


/*joins with the separator of the platform we're actually running on*/
function joinNative(...parts: string[]): string
{
	return ((process.platform === 'win32') ? win32 : posix).join(...parts);
}


/*a zip the user downloaded by hand, with a message that says what to check*/
function readLocalZip(path: string): Uint8Array
{
	try
	{
		return readFileSync(path);
	}

	catch (error)
	{
		const reason = (error instanceof Error) ? error.message : String(error);

		throw new Error(`can't read ${path} (${reason}). Check the path to the zip you downloaded from autosar.org.`, { cause: error });
	}
}


/*the default downloader, Node's built-in fetch*/
async function httpDownload(url: string): Promise<Uint8Array>
{
	const response = await fetch(url);

	if (!response.ok)
	{
		throw new Error(`HTTP ${response.status} ${response.statusText}`);
	}

	return new Uint8Array(await response.arrayBuffer());
}


/*wraps any download failure in a message that tells the user what to do next*/
async function download(source: SchemaSource, downloader: (url: string) => Promise<Uint8Array>): Promise<Uint8Array>
{
	try
	{
		return await downloader(source.url);
	}

	catch (error)
	{
		/*fetch hides the real reason (DNS, refused, timeout) in error.cause*/
		const cause = (error instanceof Error) && (error.cause instanceof Error) ? ` - ${error.cause.message}` : '';
		const reason = (error instanceof Error) ? error.message : String(error);

		throw new Error(`couldn't download the ${source.release} schema from ${source.url} (${reason}${cause}). Check your internet connection or proxy. You can also download the zip in a browser and run: vgt schema fetch --from <downloaded.zip>`, { cause: error });
	}
}


/**
 * 	Description:                This Function is used to check the zip and every wanted file against the pinned hashes
 * 	Parameters:                 - zip: the zip bytes
 * 								- source: the expected hashes
 * 								- origin: URL or file path, for messages
 * 	Returns:                    - [name, bytes][]: the wanted files, verified
 * 	Preconditions:              - None
 * 	Side effects:               No side effects, all in memory
 * 	Post Conditions:            Nothing unverified is returned
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error naming the hash or file that didn't match
 */
function verify(zip: Uint8Array, source: SchemaSource, origin: string): [string, Uint8Array][]
{
	const zipHash = sha256(zip);

	/*check the whole zip before unpacking anything from it*/
	if (zipHash !== source.zipSha256)
	{
		throw new Error(`the file from ${origin} doesn't match: its SHA-256 is ${zipHash}, but the ${source.release} schema zip is ${source.zipSha256}. The download may be corrupted or intercepted, or AUTOSAR republished the file. Nothing was written to the cache.`);
	}

	const wanted = new Set(Object.keys(source.files));
	const unzipped = unzipSync(zip, { filter: (entry) => wanted.has(entry.name) });

	return Object.entries(source.files).map(([name, expected]): [string, Uint8Array] =>
	{
		const bytes = unzipped[name];

		if (bytes === undefined)
		{
			throw new Error(`the ${source.release} schema zip doesn't contain ${name}. Nothing was written to the cache.`);
		}

		const actual = sha256(bytes);

		if (actual !== expected)
		{
			throw new Error(`${name} in the ${source.release} schema zip has SHA-256 ${actual}, expected ${expected}. Nothing was written to the cache.`);
		}

		return [name, bytes];
	});
}
