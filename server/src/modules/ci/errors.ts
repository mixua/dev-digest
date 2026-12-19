import { AppError } from '../../platform/errors.js';

const TOKEN_FIX = 'Settings → API Keys: use a token with repo + workflow scope.';

export const ciProviderUnsupported = () =>
  new AppError(
    'ci_provider_unsupported',
    'The CI runner uses OpenRouter. Switch this agent to an OpenRouter model to export it.',
    422,
  );

export const githubNotConfigured = () =>
  new AppError('github_not_configured', `GitHub token is not configured. ${TOKEN_FIX}`, 422);

export const githubWorkflowScopeMissing = () =>
  new AppError(
    'github_workflow_scope_missing',
    `The GitHub token cannot write .github/workflows/. ${TOKEN_FIX}`,
    422,
  );

export const repoNotFound = (repo: string) =>
  new AppError('repo_not_found', `Repository ${repo} was not found or is not visible to the token. ${TOKEN_FIX}`, 404);

export const runnerBundleMissing = () =>
  new AppError('runner_bundle_missing', 'Run `cd agent-runner && pnpm build` first.', 503);

export const workflowInsecure = (violations: string[]) =>
  new AppError('workflow_insecure', 'The workflow failed the security check.', 422, { violations });
