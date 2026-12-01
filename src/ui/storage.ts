// The browser's own storage (localStorage): a small key-and-text store that
// stays on this computer, in this browser. It holds the schema address, the
// handle, and the kept copy of the labels. Some private-browsing settings
// turn it off, so every use allows for it being missing.
import type { Store } from '../core/autosave';

export function browserStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function remembered(key: string): string {
  try {
    return browserStore()?.getItem(key) ?? '';
  } catch {
    return '';
  }
}

/** Remembering is a convenience only: a failure is ignored. */
export function remember(key: string, value: string): void {
  try {
    browserStore()?.setItem(key, value);
  } catch {
    // ignored
  }
}
