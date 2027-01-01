# IFINTRACK Web GUI

React/Vite frontend with a server-side Cloudflare Pages API gateway and Mastra finance-assistant integration.

Production: https://fintrack-new-gen.pages.dev

## Develop

Use Node.js 24. Run npm ci, then npm run dev. Frontend: http://127.0.0.1:5186; gateway: http://127.0.0.1:5187. Run npm test and npm run build to verify changes.

The gateway only forwards to the production API, its own default host (`etc/app.config`), and a backend on the same computer. List any other backend in `AKUN_ALLOWED_BACKENDS` (comma separated) or `akun.api.allowed-hosts`; everything else gets a 403, as do requests from other websites.

## Continuous deployment

GitHub Actions verifies tests and builds on pull requests and pushes to main. Only main pushes/manual runs deploy to the existing Cloudflare Pages project fintrack-new-gen. Pull requests never receive deployment secrets.

Configure repository Actions secrets CLOUDFLARE_API_TOKEN (Cloudflare Pages Edit scoped to the deployment account) and CLOUDFLARE_ACCOUNT_ID. The site holds no AI key: Tebby, the Mastra server, is its only AI and keeps the key itself. Set AKUN_MASTRA_ENABLED=true to switch it on; see CLOUDFLARE.md for its address.

Do not commit .env files, provider keys, database files, local screenshots or live verification data. To use Tebby locally, set AKUN_MASTRA_ENABLED=true and AKUN_AGENT_PROXY to a Mastra server.

Source is separated from the original application. Agent code is included under agent-service for reference/local use; this workflow deploys the Pages frontend and gateway only and does not change the shared agent service.
