import { Link } from 'react-router';
import { LINK } from '../components/controls';

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-2xl px-5 py-20">
      <h1 className="text-3xl font-semibold tracking-tight">This page does not exist</h1>
      <Link to="/" className={`mt-4 inline-block ${LINK}`}>
        Go to the start page
      </Link>
    </section>
  );
}
