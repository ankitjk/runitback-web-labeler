import { describe, expect, it } from 'vitest';
import { SCHEMA_URL, schemaAddress } from './project';

describe('which schema is loaded', () => {
  it("is RunItBack's when the link names none", () => {
    expect(schemaAddress(null)).toEqual({ address: SCHEMA_URL, overridden: false });
    expect(SCHEMA_URL).toBe('https://raw.githubusercontent.com/ankitjk/RunItBack/main/label_format/schemas/runitback.json');
  });

  it('is the one the link names, and says it is not the usual one', () => {
    expect(schemaAddress('http://localhost:5173/test/fixtures/schema.json')).toEqual({ address: 'http://localhost:5173/test/fixtures/schema.json', overridden: true });
    expect(schemaAddress(SCHEMA_URL).overridden).toBe(false);
  });

  it('refuses an address that is not http or https', () => {
    for (const bad of ['javascript:alert(1)', 'data:application/json,{}', 'file:///etc/passwd', '/schema.json', '', 'https://']) expect(() => schemaAddress(bad)).toThrow(/http/);
  });
});
