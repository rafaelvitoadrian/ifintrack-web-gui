import { handleRequest } from '../cloudflare/worker.js';
import { defaultApi, productionApi } from '../src/services/backend.js';

const railway = 'https://zestful-analysis-production-66fdf71a.up.railway.app';

// Only change defaults for the iFinTrack deployment. Other installations
// and explicitly selected custom backends keep their own configuration.
export function pagesConfig(request, env) {
  const host = new URL(request.url).hostname;
  if (host !== 'fintrack-new-gen.pages.dev') return env;
  const api = defaultApi(env.AKUN_API_HOST);
  if (api !== productionApi && api !== railway) return env;
  return {
    ...env,
    AKUN_API_HOST: railway,
    AKUN_DAILY_SCHEDULE_HOST: env.AKUN_DAILY_SCHEDULE_HOST || railway,
    AKUN_DAILY_SCHEDULE_AUTH: env.AKUN_DAILY_SCHEDULE_AUTH ||
      (env.AKUN_DAILY_SCHEDULE_HOST && defaultApi(env.AKUN_DAILY_SCHEDULE_HOST) !== railway ? 'legacy' : 'session'),
  };
}

export const onRequest = (context) => handleRequest(
  context.request, pagesConfig(context.request, context.env), () => context.next(),
);
