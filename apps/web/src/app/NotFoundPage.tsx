import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-2xl px-5 py-20">
      <h1 className="text-3xl font-semibold tracking-tight">This page does not exist</h1>
      <Link to="/" className="mt-4 inline-block font-medium text-accent hover:underline">
        Go to the start page
      </Link>
    </section>
  );
}
