import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMAND_KEYS } from '../src/core/keys';
import { exampleUrl, loadSchema, matchingValues, SchemaError } from '../src/core/schema';

// A made-up schema: the tool's own tests never use a real project's classes.
const good = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'schema.json'), 'utf8'));

/** The made-up schema with one change applied. */
function changed(change: (schema: any) => void): unknown {
  const schema = structuredClone(good);
  change(schema);
  return schema;
}

describe('loading a schema', () => {
  it('reads the classes, group fields and names', () => {
    const schema = loadSchema(good);
    expect(schema.project).toBe('Kitchen');
    expect(schema.groupName).toBe('recipe');
    expect(schema.classes.map((c) => [c.id, c.key, c.color])).toEqual([
      ['idle', '0', '#9E9E9E'], ['chopping', '1', '#4CAF50'], ['stirring', '2', '#2196F3'], ['plating', 'P', '#FF9800'],
    ]);
    expect(schema.classes[1]?.examples).toEqual([{ image: 'kitchen/chopping_1.jpg', caption: 'Dicing an onion', credit: 'made up' }]);
    expect(schema.groupFields[0]).toMatchObject({ id: 'course', key: 'T', default: 'unknown' });
  });

  it('treats missing examples, group fields and guide as empty', () => {
    const schema = loadSchema(changed((s) => { delete s.group_fields; delete s.guide; }));
    expect(schema.classes[2]?.examples).toEqual([]);
    expect(schema.groupFields).toEqual([]);
    expect(schema.guide).toBe('');
  });

  it.each(Object.keys(COMMAND_KEYS).flatMap((k) => (k.toUpperCase() === k ? [k] : [k, k.toUpperCase()])))(
    'refuses a class on the command key %j',
    (key) => {
      expect(() => loadSchema(changed((s) => { s.classes[1].key = key; }), 'kitchen.json'))
        .toThrow(/^kitchen\.json: classes\[1\]\.key \(class chopping\) is .*which this tool uses to /);
    },
  );

  it('refuses a group field on a command key', () => {
    expect(() => loadSchema(changed((s) => { s.group_fields[0].key = 'g'; }))).toThrow(/group_fields\[0\]\.key \(field course\).*start the next group/);
  });

  it.each([
    ['not an object', [], /top level must be an object/],
    ['another schema format', changed((s) => { s.schema_format = 2; }), /`schema_format` is 2/],
    ['no classes', changed((s) => { s.classes = []; }), /at least one class/],
    ['a class id used twice', changed((s) => { s.classes[2].id = 'idle'; }), /"idle" is used by two classes/],
    ['a key used twice', changed((s) => { s.classes[2].key = '1'; }), /is "1", which class chopping already uses/],
    ['a key used twice in different case', changed((s) => { s.classes[2].key = 'p'; s.classes[3].key = 'P'; }), /which class stirring already uses/],
    ['a class key also used by a group field', changed((s) => { s.group_fields[0].key = '0'; }), /which class idle already uses/],
    ['a key of two characters', changed((s) => { s.classes[0].key = 'F1'; }), /one letter, digit or punctuation mark/],
    ['an empty key', changed((s) => { s.classes[0].key = ''; }), /one letter, digit or punctuation mark/],
    ['a key that looks like a command key', changed((s) => { s.classes[0].key = '\uff53'; }), /one letter, digit or punctuation mark/],
    ['a key no keyboard types', changed((s) => { s.classes[0].key = '\u200b'; }), /one letter, digit or punctuation mark/],
    ['an image path with a leading space', changed((s) => { s.classes[1].examples[0].image = ' javascript:alert(1)'; }), /path beside the schema file/],
    ['an image path with a broken character', changed((s) => { s.classes[1].examples[0].image = '\ud800.jpg'; }), /path beside the schema file/],
    ['an image path with a backslash', changed((s) => { s.classes[1].examples[0].image = 'a\\b.jpg'; }), /path beside the schema file/],
    ['a group field named __proto__', changed((s) => { s.group_fields[0].id = '__proto__'; }), /must be a plain name/],
    ['a group field named like a draft field', changed((s) => { s.group_fields[0].id = 'Status'; }), /a field the label format already uses/],
    ['a group field name with a space', changed((s) => { s.group_fields[0].id = ' labels'; }), /must be a plain name/],
    ['a colour that is not #RRGGBB', changed((s) => { s.classes[0].color = 'red'; }), /must look like #RRGGBB/],
    ['a colour that carries CSS', changed((s) => { s.classes[0].color = '#fff;background:url(x)'; }), /must look like #RRGGBB/],
    ['an image on another host', changed((s) => { s.classes[1].examples[0].image = 'https://example.com/a.jpg'; }), /path beside the schema file/],
    ['an image address without a scheme', changed((s) => { s.classes[1].examples[0].image = '//example.com/a.jpg'; }), /path beside the schema file/],
    ['an image path that climbs out', changed((s) => { s.classes[1].examples[0].image = 'kitchen/../../a.jpg'; }), /path beside the schema file/],
    ['an image that is a script address', changed((s) => { s.classes[1].examples[0].image = 'javascript:alert(1)'; }), /path beside the schema file/],
    ['an image path with a query', changed((s) => { s.classes[1].examples[0].image = 'a.jpg?x=1'; }), /path beside the schema file/],
    ['a group field named like a format field', changed((s) => { s.group_fields[0].id = 'labels'; }), /a field the label format already uses/],
    ['a default that is not a value', changed((s) => { s.group_fields[0].default = 'soup'; }), /is "soup", which is not one of its values/],
    ['a value listed twice', changed((s) => { s.group_fields[0].values[1].id = 'unknown'; }), /"unknown" is listed twice/],
    ['a group field whose `required` is not true', changed((s) => { s.group_fields[0].required = 'yes'; }), /group_fields\[0\]\.required \(field course\) must be true or left out, not "yes"/],
    ['a group field whose `required` is false', changed((s) => { s.group_fields[0].required = false; }), /must be true or left out, not false/],
    ['no group name', changed((s) => { delete s.group_name; }), /`group_name` must be non-empty text/],
  ])('refuses %s', (_what, data, message) => {
    expect(() => loadSchema(data)).toThrow(SchemaError);
    expect(() => loadSchema(data)).toThrow(message);
  });
});

describe('a required group field', () => {
  it('is required only when the schema says so', () => {
    expect(loadSchema(good).groupFields.map((f) => f.required)).toEqual([false]);
    expect(loadSchema(changed((s) => { s.group_fields[0].required = true; })).groupFields.map((f) => f.required)).toEqual([true]);
  });
});

describe('the address of an example image', () => {
  it('is beside the schema file, whatever the schema address ends with', () => {
    expect(exampleUrl('https://host.example/a/b/schema.json', 'kitchen/chopping 1.jpg')).toBe('https://host.example/a/b/kitchen/chopping%201.jpg');
    expect(exampleUrl('https://host.example/a/schema.json?v=2#top', 'x.jpg')).toBe('https://host.example/a/x.jpg');
    expect(exampleUrl('https://host.example/schema.json', 'x.jpg')).toBe('https://host.example/x.jpg');
  });

  it('stays on the schema host when the schema address has no path', () => {
    expect(exampleUrl('https://host.example', 'evil.example/a.jpg')).toBe('https://host.example/evil.example/a.jpg');
    expect(exampleUrl('https://host.example?f=schema.json', 'evil.example/a.jpg')).toBe('https://host.example/evil.example/a.jpg');
    expect(exampleUrl('https://host.example#x', 'evil.example/a.jpg')).toBe('https://host.example/evil.example/a.jpg');
  });

  it.each(['//host.example/schema.json', 'https://host.example\\a\\schema.json', 'schemas/x.json', 'javascript:alert(1)', 'file:///a/schema.json'])(
    'refuses the schema address %j',
    (address) => {
      expect(() => exampleUrl(address, 'x.jpg')).toThrow(SchemaError);
    },
  );

  it('refuses an image path that was not checked', () => {
    expect(() => exampleUrl('https://host.example/a/schema.json', '../x.jpg')).toThrow(SchemaError);
  });
});

describe('narrowing a long list of values by typing', () => {
  const values = ['Unknown', 'Salt & Pepper', 'Pepper', 'Dr. Salt', 'Crème'].map((name) => ({ id: name, name }));
  const found = (typed: string) => matchingValues(values, typed).map((v) => v.name);

  it('gives every value, in the schema\'s order, when nothing is typed', () => {
    expect(found('')).toEqual(values.map((v) => v.name));
    expect(found('  ')).toEqual(values.map((v) => v.name));
  });

  it('puts names that start with what was typed before names that contain it', () => {
    expect(found('pep')).toEqual(['Pepper', 'Salt & Pepper']);
    expect(found('salt')).toEqual(['Salt & Pepper', 'Dr. Salt']);
  });

  it('ignores case, spaces and punctuation', () => {
    expect(found('SALTPEP')).toEqual(['Salt & Pepper']);
    expect(found('dr salt')).toEqual(['Dr. Salt']);
    expect(found('crè')).toEqual(['Crème']);
  });

  it('gives nothing when nothing matches', () => {
    expect(found('sugar')).toEqual([]);
  });
});
