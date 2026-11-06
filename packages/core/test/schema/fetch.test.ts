/***************************************************************************************************
 * @file:           fetch.test.ts
 * @brief:          Tests for fetching and caching the AUTOSAR schema, no network: downloads are faked
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:03 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';

import { fetchSchema, findSchema, R22_11_SCHEMA, schemaCacheDir } from '../../src/schema/fetch.js';
import type { SchemaSource } from '../../src/schema/fetch.js';


/******************* Helpers *******************/

const FILES: Record<string, Uint8Array> = {
	'TEST_SCHEMA.xsd': strToU8('<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema"/>'),
	'xml.xsd': strToU8('<xsd:schema/>'),
	'_disclaimer.txt': strToU8('test disclaimer'),
};

const ZIP = zipSync({ ...FILES, 'unwanted.txt': strToU8('not extracted') });


function sha256(bytes: Uint8Array): string
{
	return createHash('sha256').update(bytes).digest('hex');
}


/*a source whose hashes match the test zip above, like R22_11_SCHEMA matches the real one*/
const SOURCE: SchemaSource = {
	release: 'TEST',
	url: 'https://example.invalid/schema.zip',
	zipSha256: sha256(ZIP),
	mainXsd: 'TEST_SCHEMA.xsd',
	files: Object.fromEntries(Object.entries(FILES).map(([name, bytes]) => [name, sha256(bytes)])),
};


const tempDirs: string[] = [];

/*a fresh cache location per test, cleaned up afterwards*/
function freshDir(): string
{
	const base = mkdtempSync(join(tmpdir(), 'vgt-schema-'));
	tempDirs.push(base);

	return join(base, 'schema', 'TEST');
}


/*counts calls so tests can prove a download did or didn't happen*/
function fakeDownload(bytes: Uint8Array): { calls: string[]; download: (url: string) => Promise<Uint8Array> }
{
	const calls: string[] = [];

	return { calls, download: (url) => { calls.push(url); return Promise.resolve(bytes); } };
}


afterEach(() =>
{
	for (const dir of tempDirs.splice(0))
	{
		rmSync(dir, { recursive: true, force: true });
	}
});


/******************* Pinned source *******************/

describe('R22_11_SCHEMA', () =>
{
	it('pins the official R22-11 download and every file we keep', () =>
	{
		expect(R22_11_SCHEMA.url).toBe('https://www.autosar.org/fileadmin/standards/R22-11/FO/AUTOSAR_MMOD_XMLSchema.zip');
		expect(R22_11_SCHEMA.zipSha256).toBe('24641076354d973c13c43f947ed25a8c09aa84e8a41f0036e88087c4bd2acae7');
		expect(R22_11_SCHEMA.mainXsd).toBe('AUTOSAR_00051.xsd');
		expect(Object.keys(R22_11_SCHEMA.files).sort()).toEqual(['AUTOSAR_00051.xsd', '_disclaimer.txt', 'xml.xsd']);
	});
});


/******************* Fetching *******************/

describe('fetchSchema', () =>
{
	it('downloads, verifies and caches the wanted files only', async () =>
	{
		const dir = freshDir();
		const { calls, download } = fakeDownload(ZIP);

		const result = await fetchSchema({ dir, source: SOURCE, download });

		expect(result).toEqual({ dir, xsdPath: join(dir, 'TEST_SCHEMA.xsd'), alreadyCached: false });
		expect(calls).toEqual([SOURCE.url]);
		expect(readdirSync(dir).sort()).toEqual(['TEST_SCHEMA.xsd', '_disclaimer.txt', 'xml.xsd']);
		expect(findSchema(dir, SOURCE)).toBe(join(dir, 'TEST_SCHEMA.xsd'));
	});


	it('doesn\'t download again when a verified copy is cached', async () =>
	{
		const dir = freshDir();
		await fetchSchema({ dir, source: SOURCE, download: fakeDownload(ZIP).download });

		const second = fakeDownload(ZIP);
		const result = await fetchSchema({ dir, source: SOURCE, download: second.download });

		expect(result.alreadyCached).toBe(true);
		expect(second.calls).toEqual([]);
	});


	it('re-fetches when the cached copy was modified instead of trusting it', async () =>
	{
		const dir = freshDir();
		await fetchSchema({ dir, source: SOURCE, download: fakeDownload(ZIP).download });
		writeFileSync(join(dir, 'TEST_SCHEMA.xsd'), 'tampered');

		expect(findSchema(dir, SOURCE)).toBeUndefined();

		const result = await fetchSchema({ dir, source: SOURCE, download: fakeDownload(ZIP).download });

		expect(result.alreadyCached).toBe(false);
		expect(readFileSync(join(dir, 'TEST_SCHEMA.xsd'))).toEqual(Buffer.from(FILES['TEST_SCHEMA.xsd'] ?? []));
	});


	it('rejects a zip with the wrong hash and writes nothing', async () =>
	{
		const dir = freshDir();
		const other = zipSync({ 'TEST_SCHEMA.xsd': strToU8('something else') });

		await expect(fetchSchema({ dir, source: SOURCE, download: fakeDownload(other).download }))
			.rejects.toThrow(`SHA-256 is ${sha256(other)}`);
		/*everything is checked in memory first, so not even the parent folder (or a temp folder in it) exists*/
		expect(existsSync(join(dir, '..'))).toBe(false);
	});


	it('rejects a zip that is missing one of the files', async () =>
	{
		const dir = freshDir();
		const partial = zipSync({ 'TEST_SCHEMA.xsd': FILES['TEST_SCHEMA.xsd'] ?? new Uint8Array() });

		await expect(fetchSchema({ dir, source: { ...SOURCE, zipSha256: sha256(partial) }, download: fakeDownload(partial).download }))
			.rejects.toThrow('xml.xsd');
		expect(existsSync(dir)).toBe(false);
	});


	it('rejects a file whose hash doesn\'t match after unzipping', async () =>
	{
		const dir = freshDir();
		const source = { ...SOURCE, files: { ...SOURCE.files, 'xml.xsd': '0'.repeat(64) } };

		await expect(fetchSchema({ dir, source, download: fakeDownload(ZIP).download })).rejects.toThrow('xml.xsd');
		expect(existsSync(dir)).toBe(false);
	});


	it('explains a network failure and points at --from', async () =>
	{
		const dir = freshDir();
		const download = (): Promise<Uint8Array> => Promise.reject(new Error('getaddrinfo ENOTFOUND www.autosar.org'));

		await expect(fetchSchema({ dir, source: SOURCE, download })).rejects.toThrow(/ENOTFOUND[\s\S]*--from/);
		expect(existsSync(dir)).toBe(false);
	});


	it('accepts a zip the user downloaded by hand (--from), with the same checks', async () =>
	{
		const dir = freshDir();
		const zipPath = join(dir, '..', '..', 'manual.zip');
		writeFileSync(zipPath, ZIP);

		const result = await fetchSchema({ dir, source: SOURCE, fromZip: zipPath });

		expect(result.alreadyCached).toBe(false);
		expect(findSchema(dir, SOURCE)).toBe(join(dir, 'TEST_SCHEMA.xsd'));
	});


	it('explains a --from file that can\'t be read', async () =>
	{
		const dir = freshDir();

		await expect(fetchSchema({ dir, source: SOURCE, fromZip: join(dir, 'nope.zip') })).rejects.toThrow(/can't read .*nope\.zip[\s\S]*Check the path/);
		expect(existsSync(dir)).toBe(false);
	});
});


/******************* Cache location *******************/

describe('schemaCacheDir', () =>
{
	it('uses VGT_CACHE_DIR when set, on any platform', () =>
	{
		expect(schemaCacheDir({ VGT_CACHE_DIR: '/tmp/vgt' }, 'linux', '/home/u')).toBe('/tmp/vgt/schema/R22-11');
	});


	it('uses %LOCALAPPDATA% on Windows', () =>
	{
		expect(schemaCacheDir({ LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'win32', 'C:\\Users\\u'))
			.toBe('C:\\Users\\u\\AppData\\Local\\VanGoghTools\\schema\\R22-11');
	});


	it('uses ~/Library/Caches on macOS', () =>
	{
		expect(schemaCacheDir({}, 'darwin', '/Users/u')).toBe('/Users/u/Library/Caches/VanGoghTools/schema/R22-11');
	});


	it('uses XDG_CACHE_HOME or ~/.cache on Linux', () =>
	{
		expect(schemaCacheDir({ XDG_CACHE_HOME: '/xdg' }, 'linux', '/home/u')).toBe('/xdg/vangoghtools/schema/R22-11');
		expect(schemaCacheDir({}, 'linux', '/home/u')).toBe('/home/u/.cache/vangoghtools/schema/R22-11');
	});
});
