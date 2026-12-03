// A schema tells the tool what to label: the classes, their keys, colours
// and definitions, what a group of labels is called, and any values set once
// per group. The format is in test/label_format/README.md, under "Schemas".
//
// A schema is outside input: RunItBack's by default, or one a link names. Everything in
// it is checked here, and one that breaks a rule is refused with an error
// naming the field. Its Markdown is not interpreted here; the page must
// sanitise it where it is shown.

import { commandFor } from './keys';

export interface Example {
  /** Path of the image, relative to the schema file. */
  image: string;
  caption: string;
  credit: string;
}

export interface SchemaClass {
  /** The value of a segment's `class`. */
  id: string;
  /** One keyboard character. */
  key: string;
  /** #RRGGBB */
  color: string;
  /** Markdown. */
  definition: string;
  examples: Example[];
}

/** A value set once per group, stored on the group under `id`. */
export interface GroupField {
  id: string;
  name: string;
  key: string;
  default: string;
  values: { id: string; name: string }[];
  /**
   * True when the field must be set to something other than its default on every group that has labels,
   * before the file is called complete. Saving work in progress is never stopped by it.
   */
  required: boolean;
}

export interface Schema {
  project: string;
  description: string;
  /** What a group of labels is called on screen. The file always calls the list `games`. */
  groupName: string;
  classes: SchemaClass[];
  groupFields: GroupField[];
  /** Markdown shown beside the definitions. */
  guide: string;
}

export const SCHEMA_FORMAT = 1;

/** A schema was refused. The message names the field and the rule. */
export class SchemaError extends Error {}

// Fields of a group that the label format or this tool owns. A schema's group
// field may not take one of these names, or it would overwrite them.
// The last three are fields the format's README says drafts carry on a group.
const GROUP_FIELDS_TAKEN = [
  'game_number', 'start_sec', 'end_sec', 'labels', 'mode', 'labelled_by', 'youtube_quality',
  'status', 'bounds_confirmed', 'produced_by', 'constructor', 'prototype',
];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, where: string, { empty = false } = {}): string {
  if (typeof v !== 'string' || (!empty && v.trim() === '')) throw new SchemaError(`${where} must be ${empty ? 'text' : 'non-empty text'}`);
  return v;
}

function optionalText(v: unknown, where: string): string {
  return v === undefined ? '' : text(v, where, { empty: true });
}

function list(v: unknown, where: string): unknown[] {
  if (!Array.isArray(v)) throw new SchemaError(`${where} must be a list`);
  return v;
}

/**
 * A path beside the schema file: no address of its own, and no way out of the
 * schema's folder. Only plain names are allowed (letters, digits, dot, dash,
 * underscore and inner spaces, in folders separated by "/"), so nothing in
 * the path can be read as an address, a query or an escape.
 */
function imagePath(v: unknown, where: string): string {
  const p = text(v, where);
  const parts = p.split('/');
  const plain = parts.every((part) => /^[A-Za-z0-9._-]([A-Za-z0-9._ -]*[A-Za-z0-9._-])?$/.test(part) && !/^\.+$/.test(part));
  if (!plain) {
    throw new SchemaError(`${where} must be a path beside the schema file, made of plain names (letters, digits, ".", "-", "_"), not ${JSON.stringify(p)}`);
  }
  return p;
}

/** Check parsed JSON and return it as a schema. `name` is used in error messages. */
export function loadSchema(data: unknown, name = 'schema'): Schema {
  try {
    return checked(data);
  } catch (error) {
    if (error instanceof SchemaError) throw new SchemaError(`${name}: ${error.message}`);
    throw error;
  }
}

function checked(data: unknown): Schema {
  if (!isObject(data)) throw new SchemaError('Not a schema: the top level must be an object');
  if (data.schema_format !== SCHEMA_FORMAT) {
    throw new SchemaError(`\`schema_format\` is ${JSON.stringify(data.schema_format)}; this tool reads schema format ${SCHEMA_FORMAT} only`);
  }

  // Every key in the schema, lower-cased, with what uses it.
  const keysUsed = new Map<string, string>();
  const key = (v: unknown, where: string, user: string): string => {
    const k = text(v, where, { empty: true });
    // One visible ASCII character: a letter, digit or punctuation mark. This
    // keeps out look-alikes of the tool's own keys and characters no key types.
    const command = commandFor(k);
    if (command) throw new SchemaError(`${where} is ${JSON.stringify(k)}, which this tool uses to ${command}; choose another key`);
    if (!/^[!-~]$/.test(k)) throw new SchemaError(`${where} must be one letter, digit or punctuation mark, not ${JSON.stringify(k)}`);
    const other = keysUsed.get(k.toLowerCase());
    if (other) throw new SchemaError(`${where} is ${JSON.stringify(k)}, which ${other} already uses`);
    keysUsed.set(k.toLowerCase(), user);
    return k;
  };

  const classIds = new Set<string>();
  const classes = list(data.classes, '`classes`').map((c, i): SchemaClass => {
    const where = `classes[${i}]`;
    if (!isObject(c)) throw new SchemaError(`${where} must be an object`);
    const id = text(c.id, `${where}.id`);
    if (classIds.has(id)) throw new SchemaError(`${where}.id ${JSON.stringify(id)} is used by two classes`);
    classIds.add(id);
    const color = text(c.color, `${where}.color (class ${id})`);
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new SchemaError(`${where}.color (class ${id}) must look like #RRGGBB, not ${JSON.stringify(color)}`);
    const examples = (c.examples === undefined ? [] : list(c.examples, `${where}.examples (class ${id})`)).map((e, j): Example => {
      const at = `${where}.examples[${j}] (class ${id})`;
      if (!isObject(e)) throw new SchemaError(`${at} must be an object`);
      return { image: imagePath(e.image, `${at}.image`), caption: optionalText(e.caption, `${at}.caption`), credit: optionalText(e.credit, `${at}.credit`) };
    });
    return {
      id,
      key: key(c.key, `${where}.key (class ${id})`, `class ${id}`),
      color,
      definition: optionalText(c.definition, `${where}.definition (class ${id})`),
      examples,
    };
  });
  if (classes.length === 0) throw new SchemaError('`classes` must list at least one class');

  const fieldIds = new Set<string>();
  const groupFields = (data.group_fields === undefined ? [] : list(data.group_fields, '`group_fields`')).map((f, i): GroupField => {
    const where = `group_fields[${i}]`;
    if (!isObject(f)) throw new SchemaError(`${where} must be an object`);
    const id = text(f.id, `${where}.id`);
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(id)) throw new SchemaError(`${where}.id must be a plain name (a letter, then letters, digits or "_"), not ${JSON.stringify(id)}`);
    if (GROUP_FIELDS_TAKEN.includes(id.toLowerCase())) throw new SchemaError(`${where}.id is ${JSON.stringify(id)}, a field the label format already uses`);
    if (fieldIds.has(id)) throw new SchemaError(`${where}.id ${JSON.stringify(id)} is used by two group fields`);
    fieldIds.add(id);
    const valueIds = new Set<string>();
    const values = list(f.values, `${where}.values (field ${id})`).map((v, j) => {
      const at = `${where}.values[${j}] (field ${id})`;
      if (!isObject(v)) throw new SchemaError(`${at} must be an object`);
      const valueId = text(v.id, `${at}.id`);
      if (valueIds.has(valueId)) throw new SchemaError(`${at}.id ${JSON.stringify(valueId)} is listed twice`);
      valueIds.add(valueId);
      return { id: valueId, name: text(v.name, `${at}.name`) };
    });
    const fallback = text(f.default, `${where}.default (field ${id})`);
    if (!valueIds.has(fallback)) throw new SchemaError(`${where}.default (field ${id}) is ${JSON.stringify(fallback)}, which is not one of its values`);
    // The schema's shape allows `required` to be true or absent, and nothing else.
    if (f.required !== undefined && f.required !== true) throw new SchemaError(`${where}.required (field ${id}) must be true or left out, not ${JSON.stringify(f.required)}`);
    return { id, name: text(f.name, `${where}.name (field ${id})`), key: key(f.key, `${where}.key (field ${id})`, `group field ${id}`), default: fallback, values, required: f.required === true };
  });

  return {
    project: text(data.project, '`project`'),
    description: optionalText(data.description, '`description`'),
    groupName: text(data.group_name, '`group_name`'),
    classes,
    groupFields,
    guide: optionalText(data.guide, '`guide`'),
  };
}

/**
 * The address of an example image, given the address the schema was loaded
 * from. The image path was checked by loadSchema, so the result is always
 * inside the schema's own folder on the schema's own host.
 */
export function exampleUrl(schemaUrl: string, image: string): string {
  // The schema address must be a full http(s) address: host first, then the path.
  const parts = /^(https?:\/\/[^/?#\\\s]+)(\/[^?#\\]*)?(?:[?#].*)?$/i.exec(schemaUrl);
  if (!parts) throw new SchemaError(`The schema address must be a full http or https address, not ${JSON.stringify(schemaUrl)}`);
  const host = parts[1] ?? '';
  const filePath = parts[2] ?? '/';
  const folder = filePath.slice(0, filePath.lastIndexOf('/') + 1);
  return host + folder + imagePath(image, 'The image path').split('/').map(encodeURIComponent).join('/');
}

/**
 * The values of a group field that match what was typed, for a list too long to read through:
 * names that start with it first, then names that contain it, each in the schema's order.
 * Case, spaces and punctuation are ignored. Nothing typed gives every value.
 */
export function matchingValues<V extends { name: string }>(values: V[], typed: string): V[] {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const q = plain(typed);
  if (q === '') return values;
  const starts = values.filter((v) => plain(v.name).startsWith(q));
  const contains = values.filter((v) => !plain(v.name).startsWith(q) && plain(v.name).includes(q));
  return [...starts, ...contains];
}
