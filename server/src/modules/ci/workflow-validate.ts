import { parseAllDocuments } from 'yaml';
import { ACTION_CHECKOUT, ACTION_SETUP_NODE, ACTION_UPLOAD_ARTIFACT } from './workflow.js';

// Allow-list validator for exported workflows (specs/export-to-ci.md AC-24, AC-26..AC-33).
const ALLOWED_TYPES = new Set(['opened', 'synchronize', 'reopened']);
const pin = (a: string) => a.split('#')[0]!.trim().toLowerCase();
const PINNED = new Set([ACTION_CHECKOUT, ACTION_SETUP_NODE, ACTION_UPLOAD_ARTIFACT].map(pin));
const CHECKOUT = pin(ACTION_CHECKOUT);
const FORK_GATE = 'github.event.pull_request.head.repo.full_name==github.repository';
const BASE_REF = '${{github.event.pull_request.base.sha}}';
const ENV_EXPRS = new Set([
  'secrets.openrouter_api_key',
  'secrets.github_token',
  'github.event.pull_request.number',
  'github.event.pull_request.head.sha',
  'github.repository_id',
  'github.run_id',
]);
const ALLOWED_SECRET_TOKEN = /secrets\s*\.\s*(?:OPENROUTER_API_KEY|GITHUB_TOKEN)\b/gi;
const FUNCS = /\b(?:toJSON|fromJSON|format)\s*\(/i;
const BAD_RUN = /\bgit\b[^\n;&|]*?\b(?:checkout|fetch|switch|pull|clone|remote|worktree)\b|\bgh\s+pr\s+checkout\b|\b(?:curl|wget)\b|\bGITHUB_(?:ENV|PATH)\b/i;

const squash = (v: unknown) => String(v ?? '').replace(/\s+/g, '').toLowerCase();
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const exprs = (s: string) => [...s.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].map((m) => m[1]!);
const keysOnly = (o: Record<string, unknown>, allowed: string[], where: string, out: string[]) => {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) out.push(`${where}: key "${k}" is not allowed`);
};

// Returns human-readable violations; empty array = workflow is safe to export.
export function validateWorkflow(text: string): string[] {
  const docs = parseAllDocuments(text);
  if (docs.length !== 1 || docs[0]!.errors.length > 0) return ['Workflow is not a single valid YAML document'];
  const doc: unknown = docs[0]!.toJS();
  if (!isObj(doc)) return ['Workflow must be a YAML mapping'];
  const out: string[] = [];

  // Global scan over every key and value: secrets context, expression functions, `${{` in run.
  const scan = (v: unknown, key = ''): void => {
    if (typeof v === 'string') {
      if (key === 'run') {
        if (v.includes('${{')) out.push('${{ }} expressions are not allowed inside run: (pass values via env:)');
        return;
      }
      for (const e of key === 'if' ? [v] : exprs(v)) {
        if (/secrets/i.test(e.replace(ALLOWED_SECRET_TOKEN, '')))
          out.push('Only secrets.OPENROUTER_API_KEY and secrets.GITHUB_TOKEN may be referenced');
        if (FUNCS.test(e)) out.push('toJSON/fromJSON/format are not allowed in expressions');
      }
    } else if (Array.isArray(v)) v.forEach((x) => scan(x, key));
    else if (isObj(v))
      for (const [k, x] of Object.entries(v)) {
        if (/secrets/i.test(k.replace(ALLOWED_SECRET_TOKEN, '')))
          out.push(`Key "${k}" is not allowed (secrets context / secrets: inherit)`);
        scan(x, k);
      }
  };
  scan(doc);

  keysOnly(doc, ['name', 'on', 'permissions', 'concurrency', 'jobs'], 'Workflow', out);

  // Trigger: only pull_request with types ⊆ opened/synchronize/reopened.
  const on = 'on' in doc ? doc.on : doc['true'];
  const pr = isObj(on) && Object.keys(on).length === 1 ? on.pull_request : undefined;
  if (!isObj(pr)) out.push('Trigger must be exactly pull_request (with types)');
  else {
    keysOnly(pr, ['types'], 'pull_request', out);
    const t = pr.types;
    if (!Array.isArray(t) || t.length === 0 || t.some((x) => typeof x !== 'string' || !ALLOWED_TYPES.has(x)))
      out.push('pull_request types must be a non-empty subset of opened, synchronize, reopened');
  }

  const p = doc.permissions;
  if (!isObj(p) || Object.keys(p).length !== 2 || p.contents !== 'read' || p['pull-requests'] !== 'write')
    out.push('Top-level permissions must be exactly contents: read and pull-requests: write');

  const jobs = isObj(doc.jobs) ? Object.entries(doc.jobs) : [];
  if (jobs.length !== 1) out.push('Workflow must define exactly one job');
  for (const [id, job] of jobs) {
    if (!isObj(job)) {
      out.push(`Job "${id}" is invalid`);
      continue;
    }
    keysOnly(job, ['name', 'if', 'runs-on', 'timeout-minutes', 'steps'], `Job "${id}"`, out);
    const gate = squash(job.if).replace(/^\$\{\{|\}\}$/g, '');
    if (typeof job.if !== 'string' || gate !== FORK_GATE)
      out.push(`Job "${id}" must be gated to same-repo PRs: if: github.event.pull_request.head.repo.full_name == github.repository`);

    const steps = Array.isArray(job.steps) ? job.steps : [];
    if (steps.length === 0) out.push(`Job "${id}" has no steps`);
    let checkouts = 0;
    steps.forEach((s, i) => {
      if (!isObj(s)) {
        out.push(`Job "${id}" step ${i + 1} is invalid`);
        return;
      }
      const label = `${id}/${typeof s.name === 'string' ? s.name : `step ${i + 1}`}`;
      if (s.uses !== undefined) {
        const u = typeof s.uses === 'string' ? pin(s.uses) : '';
        if (!PINNED.has(u)) out.push(`${label}: action "${String(s.uses)}" is not allowed (only the pinned actions/checkout, setup-node, upload-artifact)`);
        if (u === CHECKOUT) {
          checkouts++;
          const w = isObj(s.with) ? s.with : {};
          if (i !== 0) out.push(`${label}: checkout must be the first step`);
          if (squash(w.ref) !== BASE_REF.toLowerCase())
            out.push(`${label}: checkout must use ref: \${{ github.event.pull_request.base.sha }}`);
          if (w['persist-credentials'] !== false && w['persist-credentials'] !== 'false')
            out.push(`${label}: checkout must set persist-credentials: false`);
          keysOnly(w, ['ref', 'persist-credentials'], `${label} with`, out);
        }
      }
      if (typeof s.run === 'string' && BAD_RUN.test(s.run))
        out.push(`${label}: run: must not fetch/checkout PR code, use curl/wget, or write GITHUB_ENV/GITHUB_PATH`);
      if (isObj(s.env))
        for (const [k, v] of Object.entries(s.env))
          if (typeof v === 'string')
            for (const e of exprs(v))
              if (!ENV_EXPRS.has(squash(e))) out.push(`${label}: env ${k} may not use expression "${e.trim()}"`);
    });
    if (checkouts !== 1) out.push(`Job "${id}" must contain exactly one actions/checkout step`);
  }

  return [...new Set(out)];
}
