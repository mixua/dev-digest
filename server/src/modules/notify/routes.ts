import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getContext } from '../_shared/context.js';
import { NOTIFY_CONFIG } from './config.js';

const PreviewBody = z.object({ url: z.string(), event: z.string() });

let lastCall = 0;

export default async function notifyRoutes(app: FastifyInstance) {
  // Preview what a subscriber endpoint returns for a sample event.
  app.post('/notify/preview', async (req, reply) => {
    await getContext(app.container, req);
    const body = PreviewBody.parse(req.body);
    const res = await fetch(body.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': NOTIFY_CONFIG.userAgent },
      body: JSON.stringify({ event: body.event, sample: true }),
    });
    return reply.send({ status: res.status, body: await res.text() });
  });

  // Manual re-delivery, throttled to one call per second.
  app.post('/notify/redeliver', async (req, reply) => {
    await getContext(app.container, req);
    const now = Date.now();
    if (now - lastCall < 1_000) {
      return reply.code(429).send({ error: { code: 'rate_limited', message: 'Too many requests' } });
    }
    lastCall = now;
    return reply.code(202).send({ ok: true });
  });
}
