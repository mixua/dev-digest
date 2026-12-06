import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import { validatorCompiler, serializerCompiler } from 'fastify-type-provider-zod';

const listForRepo = vi.fn();
vi.mock('./service.js', () => ({
  ProjectContextService: class {
    listForRepo = listForRepo;
    readDocument = vi.fn();
    saveDocument = vi.fn();
  },
}));

const { default: routes } = await import('./routes.js');

const ID = '11111111-1111-4111-8111-111111111111';
const payload = {
  documents: [{ path: 'docs/a.md', bucket: 'docs', tokens: 3, used_by_agents: 0 }],
  summary: { clone_available: true, total: 1 },
};

async function makeApp() {
  const app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('container', {
    auth: {
      currentUser: async () => ({ id: 'u1' }),
      currentWorkspace: async () => ({ id: 'ws1' }),
    },
  } as never);
  await app.register(routes);
  return app;
}

describe('project-context /context routes', () => {
  beforeEach(() => listForRepo.mockReset().mockResolvedValue(payload));

  it('GET /repos/:id/context returns the discovery list, workspace-scoped', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/repos/${ID}/context` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(payload);
    expect(listForRepo).toHaveBeenCalledWith('ws1', ID);
  });

  it('POST /repos/:id/context/reindex recomputes and returns the fresh list', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'POST', url: `/repos/${ID}/context/reindex` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(payload);
    expect(listForRepo).toHaveBeenCalledWith('ws1', ID);
  });
});
