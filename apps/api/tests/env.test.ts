import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

const valid = {
  MONGODB_URI: 'mongodb://localhost:27017',
  AI_SERVICE_URL: 'http://localhost:8000',
  ACCESS_TOKEN_SECRET: 'x'.repeat(32),
};

describe('loadEnv', () => {
  it('fills in defaults and converts the port to a number', () => {
    expect(loadEnv({ ...valid, PORT: '5000' })).toMatchObject({
      PORT: 5000,
      NODE_ENV: 'development',
      MONGODB_DATABASE: 'assistant',
    });
  });

  it('reports every problem at once', () => {
    expect(() => loadEnv({ PORT: 'abc' })).toThrow(
      /PORT[\s\S]*MONGODB_URI[\s\S]*AI_SERVICE_URL[\s\S]*ACCESS_TOKEN_SECRET/,
    );
  });

  it('never prints the bad value, which may be a secret', () => {
    const load = () => loadEnv({ ...valid, MONGODB_URI: 'postgres://user:hunter2@db' });
    expect(load).toThrow(/MONGODB_URI/);
    expect(load).not.toThrow(/hunter2/);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['short', 'hunter2'],
  ])('refuses to start when the token secret is %s', (_name, secret) => {
    const load = () => loadEnv({ ...valid, ACCESS_TOKEN_SECRET: secret });
    expect(load).toThrow(/ACCESS_TOKEN_SECRET/);
    expect(load).not.toThrow(/hunter2/);
  });
});
