// The entry point Cloudflare calls. All the logic is in receive.ts.
import { receive, type Env } from './receive';

export default {
  fetch: (request: Request, env: Env): Promise<Response> => receive(request, env, { fetch: (input, init) => fetch(input, init), now: () => new Date() }),
};
