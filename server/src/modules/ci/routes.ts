import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CiExport,
  CiExportInput,
  CiInstallation,
  CiPreview,
  CiPreviewInput,
  CiRefreshResult,
  CiRun,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { CiExportService } from './export-service.js';
import { CiIngestService } from './ingest-service.js';

/** CI export + run ingest. Handlers: getContext → one service call (no body logging). */
export default async function ciRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const exporter = new CiExportService(app.container);
  const ingest = new CiIngestService(app.container, undefined, app.log);
  const ws = async (req: Parameters<typeof getContext>[1]) =>
    (await getContext(app.container, req)).workspaceId;

  app.post(
    '/agents/:id/ci/preview',
    { schema: { params: IdParams, body: CiPreviewInput, response: { 200: CiPreview } } },
    async (req) => exporter.preview(await ws(req), req.params.id, req.body),
  );

  app.post(
    '/agents/:id/export-ci',
    { schema: { params: IdParams, body: CiExportInput, response: { 200: CiExport } } },
    async (req) => exporter.export(await ws(req), req.params.id, req.body),
  );

  app.get(
    '/agents/:id/ci-installations',
    { schema: { params: IdParams, response: { 200: z.array(CiInstallation) } } },
    async (req) => exporter.listInstallations(await ws(req), req.params.id),
  );

  app.get(
    '/agents/:id/ci-runs',
    { schema: { params: IdParams, response: { 200: z.array(CiRun) } } },
    async (req) => ingest.listRuns(await ws(req), { agentId: req.params.id }),
  );

  app.get(
    '/ci/runs',
    { schema: { response: { 200: z.array(CiRun) } } },
    async (req) => ingest.listRuns(await ws(req)),
  );

  // No payload: bodiless POST arrives as null; body is never read.
  app.post(
    '/ci/refresh',
    { schema: { body: z.unknown().nullish(), response: { 200: CiRefreshResult } } },
    async (req) => ingest.refresh(await ws(req)),
  );
}
