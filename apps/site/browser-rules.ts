/**
 * What the browser may do on the finished pages. "connect-src 'none'" is the important
 * one: scripts cannot send or load any data, not even by mistake.
 */
export const RULES = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self'",
  "media-src 'self'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');
