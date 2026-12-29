/** Names that always mean this computer, or our own AI service inside Docker. */
const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
  'host.docker.internal',
  'ai',
]);

export const isLocalAddress = (address: string | URL): boolean =>
  LOCAL_HOSTS.has(new URL(address).hostname);
