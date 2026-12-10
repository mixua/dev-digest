import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CreateEvalCaseBody,
  CreateEvalCaseResponse,
  EvalAgentSummaryList,
  EvalCasePreview,
  EvalCaseList,
  EvalCaseRecord,
  EvalDryRunResult,
  EvalSkillSummaryList,
  FindingDryRunBody,
  ManualEvalCaseBody,
  StartEvalRunBody,
  EvalOk,
  EvalRunList,
  EvalSuiteRunDetail,
  StartEvalRunResponse,
  UpdateEvalCaseBody,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { AppError } from '../../platform/errors.js';
import { EvalCaseService } from './case-service.js';
import { EvalDryRunService } from './dry-run-service.js';
import { EvalRunService } from './run-service.js';

// Dry-run = a real model call: 10/min per workspace, app-envelope 429 (B5).
const dryRunLimit = (app: FastifyInstance) => ({
  rateLimit: {
    max: 10,
    timeWindow: '1 minute',
    keyGenerator: async (req: FastifyRequest) => (await getContext(app.container, req)).workspaceId,
    errorResponseBuilder: () => new AppError('rate_limited', 'Too many dry-run requests, retry in a minute', 429),
  },
});

const RecentQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) });

/**
 * Eval suite: cases from findings (preview/create/CRUD), suite runs (start/poll/list),
 * dashboard summaries. Handlers: getContext → one service call.
 */
export default async function evalRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const cases = new EvalCaseService(app.container);
  const runs = new EvalRunService(app.container);
  const dryRuns = new EvalDryRunService(app.container);
  const ws = async (req: Parameters<typeof getContext>[1]) =>
    (await getContext(app.container, req)).workspaceId;

  app.get(
    '/findings/:id/eval-case/preview',
    { schema: { params: IdParams, response: { 200: EvalCasePreview } } },
    async (req) => cases.preview(await ws(req), req.params.id),
  );

  app.post(
    '/findings/:id/eval-case',
    {
      schema: {
        params: IdParams,
        body: CreateEvalCaseBody,
        response: { 200: CreateEvalCaseResponse, 201: CreateEvalCaseResponse },
      },
    },
    async (req, reply) => {
      const out = await cases.create(await ws(req), req.params.id, req.body);
      return reply.code(out.created ? 201 : 200).send(out);
    },
  );

  app.get(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: EvalCaseList } } },
    async (req) => ({ cases: await cases.list(await ws(req), req.params.id) }),
  );

  app.get(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 200: EvalCaseRecord } } },
    async (req) => cases.get(await ws(req), req.params.id),
  );

  app.patch(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: UpdateEvalCaseBody, response: { 200: EvalCaseRecord } } },
    async (req) => cases.update(await ws(req), req.params.id, req.body),
  );

  app.delete(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 200: EvalOk } } },
    async (req) => {
      await cases.delete(await ws(req), req.params.id);
      return { ok: true as const };
    },
  );

  app.post(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, body: StartEvalRunBody.nullish(), response: { 202: StartEvalRunResponse } } },
    async (req, reply) => {
      const { run_id, status } = await runs.start(await ws(req), req.params.id, req.log, {
        case_id: req.body?.case_id,
      });
      return reply.code(202).send({ run_id, status });
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: EvalRunList } } },
    async (req) => ({ runs: await runs.listRuns(await ws(req), req.params.id) }),
  );

  app.get(
    '/eval-runs/:id',
    { schema: { params: IdParams, response: { 200: EvalSuiteRunDetail } } },
    async (req) => runs.getRun(await ws(req), req.params.id),
  );

  app.get(
    '/eval-runs',
    { schema: { querystring: RecentQuery, response: { 200: EvalRunList } } },
    async (req) => ({ runs: await runs.recentRuns(await ws(req), req.query.limit) }),
  );

  app.get(
    '/eval-agents',
    { schema: { response: { 200: EvalAgentSummaryList } } },
    async (req) => ({ agents: await runs.agentSummaries(await ws(req)) }),
  );

  app.post(
    '/findings/:id/eval-case/dry-run',
    {
      schema: { params: IdParams, body: FindingDryRunBody, response: { 200: EvalDryRunResult } },
      config: dryRunLimit(app),
    },
    async (req) => dryRuns.dryRunFinding(await ws(req), req.params.id, req.body),
  );

  for (const kind of ['agent', 'skill'] as const) {
    app.post(
      `/${kind}s/:id/eval-cases`,
      { schema: { params: IdParams, body: ManualEvalCaseBody, response: { 201: EvalCaseRecord } } },
      async (req, reply) =>
        reply.code(201).send(await cases.createManual(await ws(req), { kind, id: req.params.id }, req.body)),
    );
    app.post(
      `/${kind}s/:id/eval-cases/dry-run`,
      {
        schema: { params: IdParams, body: ManualEvalCaseBody, response: { 200: EvalDryRunResult } },
        config: dryRunLimit(app),
      },
      async (req) =>
        kind === 'agent'
          ? dryRuns.dryRunAgent(await ws(req), req.params.id, req.body)
          : dryRuns.dryRunSkill(await ws(req), req.params.id, req.body),
    );
  }

  app.get(
    '/skills/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: EvalCaseList } } },
    async (req) => ({ cases: await cases.list(await ws(req), { kind: 'skill', id: req.params.id }) }),
  );

  app.post(
    '/skills/:id/eval-runs',
    { schema: { params: IdParams, response: { 202: StartEvalRunResponse } } },
    async (req, reply) => {
      const { run_id, status } = await runs.startSkill(await ws(req), req.params.id, req.log);
      return reply.code(202).send({ run_id, status });
    },
  );

  app.get(
    '/skills/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: EvalRunList } } },
    async (req) => ({ runs: await runs.listSkillRuns(await ws(req), req.params.id) }),
  );

  app.get(
    '/eval-skills',
    { schema: { response: { 200: EvalSkillSummaryList } } },
    async (req) => ({ skills: await runs.skillSummaries(await ws(req)) }),
  );
}
