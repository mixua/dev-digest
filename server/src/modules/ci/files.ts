import type { Agent, CiExportInput, CiFile, Skill } from '@devdigest/shared';
import { workflowInsecure } from './errors.js';
import { buildManifest } from './manifest.js';
import { readRunnerBundle } from './runner-bundle.js';
import { slugify, uniqueSlugs } from './slug.js';
import { generateWorkflow, WORKFLOW_PATH } from './workflow.js';

type Options = Pick<CiExportInput, 'post_as' | 'triggers' | 'ci_fail_on' | 'workflow_override'>;

/** Assemble the exported file set (runner files returned separately). Reads no secrets. */
export function buildFileSet(input: {
  agent: Agent;
  /** Linked skills in link order; disabled ones are skipped. */
  skills: Skill[];
  options: Options;
  runnerDir?: string;
}) {
  const { agent, options } = input;
  const enabled = input.skills.filter((s) => s.enabled);
  const skillSlugs = uniqueSlugs(enabled.map((s) => s.name), 'skill');
  const manifest = buildManifest(agent, skillSlugs, options.ci_fail_on);
  const runner = readRunnerBundle(input.runnerDir);
  const workflowGenerated = generateWorkflow({ triggers: options.triggers, postAs: options.post_as });
  const norm = (v: string) => v.replace(/\r\n/g, '\n').trimEnd();
  if (options.workflow_override !== undefined && norm(options.workflow_override) !== norm(workflowGenerated)) {
    throw workflowInsecure(['Workflow edits are not supported — change triggers and post-as in Configure.']);
  }
  const workflow = workflowGenerated;

  const files: CiFile[] = [
    { path: `.devdigest/agents/${slugify(agent.name, 'agent')}.yaml`, contents: manifest.yaml, editable: false },
    ...enabled.map((s, i): CiFile => ({
      path: `.devdigest/skills/${skillSlugs[i]}.md`,
      contents: s.body,
      editable: false,
    })),
    { path: '.devdigest/memory.jsonl', contents: '', editable: false },
    { path: WORKFLOW_PATH, contents: workflow, editable: false },
  ];
  return {
    files,
    runnerFiles: runner.files,
    runner: { files: runner.files.length, bytes: runner.bytes },
    workflowGenerated,
    workflow,
    manifest,
  };
}
