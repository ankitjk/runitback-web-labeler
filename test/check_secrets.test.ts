// The key scan (scripts/check_secrets.py) is Python, so that it runs before anything is installed.
// This runs its pattern matching on made-up text. Nothing here is a real key or address.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/** The kinds of key the scan finds in a text. */
function kinds(text: string): string[] {
  const code = 'import json, sys; sys.path.insert(0, "scripts"); import check_secrets; print(json.dumps([kind for kind, _ in check_secrets.find_keys(sys.stdin.read())]))';
  return JSON.parse(execFileSync('python3', ['-c', code], { input: text, encoding: 'utf8' })) as string[];
}

describe('the key scan', () => {
  // Built here from repeated characters, so this file holds nothing shaped like a real address.
  const webhook = (host: string) => `https://${host}/api/webhooks/${'1'.repeat(19)}/${'aB-_'.repeat(17)}`;

  it('finds a Discord webhook address, at any of Discord\'s hosts', () => {
    for (const host of ['discord.com', 'canary.discord.com', 'ptb.discord.com', 'discordapp.com']) {
      expect(kinds(`NOTIFY_WEBHOOK=${webhook(host)}`)).toEqual(['Discord webhook']);
    }
  });

  it('does not take the short made-up address in the tests, or ordinary text, for one', () => {
    expect(kinds('https://discord.com/api/webhooks/1234567890/aB-c_D')).toEqual([]);
    expect(kinds('A webhook is an address at discord.com/api/webhooks/ that Discord gives for one channel.')).toEqual([]);
  });

  it('never gives back the whole match', () => {
    const code = 'import sys; sys.path.insert(0, "scripts"); import check_secrets; print(check_secrets.find_keys(sys.stdin.read()))';
    const out = execFileSync('python3', ['-c', code], { input: webhook('discord.com'), encoding: 'utf8' });
    expect(out).not.toContain('aB-_');
  });
});
