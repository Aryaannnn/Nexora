import type { User } from '@assistant/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../shared/api-client';
import { useSession } from '../../shared/session-store';

export function HomePage() {
  const userId = useSession((state) => state.session?.user.id);
  const { data, error } = useQuery({
    // The ID keeps one person's cached answer from being shown to the next.
    queryKey: ['me', userId],
    queryFn: ({ signal }) => apiGet<User>('/me', signal),
    retry: false,
  });

  return (
    <section className="mx-auto w-full max-w-2xl px-5 py-12 sm:py-20">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Welcome</h1>
      {data && (
        <p className="mt-3 text-muted">
          You are logged in as <strong className="text-ink">{data.email}</strong>.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-bad">
          Your account could not be loaded. Please try again.
        </p>
      )}
      <p className="mt-3 text-muted">Chat arrives here in milestone 3.</p>
    </section>
  );
}
