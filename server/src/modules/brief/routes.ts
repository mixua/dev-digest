import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BriefResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { BriefService } from './service.js';

/**
 * GET  /pulls/:id/brief — cached brief (never calls the LLM)
 * POST /pulls/:id/brief — generate/regenerate (one LLM call; rate-limited per workspace)
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/pulls/:id/brief',
    { schema: { params: IdParams, response: { 200: BriefResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return new BriefService(app.container, req.log).get(workspaceId, req.params.id);
    },
  );

  app.post(
    '/pulls/:id/brief',
    {
      schema: { params: IdParams, response: { 200: BriefResponse } },
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
          keyGenerator: async (req: import('fastify').FastifyRequest) =>
            (await getContext(app.container, req)).workspaceId,
        },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return new BriefService(app.container, req.log).generate(workspaceId, req.params.id);
    },
  );
}
