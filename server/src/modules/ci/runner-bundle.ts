import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CiFile } from '@devdigest/shared';

export const RUNNER_DIR = '.devdigest/runner';

export class RunnerBundleMissingError extends Error {
  constructor() {
    super('Run `cd agent-runner && pnpm build` first.');
    this.name = 'RunnerBundleMissingError';
  }
}

const DEFAULT_DIR = fileURLToPath(new URL('../../../../agent-runner/dist/', import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

/** Every file under agent-runner/dist as read-only `.devdigest/runner/*` entries (AC-10, AC-21). */
export function readRunnerBundle(dir: string = DEFAULT_DIR): { files: CiFile[]; bytes: number } {
  if (!existsSync(join(dir, 'index.js'))) throw new RunnerBundleMissingError();
  const files = walk(dir)
    .sort()
    .map((abs): CiFile => ({
      path: `${RUNNER_DIR}/${relative(dir, abs).split(sep).join('/')}`,
      contents: readFileSync(abs, 'utf8'),
      editable: false,
    }));
  return { files, bytes: files.reduce((n, f) => n + Buffer.byteLength(f.contents), 0) };
}
