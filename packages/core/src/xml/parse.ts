/***************************************************************************************************
 * @file:           parse.ts
 * @brief:          Lossless XML parser for ARXML, keeps the raw text of every node for byte-identical saves
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           06-11-2026
 * Last Update:     07:22 PM, Friday, November 6, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import type { XmlAttribute, XmlCData, XmlComment, XmlDocument, XmlElement, XmlNode, XmlProcessingInstruction, XmlText } from './types.js';


/******************* Constants *******************/

/*good enough for XML 1.0 names (2.3), ARXML only ever uses plain ASCII tag names anyway*/
const NAME_PATTERN = /^[A-Za-z_:\u0080-￿][A-Za-z0-9._:\-\u0080-￿]*$/;

/*the only five named entities XML knows without a DTD (4.6)*/
const PREDEFINED_ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', apos: '\'', quot: '"' };

const CHAR_TAB = 0x09;
const CHAR_LF = 0x0A;
const CHAR_CR = 0x0D;
const CHAR_SPACE = 0x20;
const CHAR_BOM = 0xFEFF;

/*shared by every element without attributes, frozen so it can't be pushed to by mistake*/
const NO_ATTRIBUTES = Object.freeze([]) as unknown as XmlAttribute[];

/*strings up to this length get deduplicated while parsing (tag names, short tags, indentation)*/
const MAX_INTERNED_LENGTH = 64;


/******************* Error *******************/

/** Thrown for anything that isn't well-formed XML (or breaks an ARXML encoding rule), with line/column */
export class XmlParseError extends Error
{
	readonly line: number;
	readonly column: number;

	/*the explanation without the 'Line x, col y:' prefix, for callers that print the location themselves*/
	readonly reason: string;

	constructor(line: number, column: number, reason: string)
	{
		super(`Line ${line}, col ${column}: ${reason}`);
		this.name = 'XmlParseError';
		this.line = line;
		this.column = column;
		this.reason = reason;
	}
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to parse an XML/ARXML document into a lossless tree
 * 	Parameters:                 - src: the whole file content as a string (read as UTF-8)
 * 	Returns:                    - XmlDocument: prolog, root element and epilog, every node with its raw text
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            serializeXml() on the result gives back exactly src
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     XmlParseError when the input isn't well-formed
 */
export function parseXml(src: string): XmlDocument
{
	return new Parser(src).parseDocument();
}


/**
 * 	Description:                This Function is used to turn a string offset into a 1-based line and column
 * 	Parameters:                 - src: the file content
 * 								- offset: a position in src, e.g. XmlElement.offset
 * 	Returns:                    - { line, column }
 * 	Preconditions:              - offset is inside src (or at its end)
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 */
export function lineColumnOf(src: string, offset: number): { line: number; column: number }
{
	let line = 1;
	let lineStart = 0;

	/*count the newlines before offset, only used when reporting problems so it can afford a scan*/
	for (let i = src.indexOf('\n'); (i !== -1) && (i < offset); i = src.indexOf('\n', i + 1))
	{
		line++;
		lineStart = i + 1;
	}

	return { line, column: offset - lineStart + 1 };
}


/******************* Helpers *******************/

/*XML whitespace is only these four (2.3), not everything String.trim() eats*/
function isXmlSpace(code: number): boolean
{
	return (code === CHAR_SPACE) || (code === CHAR_TAB) || (code === CHAR_LF) || (code === CHAR_CR);
}


/*legal XML 1.0 characters (2.2), used to check numeric references*/
function isXmlChar(code: number): boolean
{
	return (code === CHAR_TAB) || (code === CHAR_LF) || (code === CHAR_CR)
		|| ((code >= 0x20) && (code <= 0xD7FF))
		|| ((code >= 0xE000) && (code <= 0xFFFD))
		|| ((code >= 0x10000) && (code <= 0x10FFFF));
}


/*CRLF and lone CR both become LF in values (2.11), raw keeps the original*/
function normalizeNewlines(text: string): string
{
	return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text;
}


/******************* Parser *******************/

/*one-shot scanner, walks the string once with indexOf, no per-character regex*/
class Parser
{
	private readonly src: string;
	private pos = 0;

	/*ARXML repeats the same short strings a lot ('<SHORT-NAME>', indentation, tag names), keep one copy of each*/
	private readonly strings = new Map<string, string>();

	/*same idea for whole whitespace text nodes, frozen so nobody can change one shared copy by accident*/
	private readonly spaces = new Map<string, XmlText>();

	constructor(src: string)
	{
		this.src = src;
	}


	/**
	 * 	Description:                This Function is used to parse the whole document: BOM, prolog, root, epilog
	 * 	Parameters:                 - None
	 * 	Returns:                    - XmlDocument
	 * 	Preconditions:              - Called once, on a fresh Parser
	 * 	Side effects:               Moves the scan position to the end of the input
	 * 	Post Conditions:            The whole input was consumed
	 * 	Synch/Asynch:               Synch.
	 */
	parseDocument(): XmlDocument
	{
		const bom = this.src.charCodeAt(0) === CHAR_BOM;

		if (bom)
		{
			this.pos = 1;
		}

		const prolog = this.parseMisc('prolog');

		if (this.pos >= this.src.length)
		{
			this.fail(this.pos, 'no root element found. An ARXML file needs exactly one root element, normally <AUTOSAR> (XML 1.0 §2.1).');
		}

		const root = this.parseRoot();
		const epilog = this.parseMisc('epilog');

		return { bom, prolog, root, epilog };
	}


	/**
	 * 	Description:                This Function is used to parse what may sit outside the root: whitespace, comments, PIs
	 * 	Parameters:                 - where: 'prolog' stops at the root's '<', 'epilog' runs to the end of the input
	 * 	Returns:                    - XmlNode[]: the nodes found, in order
	 * 	Preconditions:              - None
	 * 	Side effects:               Moves the scan position
	 * 	Post Conditions:            prolog: positioned at the root start tag, epilog: at the end of input
	 * 	Synch/Asynch:               Synch.
	 */
	private parseMisc(where: 'prolog' | 'epilog'): XmlNode[]
	{
		const nodes: XmlNode[] = [];
		const src = this.src;

		while (this.pos < src.length)
		{
			const start = this.pos;

			if (src.startsWith('<?', start))
			{
				const pi = this.parseProcessingInstruction();

				/*the <?xml ...?> declaration is only legal as the very first bytes (after a BOM)*/
				if (pi.target.toLowerCase() === 'xml')
				{
					if ((where !== 'prolog') || (nodes.length > 0))
					{
						this.fail(start, 'the XML declaration <?xml ...?> must be the very first thing in the file, nothing may come before it (XML 1.0 §2.8).');
					}

					this.checkDeclaration(pi.raw, start);
				}

				nodes.push(pi);
			}

			else if (src.startsWith('<!--', start))
			{
				nodes.push(this.parseComment());
			}

			else if (src.startsWith('<!', start))
			{
				this.failMarkup(start);
			}

			else if (src.charCodeAt(start) === 0x3C /* '<' */)
			{
				if (where === 'prolog')
				{
					break;
				}

				this.fail(start, 'found content after the root element was closed. An XML document has exactly one root element (XML 1.0 §2.1).');
			}

			else
			{
				/*only whitespace is allowed out here*/
				let end = src.indexOf('<', start);
				end = (end === -1) ? src.length : end;

				for (let i = start; i < end; i++)
				{
					if (!isXmlSpace(src.charCodeAt(i)))
					{
						const place = (where === 'prolog') ? 'before the root element' : 'after the root element';
						this.fail(i, `found text ${place}. Only whitespace, comments and processing instructions may sit outside the root (XML 1.0 §2.1).`);
					}
				}

				const raw = src.slice(start, end);
				const text = this.intern(raw);
				nodes.push({ kind: 'text', raw: text, value: normalizeNewlines(text) });
				this.pos = end;
			}
		}

		return nodes;
	}


	/**
	 * 	Description:                This Function is used to check the XML declaration against the ARXML rules
	 * 	Parameters:                 - raw: the declaration text, e.g. '<?xml version="1.0" encoding="UTF-8"?>'
	 * 								- offset: where it starts, for error positions
	 * 	Returns:                    - void
	 * 	Preconditions:              - raw is a complete <?xml ...?> processing instruction
	 * 	Side effects:               No side effects
	 * 	Post Conditions:            version is 1.0 and the encoding (if given) is UTF-8
	 * 	Synch/Asynch:               Synch.
	 */
	private checkDeclaration(raw: string, offset: number): void
	{
		const version = /\bversion\s*=\s*(["'])(.*?)\1/.exec(raw);
		const encoding = /\bencoding\s*=\s*(["'])(.*?)\1/.exec(raw);

		if (version === null)
		{
			this.fail(offset, 'the XML declaration needs a version, like <?xml version="1.0" encoding="UTF-8"?> (XML 1.0 §2.8).');
		}

		/*[TPS_ASR_00007] ARXML is XML 1.0, nothing else*/
		if (version[2] !== '1.0')
		{
			this.fail(offset, `XML version "${version[2] ?? ''}" isn't allowed. ARXML files must be XML 1.0 [TPS_ASR_00007].`);
		}

		/*[TPS_ASR_00004] UTF-8 only, the name itself is case-insensitive (XML 1.0 4.3.3)*/
		if ((encoding !== null) && (encoding[2]?.toUpperCase() !== 'UTF-8'))
		{
			this.fail(offset, `encoding "${encoding[2] ?? ''}" isn't allowed. ARXML files must be UTF-8, no other encodings [TPS_ASR_00004].`);
		}
	}


	/**
	 * 	Description:                This Function is used to parse the root element and everything inside it
	 * 	Parameters:                 - None
	 * 	Returns:                    - XmlElement: the root, with its whole subtree
	 * 	Preconditions:              - The scan position is at the root's '<'
	 * 	Side effects:               Moves the scan position
	 * 	Post Conditions:            Positioned right after the root's end tag
	 * 	Synch/Asynch:               Synch.
	 */
	private parseRoot(): XmlElement
	{
		const src = this.src;
		const rootTag = this.parseStartTag();

		if (rootTag.selfClosing)
		{
			return rootTag.element;
		}

		/*an explicit stack instead of recursion, so deep files can't blow the call stack*/
		const open: { element: XmlElement; offset: number }[] = [{ element: rootTag.element, offset: rootTag.offset }];

		for (;;)
		{
			const top = open.at(-1);

			if (top === undefined)
			{
				break;
			}

			const lt = src.indexOf('<', this.pos);

			if (lt === -1)
			{
				this.fail(top.offset, `<${top.element.name}> is never closed. Every start tag needs a matching end tag </${top.element.name}> (XML 1.0 §3).`);
			}

			/*whatever sits before the next '<' is character data*/
			if (lt > this.pos)
			{
				top.element.children.push(this.makeText(this.pos, lt));
				this.pos = lt;
			}

			if (src.startsWith('</', lt))
			{
				top.element.rawClose = this.parseEndTag(top.element);

				/*push() over-allocates, an exact-size copy saves a lot across hundreds of thousands of elements*/
				top.element.children = top.element.children.slice();
				open.pop();
			}

			else if (src.startsWith('<!--', lt))
			{
				top.element.children.push(this.parseComment());
			}

			else if (src.startsWith('<![CDATA[', lt))
			{
				top.element.children.push(this.parseCData());
			}

			else if (src.startsWith('<?', lt))
			{
				const pi = this.parseProcessingInstruction();

				if (pi.target.toLowerCase() === 'xml')
				{
					this.fail(lt, 'the XML declaration <?xml ...?> must be the very first thing in the file, it can\'t appear inside elements (XML 1.0 §2.8).');
				}

				top.element.children.push(pi);
			}

			else if (src.startsWith('<!', lt))
			{
				this.failMarkup(lt);
			}

			else
			{
				const child = this.parseStartTag();
				top.element.children.push(child.element);

				if (!child.selfClosing)
				{
					open.push({ element: child.element, offset: child.offset });
				}
			}
		}

		return rootTag.element;
	}


	/**
	 * 	Description:                This Function is used to parse a start tag (or self-closing tag) with its attributes
	 * 	Parameters:                 - None
	 * 	Returns:                    - the new element (children still empty), whether it self-closed, and its offset
	 * 	Preconditions:              - The scan position is at the tag's '<'
	 * 	Side effects:               Moves the scan position past the tag's '>'
	 * 	Post Conditions:            rawOpen holds the exact tag text
	 * 	Synch/Asynch:               Synch.
	 */
	private parseStartTag(): { element: XmlElement; selfClosing: boolean; offset: number }
	{
		const src = this.src;
		const offset = this.pos;

		/*the name runs until whitespace, '/' or '>'*/
		let i = offset + 1;

		while ((i < src.length) && !isXmlSpace(src.charCodeAt(i)) && (src[i] !== '/') && (src[i] !== '>'))
		{
			i++;
		}

		const name = this.intern(src.slice(offset + 1, i));
		this.checkName(name, offset + 1);

		let attributes: XmlAttribute[] = NO_ATTRIBUTES;
		let selfClosing = false;

		for (;;)
		{
			const spaceStart = i;

			while ((i < src.length) && isXmlSpace(src.charCodeAt(i)))
			{
				i++;
			}

			if (i >= src.length)
			{
				this.fail(offset, `the tag <${name}> is never finished, it needs a closing ">" (XML 1.0 §3.1).`);
			}

			if (src[i] === '>')
			{
				i++;
				break;
			}

			if (src.startsWith('/>', i))
			{
				i += 2;
				selfClosing = true;
				break;
			}

			if (i === spaceStart)
			{
				this.fail(i, `attributes of <${name}> must be separated by whitespace (XML 1.0 §3.1).`);
			}

			/*most elements have no attributes, they all share NO_ATTRIBUTES until one shows up*/
			attributes = [...attributes, this.parseAttribute(name, attributes, i, offset)];
			i = this.pos;
		}

		this.pos = i;

		const element: XmlElement = { kind: 'element', name, attributes, children: [], rawOpen: this.intern(src.slice(offset, i)), rawClose: null, offset };
		return { element, selfClosing, offset };
	}


	/**
	 * 	Description:                This Function is used to parse one name="value" pair inside a start tag
	 * 	Parameters:                 - tagName: the element name, for messages
	 * 								- existing: attributes parsed so far, to catch duplicates
	 * 								- start: where the attribute name starts
	 * 								- tagOffset: where the tag starts, for "never finished" errors
	 * 	Returns:                    - XmlAttribute: the name and the decoded, normalized value
	 * 	Preconditions:              - start points at the first character of the attribute name
	 * 	Side effects:               Sets the scan position right after the closing quote
	 * 	Post Conditions:            None
	 * 	Synch/Asynch:               Synch.
	 */
	private parseAttribute(tagName: string, existing: readonly XmlAttribute[], start: number, tagOffset: number): XmlAttribute
	{
		const src = this.src;
		let i = start;

		while ((i < src.length) && !isXmlSpace(src.charCodeAt(i)) && (src[i] !== '=') && (src[i] !== '>') && (src[i] !== '/'))
		{
			i++;
		}

		const name = src.slice(start, i);
		this.checkName(name, start);

		while ((i < src.length) && isXmlSpace(src.charCodeAt(i)))
		{
			i++;
		}

		if (src[i] !== '=')
		{
			this.fail(i, `attribute "${name}" on <${tagName}> needs a value, like ${name}="..." (XML 1.0 §3.1).`);
		}

		i++;

		while ((i < src.length) && isXmlSpace(src.charCodeAt(i)))
		{
			i++;
		}

		const quote = src[i];

		if ((quote !== '"') && (quote !== '\''))
		{
			this.fail(i, `the value of attribute "${name}" must be in quotes, like ${name}="..." (XML 1.0 §3.1).`);
		}

		const close = src.indexOf(quote, i + 1);

		if (close === -1)
		{
			this.fail(tagOffset, `the tag <${tagName}> is never finished, the value of "${name}" has no closing quote (XML 1.0 §3.1).`);
		}

		const raw = src.slice(i + 1, close);
		const lt = raw.indexOf('<');

		if (lt !== -1)
		{
			this.fail(i + 1 + lt, `"<" isn't allowed inside the value of attribute "${name}", write it as &lt; (XML 1.0 §3.1).`);
		}

		if (existing.some((attribute) => attribute.name === name))
		{
			this.fail(start, `attribute "${name}" appears twice on <${tagName}>. Each attribute may appear only once per element (XML 1.0 §3.1).`);
		}

		this.pos = close + 1;

		return { name, value: this.decode(raw, i + 1, 'attribute') };
	}


	/**
	 * 	Description:                This Function is used to parse an end tag and check it closes the right element
	 * 	Parameters:                 - element: the innermost open element, which this tag must close
	 * 	Returns:                    - string: the raw end tag, e.g. '</SHORT-NAME>'
	 * 	Preconditions:              - The scan position is at '</'
	 * 	Side effects:               Moves the scan position past the '>'
	 * 	Post Conditions:            None
	 * 	Synch/Asynch:               Synch.
	 */
	private parseEndTag(element: XmlElement): string
	{
		const src = this.src;
		const start = this.pos;
		const gt = src.indexOf('>', start);

		if (gt === -1)
		{
			this.fail(start, `the end tag for <${element.name}> is never finished, it needs a closing ">" (XML 1.0 §3.1).`);
		}

		/*a name, then optional whitespace, nothing else*/
		const inner = src.slice(start + 2, gt);
		const name = inner.replace(/[ \t\r\n]+$/, '');

		if (name !== element.name)
		{
			this.fail(start, `closing tag </${name}> doesn't match the open <${element.name}>. XML elements must close in the reverse order they were opened (XML 1.0 §3, well-formedness).`);
		}

		this.pos = gt + 1;

		return this.intern(src.slice(start, gt + 1));
	}


	/*<!-- ... --> kept raw*/
	private parseComment(): XmlComment
	{
		const start = this.pos;
		const end = this.src.indexOf('-->', start + 4);

		if (end === -1)
		{
			this.fail(start, 'this comment is never closed with "-->" (XML 1.0 §2.5).');
		}

		this.pos = end + 3;

		return { kind: 'comment', raw: this.src.slice(start, this.pos) };
	}


	/*<![CDATA[ ... ]]>, the content is taken literally, no entities*/
	private parseCData(): XmlCData
	{
		const start = this.pos;
		const end = this.src.indexOf(']]>', start + 9);

		if (end === -1)
		{
			this.fail(start, 'this CDATA section is never closed with "]]>" (XML 1.0 §2.7).');
		}

		this.pos = end + 3;

		return { kind: 'cdata', raw: this.src.slice(start, this.pos), value: normalizeNewlines(this.src.slice(start + 9, end)) };
	}


	/*<?target ... ?> kept raw, we only pull out the target name*/
	private parseProcessingInstruction(): XmlProcessingInstruction
	{
		const src = this.src;
		const start = this.pos;
		const end = src.indexOf('?>', start + 2);

		if (end === -1)
		{
			this.fail(start, 'this processing instruction is never closed with "?>" (XML 1.0 §2.6).');
		}

		let i = start + 2;

		while ((i < end) && !isXmlSpace(src.charCodeAt(i)))
		{
			i++;
		}

		const target = src.slice(start + 2, i);
		this.checkName(target, start + 2);
		this.pos = end + 2;

		return { kind: 'pi', target, raw: src.slice(start, this.pos) };
	}


	/*character data between tags*/
	private makeText(start: number, end: number): XmlText
	{
		const raw = this.intern(this.src.slice(start, end));

		/*indentation is the most common text in ARXML, it never needs decoding and is shared*/
		if (/^[ \t\n]*$/.test(raw))
		{
			let shared = this.spaces.get(raw);

			if (shared === undefined)
			{
				shared = Object.freeze<XmlText>({ kind: 'text', raw, value: raw });
				this.spaces.set(raw, shared);
			}

			return shared;
		}

		return { kind: 'text', raw, value: this.decode(raw, start, 'text') };
	}


	/**
	 * 	Description:                This Function is used to decode entity/character references and normalize whitespace
	 * 	Parameters:                 - raw: the text as written in the file
	 * 								- offset: where raw starts in the file, for error positions
	 * 								- mode: 'text' normalizes newlines, 'attribute' also turns tabs/newlines into spaces (3.3.3)
	 * 	Returns:                    - string: the decoded value
	 * 	Preconditions:              - raw contains no '<'
	 * 	Side effects:               No side effects
	 * 	Post Conditions:            None
	 * 	Synch/Asynch:               Synch.
	 */
	private decode(raw: string, offset: number, mode: 'text' | 'attribute'): string
	{
		/*fast path, most ARXML text has nothing to decode*/
		if (!raw.includes('&') && !raw.includes('\r') && ((mode === 'text') || !/[\t\n]/.test(raw)))
		{
			return raw;
		}

		/*literal pieces get normalized, references don't, so &#13; and &#10; survive as real CR/LF*/
		const literal = (piece: string): string =>
		{
			const normalized = normalizeNewlines(piece);
			return (mode === 'attribute') ? normalized.replace(/[\t\n]/g, ' ') : normalized;
		};

		let out = '';
		let last = 0;
		let amp = raw.indexOf('&');

		while (amp !== -1)
		{
			out += literal(raw.slice(last, amp));

			const semi = raw.indexOf(';', amp);
			const ref = (semi === -1) ? '' : raw.slice(amp + 1, semi);

			if (!/^#?[A-Za-z0-9]+$/.test(ref))
			{
				this.fail(offset + amp, 'a bare "&" isn\'t allowed, write it as &amp; (XML 1.0 §2.4).');
			}

			out += this.resolveReference(ref, offset + amp);
			last = semi + 1;
			amp = raw.indexOf('&', last);
		}

		return out + literal(raw.slice(last));
	}


	/*turns 'amp', '#169' or '#x20AC' into the character it stands for*/
	private resolveReference(ref: string, offset: number): string
	{
		if (ref.startsWith('#'))
		{
			const isHex = ref.startsWith('#x');
			const digits = ref.slice(isHex ? 2 : 1);
			const valid = isHex ? /^[0-9A-Fa-f]+$/.test(digits) : /^[0-9]+$/.test(digits);
			const code = valid ? Number.parseInt(digits, isHex ? 16 : 10) : Number.NaN;

			if (!isXmlChar(code))
			{
				this.fail(offset, `&${ref}; isn't a valid character reference. Use &#<decimal>; or &#x<hex>; with a legal character code (XML 1.0 §4.1).`);
			}

			return String.fromCodePoint(code);
		}

		const value = PREDEFINED_ENTITIES[ref];

		if (value === undefined)
		{
			this.fail(offset, `unknown entity &${ref};. XML only predefines &lt; &gt; &amp; &apos; &quot; (XML 1.0 §4.6), anything else must be a numeric reference like &#169;.`);
		}

		return value;
	}


	/*names of elements, attributes and PI targets*/
	private checkName(name: string, offset: number): void
	{
		if (!NAME_PATTERN.test(name))
		{
			this.fail(offset, `"${name}" isn't a valid XML name. Names start with a letter, "_" or ":" and continue with letters, digits, ".", "-", "_" or ":" (XML 1.0 §2.3).`);
		}
	}


	/*'<!' that isn't a comment or CDATA, the usual suspect is DOCTYPE*/
	private failMarkup(offset: number): never
	{
		if (this.src.startsWith('<!DOCTYPE', offset))
		{
			this.fail(offset, 'DOCTYPE declarations aren\'t allowed in ARXML. AUTOSAR files are validated by XML Schema, not DTDs, and refusing them also blocks entity-expansion attacks.');
		}

		this.fail(offset, 'unexpected markup "<!". Only comments <!-- --> and CDATA sections <![CDATA[ ]]> start with "<!" here (XML 1.0 §2.5, §2.7).');
	}


	/*one shared copy per distinct short string, long strings are rarely repeated so they're left alone*/
	private intern(text: string): string
	{
		if (text.length > MAX_INTERNED_LENGTH)
		{
			return text;
		}

		const known = this.strings.get(text);

		if (known !== undefined)
		{
			return known;
		}

		this.strings.set(text, text);
		return text;
	}


	/*turns a string offset into line/column and throws*/
	private fail(offset: number, reason: string): never
	{
		const { line, column } = lineColumnOf(this.src, offset);

		throw new XmlParseError(line, column, reason);
	}
}
