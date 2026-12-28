import healthReportSchema from '@assistant/contracts/schemas/health-report.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { checkHealth } from '../src/modules/health/health.service.js';
import { buildApp, down, frozen, silentLogger, up } from './helpers.js';

const matchesContract = new Ajv2020({
  formats: { 'date-time': (value: string) => !Number.isNaN(Date.parse(value)) },
}).compile(healthReportSchema);

describe('GET /health/live', () => {
  it('answers 200 even when every dependency is down', async () => {
    const app = buildApp({ mongo: down('mongodb'), aiService: down('ai-service') });
    await request(app).get('/health/live').expect(200, { status: 'ok' });
  });
});

describe('GET /health/ready', () => {
  it('answers 200 when required dependencies work', async () => {
    const response = await request(buildApp()).get('/health/ready').expect(200);
    expect(response.body.status).toBe('ok');
  });

  it('answers 503 when the database is down', async () => {
    const app = buildApp({ mongo: down('mongodb') });
    const response = await request(app).get('/health/ready').expect(503);
    expect(response.body.status).toBe('degraded');
  });

  it('stays ready when only the AI service is down', async () => {
    await request(buildApp({ aiService: down('ai-service') }))
      .get('/health/ready')
      .expect(200);
  });
});

describe('GET /api/v1/status', () => {
  it('reports a failed AI service, using the shared contract', async () => {
    const app = buildApp({ aiService: down('ai-service') });
    const response = await request(app).get('/api/v1/status').expect(200);

    expect(matchesContract(response.body), JSON.stringify(matchesContract.errors)).toBe(
      true,
    );
    expect(response.body.status).toBe('degraded');
    expect(response.body.checks).toContainEqual(
      expect.objectContaining({ name: 'ai-service', status: 'down' }),
    );
  });

  it('does not reveal why a dependency failed', async () => {
    const app = buildApp({ mongo: down('mongodb') });
    const response = await request(app).get('/api/v1/status');
    expect(response.text).not.toMatch(/ECONNREFUSED|\.internal/);
  });
});

describe('checkHealth', () => {
  it('gives up on a frozen dependency', async () => {
    const report = await checkHealth(
      [up('ai-service'), frozen('mongodb')],
      silentLogger,
      20,
    );
    expect(report.checks.map((check) => check.status)).toEqual(['up', 'down']);
  });
});
