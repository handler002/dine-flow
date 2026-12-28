import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('Lightweight /api/v1/ping Keep-Alive Route', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 200 ok without querying Postgres', async () => {
    const [{ createApp }, { prisma }] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/prisma.js'),
    ]);
    const rawSpy = vi.spyOn(prisma, '$queryRaw');

    const app = createApp();
    const res = await request(app).get('/api/v1/ping');

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.timestamp).toBe('string');
    expect(rawSpy).not.toHaveBeenCalled();
  });
});
