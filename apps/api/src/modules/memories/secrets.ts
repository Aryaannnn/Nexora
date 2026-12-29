/** Kinds of access keys that are easy to recognise, because each has a fixed beginning. */
const KNOWN_KEYS = [
  /\bsk-[\w-]{16,}/, // AI services
  /\b[srp]k_(?:live|test)_\w{10,}/, // Stripe
  /\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}/, // GitHub
  /\bglpat-[\w-]{16,}/, // GitLab
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, // Amazon
  /\bAIza[\w-]{30,}/, // Google
  /\bxox[a-z]-[\w-]{10,}/, // Slack
  /\b(?:hf|npm)_\w{20,}/, // Hugging Face, npm
  /\beyJ[\w-]{10,}\.[\w-]{10,}\./, // Login tokens
];

/** "My password is …", "Password for the wifi: …", "password 1234". */
const PASSWORD =
  /\b(?:pass(?:word|code|phrase)|pwd)s?(?:\s+(?:for|to|of|on)\b[^.!?,;]{0,30}?)?(?:\s*(?:\bis\b|[=:])\s*\S|\s+\S*\d)/i;
const PIN = /\b(?:pin|cvv|cvc)\b[^.!?,;]{0,20}?(?<!\d)\d{3,8}(?!\d)/i;
const NAMED_KEY =
  /\b(?:api|access|secret|private|encryption|recovery)[ _-]?(?:key|token|code|secret)s?\s*(?:\bis\b|[=:])\s*\S/i;
const LOGIN_IN_ADDRESS = /:\/\/[^\s/:@]+:[^\s/@]+@/;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY/;

/**
 * Names the kind of secret that a text seems to contain. This only knows typical forms:
 * it misses secrets that look like ordinary words, and it can refuse harmless text.
 */
export function findSecret(text: string): string | undefined {
  // Other forms of the same digits, and invisible characters, must not hide a secret.
  const plain = text.normalize('NFKC').replace(/\p{Cf}/gu, '');

  if (PRIVATE_KEY.test(plain)) return 'a private key';
  if (hasCardNumber(plain)) return 'a card number';
  if (KNOWN_KEYS.some((key) => key.test(plain)) || NAMED_KEY.test(plain)) {
    return 'an access key';
  }
  if (PASSWORD.test(plain) || LOGIN_IN_ADDRESS.test(plain)) return 'a password';
  if (PIN.test(plain)) return 'a PIN';
  if (hasRandomCode(plain)) return 'a key or a password';
  return undefined;
}

/** Looks for 13 to 19 digits, also in groups, that pass the check for card numbers. */
function hasCardNumber(text: string): boolean {
  for (const [run] of text.matchAll(/\d(?:[\s.-]{0,3}\d){12,}/g)) {
    const groups = run.split(/\D+/);
    // The groups next to the number may be something else, such as its expiry date.
    for (let first = 0; first < groups.length; first++) {
      let digits = '';
      for (const group of groups.slice(first)) {
        digits += group;
        if (digits.length > 19) break;
        if (digits.length >= 13 && /^[2-6]/.test(digits) && passesLuhn(digits)) {
          return true;
        }
      }
    }
  }
  return false;
}

/** The last digit of every card number is worked out from the others. */
function passesLuhn(digits: string): boolean {
  const sum = [...digits].reverse().reduce((total, digit, index) => {
    const value = Number(digit) * (index % 2 === 0 ? 1 : 2);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** A long word that jumps between small letters, capitals and digits, as keys do. */
function hasRandomCode(text: string): boolean {
  if (/\b[0-9a-f]{32,}\b/i.test(text)) return true;
  return (text.match(/[\w+=-]{20,}/g) ?? []).some((word) => {
    const kinds = word
      .replace(/[^A-Za-z0-9]/g, '')
      .replace(/[a-z]/g, 'a')
      .replace(/[A-Z]/g, 'A')
      .replace(/\d/g, '0');
    const jumps = (kinds.match(/(.)(?!\1|$)/g) ?? []).length;
    return new Set(kinds).size === 3 && jumps / kinds.length > 0.33;
  });
}
