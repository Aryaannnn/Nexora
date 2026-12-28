import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestContext } from '../src/middleware/request-context.js';
import { buildApp, silentLogger } from './helpers.js';

describe('errors', () => {
  it('uses the shared error shape for unknown addresses', async () => {
    const response = await request(buildApp()).get('/nope').expect(404);
    expect(response.body).toEqual({
      code: 'NOT_FOUND',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('answers 400 for broken JSON', async () => {
    const response = await request(buildApp())
      .post('/api/v1/anything')
      .set('content-type', 'application/json')
      .send('{"broken":')
      .expect(400);
    expect(response.body.code).toBe('INVALID_JSON');
  });

  it('hides the details of unexpected errors', async () => {
    const app = express();
    app.use(requestContext(silentLogger));
    app.get('/bug', async () => {
      throw new Error('password is hunter2');
    });
    app.use(errorHandler);

    const response = await request(app).get('/bug').expect(500);
    expect(response.body.code).toBe('INTERNAL_ERROR');
    expect(response.text).not.toContain('hunter2');
  });

  it('ignores a request ID chosen by the caller', async () => {
    const response = await request(buildApp())
      .get('/health/live')
      .set('x-request-id', 'chosen-by-caller');
    expect(response.headers['x-request-id']).not.toBe('chosen-by-caller');
  });
});
