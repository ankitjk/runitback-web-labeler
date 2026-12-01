// The tool's own keyboard commands. These keys belong to the tool, so a schema
// may not give one of them to a class or a group field (see "The tool's own
// keys are reserved" in CLAUDE.md). Letters are compared without regard to case.
//
// Arrow keys, Delete, Backspace, Escape and the Ctrl/Cmd shortcuts are also
// commands, but a schema key is one printable character and cannot name them.

export const COMMAND_KEYS: Record<string, string> = {
  ' ': 'play or pause',
  s: 'set a mark',
  e: 'close the open label',
  c: 'change the class of a segment',
  k: 'cut a segment',
  g: 'start the next group',
  '[': "move a segment's start",
  ']': "move a segment's end",
};

/** What a key does as a command, or undefined when a schema may use it. */
export function commandFor(key: string): string | undefined {
  return COMMAND_KEYS[key.toLowerCase()];
}
