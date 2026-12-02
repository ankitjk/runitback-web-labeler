// The handle: the name a person chooses to be recorded on the games they
// label. Label files are public, so it must never be an email address, and the
// page asks for a made-up name, not a real one. The tool cannot tell a real
// name from a made-up one; it can refuse what is plainly an address.

export class HandleError extends Error {}

const MAX = 40;

/** The handle as it will be stored, or a HandleError saying what is wrong with it. */
export function checkHandle(text: string): string {
  const handle = text.trim();
  if (handle === '') throw new HandleError('Choose a handle: a made-up name that is recorded on the labels you make.');
  if (handle.includes('@')) throw new HandleError('A handle must not be an email address: label files are public. Leave out the @.');
  if (handle.length > MAX) throw new HandleError(`A handle can be at most ${MAX} characters long.`);
  if (!/^[\p{L}\p{N}_.-]+$/u.test(handle)) throw new HandleError('A handle may hold letters, digits, "_", "-" and "." only, with no spaces.');
  return handle;
}
