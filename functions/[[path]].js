import { handleRequest } from '../cloudflare/worker.js';

export const onRequest = (context) => handleRequest(context.request, context.env, () => context.next());
