import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

const valid = {
  MONGODB_URI: 'mongodb://localhost:27017',
  AI_SERVICE_URL: 'http://localhost:8000',
  ACCESS_TOKEN_SECRET: 'x'.repeat(32),
  AI_SERVICE_SECRET: 'y'.repeat(32),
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
    ['ACCESS_TOKEN_SECRET', 'missing', undefined],
    ['ACCESS_TOKEN_SECRET', 'empty', ''],
    ['ACCESS_TOKEN_SECRET', 'short', 'hunter2'],
    ['AI_SERVICE_SECRET', 'missing', undefined],
    ['AI_SERVICE_SECRET', 'empty', ''],
    ['AI_SERVICE_SECRET', 'short', 'hunter2'],
  ])('refuses to start when %s is %s', (name, _problem, secret) => {
    const load = () => loadEnv({ ...valid, [name]: secret });
    expect(load).toThrow(new RegExp(name));
    expect(load).not.toThrow(/hunter2/);
  });
});
