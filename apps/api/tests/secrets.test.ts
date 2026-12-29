import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { findSecret } from '../src/modules/memories/secrets.js';

// Put together here, so that nothing in this file looks like a real key to a scanner.
const letters = 'abcdefghij0123456789';

describe('texts that look like a secret', () => {
  it.each([
    ['My password is hunter', 'a password'],
    ['Wifi password: blue-house', 'a password'],
    ['The password for my mail is sunshine', 'a password'],
    ['passcode 4711', 'a password'],
    ['postgres://ada:letmein@db.example.com', 'a password'],
    ['My PIN is 1234', 'a PIN'],
    ['cvv 123', 'a PIN'],
    ['My API key is abc', 'an access key'],
    ['recovery code: 11-22', 'an access key'],
    [`Use sk-${letters}`, 'an access key'],
    [`ghp_${letters}`, 'an access key'],
    [`AKIA${letters.toUpperCase().slice(0, 16)}`, 'an access key'],
    [`-----BEGIN ${'RSA'} PRIVATE KEY-----`, 'a private key'],
    ['4111 1111 1111 1111', 'a card number'],
    ['Card 4111-1111-1111-1111 12/28', 'a card number'],
    ['id 12 4111111111111111, thanks', 'a card number'],
    ['3782 822463 10005', 'a card number'],
    ['４１１１ １１１１ １１１１ １１１１', 'a card number'],
    ['4111\u200B1111\u200B1111\u200B1111', 'a card number'],
    ['0123456789abcdef0123456789abcdef', 'a key or a password'],
  ])('finds %j', (text, kind) => {
    expect(findSecret(text)).toBe(kind);
  });

  it('finds nearly every random key without a name', () => {
    const keys = Array.from({ length: 300 }, () => randomBytes(32).toString('base64url'));
    const missed = keys.filter((key) => !findSecret(`Note: ${key}`));
    expect(missed.length).toBeLessThan(5);
  });
});

describe('ordinary texts', () => {
  it.each([
    'I am preparing for AI engineer interviews',
    'I want to learn about password security in 2027',
    'My project is a password manager, and the goal is to finish it in May',
    'I like short answers with an example in Python 3.13',
    'My project is at https://example.com/AI-Engineer-Interview-Preparation-2027',
    'Call me on +49 170 1234567',
    'Order 1234567890123456 is not a card number',
    'I pin my notes to the wall',
    'The key to good sleep is a dark room',
    'Ich lerne für die Donaudampfschifffahrtsgesellschaft',
    'मैं 2027 में नौकरी बदलना चाहता हूँ',
  ])('lets %j through', (text) => {
    expect(findSecret(text)).toBeUndefined();
  });
});
