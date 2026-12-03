// The project this labeller is for. It labels Super Smash Bros. Ultimate sets
// for RunItBack (decided 2026-12-02; before that it was general-purpose).
//
// The classes, their keys and colours, the stages and the example stills are
// still not written in this code: they are read from RunItBack's schema file
// each time labelling starts, so a class added there needs no change here.

export const PROJECT = 'RunItBack';
/** What the page calls itself, in its title and headings. */
export const TOOL = `${PROJECT} Labeler`;

/** The Discord application people sign in with to send labels. Public by design: it is in every sign-in address. */
export const DISCORD_CLIENT_ID = '1577958302288191549';
/**
 * Where the receiving program (receiver/) is. When this is empty the page has no way to sign
 * anyone in or send labels, offers neither, and asks for a typed handle.
 */
export const RECEIVER_URL = 'https://runitback-labels.runitback.workers.dev';

/** RunItBack's schema. Its example stills sit beside it and are loaded from the same place. */
export const SCHEMA_URL = 'https://raw.githubusercontent.com/ankitjk/RunItBack/main/label_format/schemas/runitback.json';

/** RunItBack's list of videos not to label, published beside the schema's example stills. */
export const VIDEOS_URL = 'https://raw.githubusercontent.com/ankitjk/RunItBack/main/label_format/schemas/runitback/videos.json';

/**
 * The schema to load: RunItBack's, unless the page's address names another
 * (`?schema=`), which is how the page is tried against a test schema.
 * `override` is that address made complete by the page (null when the link
 * names none). Throws when it is not an http or https address.
 */
export function schemaAddress(override: string | null): { address: string; overridden: boolean } {
  if (override === null) return { address: SCHEMA_URL, overridden: false };
  if (!/^https?:\/\/[^/\s]/i.test(override)) throw new Error('The schema address in the link must start with http:// or https://');
  return { address: override, overridden: override !== SCHEMA_URL };
}
