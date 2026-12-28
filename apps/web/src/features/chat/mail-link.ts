// Windows and some mail apps cut longer links off, without telling anyone.
const LONGEST_LINK = 1900;

/**
 * A link that opens the person's own mail app with the draft in it. The person sends it
 * there. Undefined if the draft is too long for a link.
 */
export function mailLink(draft: {
  to: string;
  subject: string;
  text: string;
}): string | undefined {
  // Everything is encoded, so a text with "&bcc=" in it stays a text.
  const encode = (value: string) => encodeURIComponent(value.toWellFormed());
  const to = encode(draft.to).replace('%40', '@');
  const body = encode(draft.text.replace(/\r?\n/g, '\r\n')); // As the standard asks.
  const link = `mailto:${to}?subject=${encode(draft.subject)}&body=${body}`;
  return link.length <= LONGEST_LINK ? link : undefined;
}
