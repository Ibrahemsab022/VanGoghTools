/***************************************************************************************************
 * @file:           order.ts
 * @brief:          Reads the cached XSD into an index of which children an element may have, and their order
 * @author:         Ibrahim Saber
 * @version:        1.0
 * @date:           07-11-2026
 * Last Update:     11:17 AM, Saturday, November 7, 2026
 ****************************************************************************************************/
/* SPDX-License-Identifier: Apache-2.0 */

/******************* Includes *******************/

import { parseXml } from '../xml/parse.js';
import { childElements } from '../xml/serialize.js';
import type { XmlDocument, XmlElement } from '../xml/types.js';
import { readSchemaFile } from './validate.js';


/******************* Types *******************/

/*what a child element is: a named type ('RUNNABLE-ENTITY'), an inline content model (the particle of an
  anonymous complexType, e.g. PORTS' choice), or plain text (null)*/
type TypeRef = { named: string } | { inline: XmlElement } | null;

/*one rank = one position in the sequence, a choice puts all of its members on the same rank*/
type Step = Map<string, TypeRef>;


/*ranks and types of one particle's children*/
interface Flat
{
	ranks: Map<string, number>;
	types: Map<string, TypeRef>;
}


/** Which children an element may have and where each one goes, read from the schema */
export interface ContentModel
{
	/*tag of the element this model belongs to, for messages*/
	readonly element: string;

	/*child tag -> rank, a lower rank must come first, equal ranks can be in any order*/
	readonly ranks: ReadonlyMap<string, number>;

	/*true for a wrapper like PORTS or ELEMENTS (an anonymous choice), it means nothing once it's empty*/
	readonly wrapper: boolean;

	/** rank of a child tag, throws with the allowed tags when the schema doesn't allow it here */
	rankOf(child: string): number;
}


/*the model with the child types, which only the index itself needs to walk down*/
interface Model extends ContentModel
{
	readonly types: ReadonlyMap<string, TypeRef>;
}

const EMPTY: Flat = { ranks: new Map(), types: new Map() };


/******************* Schema index *******************/

/** The parsed schema, models get built on first use and cached (most of the 2,000+ types are never needed) */
export class SchemaIndex
{
	private readonly typeParticles = new Map<string, XmlElement>();
	private readonly groupParticles = new Map<string, XmlElement>();
	private readonly roots = new Map<string, TypeRef>();
	private readonly groupSteps = new Map<string, Step[]>();
	private readonly flats = new Map<XmlElement, Flat>();

	constructor(xsdText: string)
	{
		for (const definition of childElements(parseXml(xsdText).root))
		{
			const name = attribute(definition, 'name');

			switch (localName(definition.name))
			{
				case 'complexType':
				{
					const particle = particleOf(definition);

					/*simpleContent types (IDENTIFIER, references...) have no particle, they hold text only*/
					if (particle !== undefined)
					{
						this.typeParticles.set(name, particle);
					}

					break;
				}

				case 'group':
				{
					const particle = particleOf(definition);

					if (particle !== undefined)
					{
						this.groupParticles.set(name, particle);
					}

					break;
				}

				case 'element':
				{
					this.roots.set(name, typeOf(definition));
					break;
				}

				default:
				{
					/*simpleTypes, imports and annotations say nothing about child order*/
					break;
				}
			}
		}
	}


	/**
	 * 	Description:                This Function is used to get the content model of an element from its ancestry
	 * 	Parameters:                 - path: the element names from the root down to the element, e.g. ['AUTOSAR', 'AR-PACKAGES']
	 * 	Returns:                    - ContentModel: the allowed children of the last element in path
	 * 	Preconditions:              - None
	 * 	Side effects:               Caches the flattened particles it builds
	 * 	Post Conditions:            None
	 * 	Synch/Asynch:               Synch.
	 * 	Throws:                     Error when an element on the path isn't allowed where it sits
	 */
	modelAt(path: readonly string[]): ContentModel
	{
		const [root = '', ...rest] = path;
		const rootType = this.roots.get(root);

		if (rootType === undefined)
		{
			throw new Error(`<${root}> isn't a root element of the R22-11 schema, an ARXML file starts with <AUTOSAR>.`);
		}

		let model = this.modelOf(root, rootType);

		/*types are resolved top-down because one tag can mean different things in different places*/
		for (const name of rest)
		{
			model.rankOf(name);
			model = this.modelOf(name, model.types.get(name) ?? null);
		}

		return model;
	}


	/*the model of one element from its type, text-only types get an empty one*/
	private modelOf(element: string, type: TypeRef): Model
	{
		let particle: XmlElement | undefined;

		if (type !== null)
		{
			particle = ('inline' in type) ? type.inline : this.typeParticles.get(type.named);
		}

		const flat = (particle === undefined) ? EMPTY : this.flatten(particle);

		return {
			element,
			ranks: flat.ranks,
			types: flat.types,
			wrapper: (type !== null) && ('inline' in type) && (localName(type.inline.name) === 'choice'),
			rankOf: (child) => rankOrThrow(element, flat.ranks, child),
		};
	}


	/*rank and type of every child of a particle, cached (shared types get asked for again and again)*/
	private flatten(particle: XmlElement): Flat
	{
		let flat = this.flats.get(particle);

		if (flat === undefined)
		{
			flat = { ranks: new Map(), types: new Map() };

			for (const [rank, step] of this.stepsOf(particle).entries())
			{
				for (const [name, type] of step)
				{
					/*a tag listed twice keeps its first place*/
					if (!flat.ranks.has(name))
					{
						flat.ranks.set(name, rank);
						flat.types.set(name, type);
					}
				}
			}

			this.flats.set(particle, flat);
		}

		return flat;
	}


	/**
	 * 	Description:                This Function is used to flatten a particle into ranked steps
	 * 	Parameters:                 - particle: an xsd sequence, choice, element or group reference
	 * 	Returns:                    - Step[]: one step per rank, in order
	 * 	Preconditions:              - None
	 * 	Side effects:               Caches group results
	 * 	Post Conditions:            A sequence gives one step per member, a choice merges everything into one step
	 * 	Synch/Asynch:               Synch.
	 */
	private stepsOf(particle: XmlElement): Step[]
	{
		switch (localName(particle.name))
		{
			case 'element':
			{
				return [new Map([[attribute(particle, 'name'), typeOf(particle)]])];
			}

			case 'group':
			{
				return this.stepsOfGroup(localName(attribute(particle, 'ref')));
			}

			case 'sequence':
			{
				return childElements(particle).flatMap((child) => this.stepsOf(child));
			}

			case 'choice':
			{
				/*any member in any order, so they all share one rank (nested sequences included, good enough
				  for the 24 of them in R22-11, all inside groups that are optional anyway)*/
				const merged: Step = new Map();

				for (const step of childElements(particle).flatMap((child) => this.stepsOf(child)))
				{
					for (const [name, type] of step)
					{
						if (!merged.has(name))
						{
							merged.set(name, type);
						}
					}
				}

				return (merged.size === 0) ? [] : [merged];
			}

			default:
			{
				/*annotations and attributes aren't children*/
				return [];
			}
		}
	}


	/*a group gets flattened once, the same group shows up in hundreds of types*/
	private stepsOfGroup(name: string): Step[]
	{
		let steps = this.groupSteps.get(name);

		if (steps === undefined)
		{
			/*mark it first so a group that (indirectly) refers to itself can't loop forever*/
			this.groupSteps.set(name, []);

			const particle = this.groupParticles.get(name);
			steps = (particle === undefined) ? [] : this.stepsOf(particle);
			this.groupSteps.set(name, steps);
		}

		return steps;
	}
}


/******************* Public API *******************/

/**
 * 	Description:                This Function is used to build the schema index from an XSD's text
 * 	Parameters:                 - xsdText: the schema file's content
 * 	Returns:                    - SchemaIndex
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            Lives in memory only, the schema is AUTOSAR material and never gets saved
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     XmlParseError if the XSD isn't well-formed
 */
export function buildSchemaIndex(xsdText: string): SchemaIndex
{
	return new SchemaIndex(xsdText);
}


/**
 * 	Description:                This Function is used to load the schema index from a schema file
 * 	Parameters:                 - xsdPath: path of the cached AUTOSAR XSD
 * 	Returns:                    - SchemaIndex
 * 	Preconditions:              - None
 * 	Side effects:               Reads the file (about half a second for R22-11, so load it once per command)
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error if the file can't be read
 */
export function loadSchemaIndex(xsdPath: string): SchemaIndex
{
	return buildSchemaIndex(readSchemaFile(xsdPath));
}


/**
 * 	Description:                This Function is used to get the allowed children of an element in a document
 * 	Parameters:                 - index: from buildSchemaIndex() / loadSchemaIndex()
 * 								- doc: the document the element belongs to
 * 								- element: the element whose children we want to know
 * 	Returns:                    - ContentModel
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error if element isn't in doc, or something on its path isn't allowed by the schema
 */
export function contentModelFor(index: SchemaIndex, doc: XmlDocument, element: XmlElement): ContentModel
{
	return index.modelAt(ancestorsOf(doc, element).map((ancestor) => ancestor.name));
}


/**
 * 	Description:                This Function is used to find the chain of elements from the root down to an element
 * 	Parameters:                 - doc: the document to search
 * 								- element: the element to find (by identity)
 * 	Returns:                    - XmlElement[]: root first, element last
 * 	Preconditions:              - None
 * 	Side effects:               No side effects
 * 	Post Conditions:            None
 * 	Synch/Asynch:               Synch.
 * 	Throws:                     Error if element isn't part of doc
 */
export function ancestorsOf(doc: XmlDocument, element: XmlElement): XmlElement[]
{
	/*the tree has no parent links, so walk it with an explicit stack (deep files can't overflow the call stack)*/
	const stack: { element: XmlElement; path: XmlElement[] }[] = [{ element: doc.root, path: [doc.root] }];

	for (let item = stack.pop(); item !== undefined; item = stack.pop())
	{
		if (item.element === element)
		{
			return item.path;
		}

		for (const child of childElements(item.element))
		{
			stack.push({ element: child, path: [...item.path, child] });
		}
	}

	throw new Error(`<${element.name}> isn't part of this document, edit the document it was parsed from.`);
}


/******************* Helpers *******************/

/*'xsd:sequence' -> 'sequence', 'AR:RUNNABLE-ENTITY' -> 'RUNNABLE-ENTITY'*/
function localName(name: string): string
{
	return name.slice(name.indexOf(':') + 1);
}


function attribute(element: XmlElement, name: string): string
{
	return element.attributes.find((item) => item.name === name)?.value ?? '';
}


/*the sequence or choice that holds a complexType's or group's children, undefined for text-only types*/
function particleOf(definition: XmlElement): XmlElement | undefined
{
	return childElements(definition).find((child) => ['sequence', 'choice'].includes(localName(child.name)));
}


/*type of an xsd:element: type="AR:X", an anonymous complexType, or a built-in like xsd:string*/
function typeOf(element: XmlElement): TypeRef
{
	const type = attribute(element, 'type');

	if (type !== '')
	{
		return type.startsWith('xsd:') ? null : { named: localName(type) };
	}

	const inline = childElements(element).find((child) => localName(child.name) === 'complexType');
	const particle = (inline === undefined) ? undefined : particleOf(inline);

	return (particle === undefined) ? null : { inline: particle };
}


/*the explanatory error, so a student sees what would have been fine (rule 14)*/
function rankOrThrow(element: string, ranks: ReadonlyMap<string, number>, child: string): number
{
	const rank = ranks.get(child);

	if (rank === undefined)
	{
		const allowed = (ranks.size === 0) ? `<${element}> holds text only` : `allowed here: ${[...ranks.keys()].sort().join(', ')}`;

		throw new Error(`<${child}> isn't allowed inside <${element}> by the R22-11 schema; ${allowed}.`);
	}

	return rank;
}
