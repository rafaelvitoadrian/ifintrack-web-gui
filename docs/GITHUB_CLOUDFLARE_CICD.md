# GitHub and Cloudflare setup

Target repository: rafaelvitoadrian/ifintrack-web-gui (public). Target Pages project: fintrack-new-gen.

The workflow .github/workflows/pages.yml runs unit tests and production build for PRs and main. It deploys only main, with a production environment, serialized deployment runs and minimum contents:read permissions. Existing Pages AI Secrets and FINANCE_AGENT service binding stay on Cloudflare. No provider credentials belong in source control.

Required repository Actions secrets:
- CLOUDFLARE_API_TOKEN: API token scoped to the deployment account with Cloudflare Pages Edit.
- CLOUDFLARE_ACCOUNT_ID: account owning fintrack-new-gen.

To finish locally using GitHub CLI:

```powershell
gh auth login --hostname github.com --git-protocol https --web --scopes workflow
gh repo create rafaelvitoadrian/ifintrack-web-gui --public --source . --remote origin --push
gh secret set CLOUDFLARE_API_TOKEN --repo rafaelvitoadrian/ifintrack-web-gui
gh secret set CLOUDFLARE_ACCOUNT_ID --repo rafaelvitoadrian/ifintrack-web-gui
gh workflow run pages.yml --ref main --repo rafaelvitoadrian/ifintrack-web-gui
```

Secrets commands prompt securely; do not put token values into command arguments or commit them. Local deployment also supports wrangler login (interactive OAuth). OAuth session tokens must not be reused as long-lived CI API tokens.
