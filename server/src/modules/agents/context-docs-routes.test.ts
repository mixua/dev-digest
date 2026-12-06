import { describe, it, expect, vi } from 'vitest';
import Fastify from 'fastify';
import { validatorCompiler, serializerCompiler } from 'fastify-type-provider-zod';

const setContextDocs = vi.fn().mockResolvedValue({ id: 'x' });
vi.mock('./service.js', () => ({ AgentsService: class { setContextDocs = setContextDocs; } }));
const { default: routes } = await import('./routes.js');

const ID = '11111111-1111-4111-8111-111111111111';

async function put(paths: string[]) {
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
  return app.inject({ method: 'PUT', url: `/agents/${ID}/context-docs`, payload: { paths } });
}

describe('PUT /agents/:id/context-docs path validation', () => {
  it.each([['../a.md'], ['/etc/a.md'], ['.git/config'], ['.env'], ['src/x.ts'], ['.git/a.md']])(
    'rejects %s with 422 (ValidationError)',
    async (p) => {
      setContextDocs.mockClear();
      const res = await put(['docs/ok.md', p]);
      expect(res.statusCode).toBe(422);
      expect(setContextDocs).not.toHaveBeenCalled();
    },
  );

  it('accepts relative .md paths', async () => {
    const res = await put(['docs/a.md', 'README.MD']);
    expect(res.statusCode).toBe(200);
  });
});
