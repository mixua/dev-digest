import { parse } from 'yaml';
import { ALLOWED_SECRETS } from './workflow.js';

const ALLOWED_TYPES = new Set(['opened', 'synchronize', 'reopened']);
const PINNED = /^[^@\s]+@[0-9a-f]{40}$/;
const SECRET_REF = /\bsecrets\s*(?:\.\s*([A-Za-z0-9_-]+)|\[\s*['"]([^'"]+)['"]\s*\])/gi;

// `secrets` inside a ${{ }} expression, or a `secrets:` key (e.g. secrets: inherit); prose mentions are fine.
const INDIRECT_SECRETS = /\$\{\{[^}]*\bsecrets\b|^\s*(?:-\s*)?secrets\s*:/im;
const FORK_GATE = 'github.event.pull_request.head.repo.full_name == github.repository';
const BASE_REF = '${{github.event.pull_request.base.sha}}';
const HEAD_REF = /\$\{\{[^}]*(?:github\s*\.\s*event\s*\.\s*pull_request\s*\.\s*head|github\s*\.\s*head_ref)/i;
const squash = (v: unknown) => String(v).replace(/\s+/g, '');

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// Returns human-readable violations; empty array = workflow is safe to export (AC-24 + `${{` in run:).
export function validateWorkflow(text: string): string[] {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch {
    return ['Workflow is not valid YAML'];
  }
  if (!isObj(doc)) return ['Workflow must be a YAML mapping'];
  const out: string[] = [];

  // Triggers: only `pull_request` with types ⊆ opened/synchronize/reopened.
  const on = 'on' in doc ? doc.on : (doc as Record<string, unknown>)['true'];
  if (on === undefined || on === null) out.push('Workflow has no trigger (`on`)');
  else if (typeof on === 'string') {
    if (on !== 'pull_request') out.push(`Trigger "${on}" is not allowed; only pull_request`);
  } else if (Array.isArray(on)) {
    for (const t of on) if (t !== 'pull_request') out.push(`Trigger "${String(t)}" is not allowed; only pull_request`);
  } else if (isObj(on)) {
    for (const [k, v] of Object.entries(on)) {
      if (k !== 'pull_request') {
        out.push(`Trigger "${k}" is not allowed; only pull_request`);
        continue;
      }
      if (isObj(v)) {
        for (const key of Object.keys(v)) if (key !== 'types') out.push(`pull_request.${key} is not allowed`);
        if (v.types !== undefined) {
          const types = Array.isArray(v.types) ? v.types : [v.types];
          for (const t of types)
            if (typeof t !== 'string' || !ALLOWED_TYPES.has(t))
              out.push(`pull_request type "${String(t)}" is not allowed (opened, synchronize, reopened)`);
        }
      } else if (v !== null && v !== undefined) out.push('pull_request configuration is invalid');
    }
  } else out.push('Workflow trigger (`on`) is invalid');

  // Top-level permissions exactly contents: read + pull-requests: write.
  const p = doc.permissions;
  const pk = isObj(p) ? Object.keys(p) : [];
  if (!isObj(p) || pk.length !== 2 || p.contents !== 'read' || p['pull-requests'] !== 'write')
    out.push('Top-level permissions must be exactly contents: read and pull-requests: write');

  const jobs = isObj(doc.jobs) ? doc.jobs : {};
  for (const [jobId, job] of Object.entries(jobs)) {
    if (!isObj(job)) continue;
    if (job.permissions !== undefined) out.push(`Job "${jobId}" must not set its own permissions`);
    if (typeof job.uses === 'string' && !PINNED.test(job.uses.split('#')[0]!.trim()))
      out.push(`Job "${jobId}": "${job.uses}" is not pinned to a 40-character commit SHA`);
    if (typeof job.if !== 'string' || !squash(job.if).toLowerCase().includes(squash(FORK_GATE)))
      out.push(`Job "${jobId}" must be gated to same-repo PRs: if: ${FORK_GATE}`);
    const steps = Array.isArray(job.steps) ? job.steps : [];
    steps.forEach((s, i) => {
      if (!isObj(s)) return;
      const label = typeof s.name === 'string' ? s.name : `step ${i + 1}`;
      if (s.uses !== undefined && (typeof s.uses !== 'string' || !PINNED.test(s.uses.trim())))
        out.push(`${jobId}/${label}: uses "${String(s.uses)}" is not pinned to a 40-character commit SHA`);
      if (typeof s.uses === 'string' && s.uses.trim().startsWith('actions/checkout@')) {
        const w = isObj(s.with) ? s.with : {};
        if (squash(w.ref) !== BASE_REF)
          out.push(`${jobId}/${label}: checkout must use ref: \${{ github.event.pull_request.base.sha }}`);
        if (w['persist-credentials'] !== false && w['persist-credentials'] !== 'false')
          out.push(`${jobId}/${label}: checkout must set persist-credentials: false`);
        if (Object.values(w).some((v) => HEAD_REF.test(String(v))))
          out.push(`${jobId}/${label}: checkout must not reference the PR head (github.event.pull_request.head / github.head_ref)`);
      }
      if (typeof s.run === 'string' && s.run.includes('${{'))
        out.push(`${jobId}/${label}: \${{ }} expressions are not allowed inside run: (pass values via env:)`);
    });
  }

  // Secrets: only the allowlist; any other use of the `secrets` context is rejected.
  const allowed = new Set<string>(ALLOWED_SECRETS);
  const seen = new Set<string>();
  for (const m of text.matchAll(SECRET_REF)) {
    const name = (m[1] ?? m[2])!;
    const key = name.toUpperCase();
    if (!allowed.has(key) && !seen.has(key)) {
      seen.add(key);
      out.push(`Secret "${name}" is not allowed (only OPENROUTER_API_KEY and GITHUB_TOKEN)`);
    }
  }
  if (INDIRECT_SECRETS.test(text.replace(SECRET_REF, '')))
    out.push('Indirect use of the secrets context (e.g. secrets: inherit, toJSON(secrets)) is not allowed');

  return out;
}
