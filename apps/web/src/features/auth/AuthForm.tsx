import type { Credentials } from '@assistant/contracts';
import { useMutation } from '@tanstack/react-query';
import type { FormEvent, ReactNode } from 'react';
import { Navigate } from 'react-router';
import { logIn } from '../../shared/auth-client';
import { ApiRequestError } from '../../shared/http';
import { useSession } from '../../shared/session-store';

interface AuthFormProps {
  title: string;
  submitLabel: string;
  /** The API address that receives the email and password. */
  path: '/auth/login' | '/auth/register';
  /** Tells password managers whether to fill in a password or suggest a new one. */
  passwordKind: 'current-password' | 'new-password';
  passwordHint?: string;
  notice?: string;
  children: ReactNode;
}

/** The form that login and registration share. Both end with a session. */
export function AuthForm(props: AuthFormProps) {
  const session = useSession((state) => state.session);
  const { mutate, error, isPending } = useMutation({
    mutationFn: (credentials: Credentials) => logIn(props.path, credentials),
  });

  // Also runs right after a successful submit, because `logIn` changes the session.
  if (session) return <Navigate to="/" replace />;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); // Otherwise the browser reloads the page.
    const form = new FormData(event.currentTarget);
    mutate({ email: String(form.get('email')), password: String(form.get('password')) });
  }

  return (
    <section className="mx-auto w-full max-w-sm px-5 py-12 sm:py-20">
      <h1 className="text-3xl font-semibold tracking-tight">{props.title}</h1>
      {props.notice && <p className="mt-3 text-muted">{props.notice}</p>}

      <form onSubmit={submit} className="mt-8 space-y-5">
        <Field label="Email" name="email" type="email" autoComplete="username" />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={props.passwordKind}
          minLength={props.passwordKind === 'new-password' ? 12 : undefined}
          maxLength={128}
          hint={props.passwordHint}
        />
        {error && (
          <p role="alert" className="text-bad">
            {messageFor(error)}
          </p>
        )}
        <button
          type="submit"
          disabled={isPending}
          className="w-full cursor-pointer rounded-lg bg-accent px-4 py-2.5 font-medium text-canvas transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-60"
        >
          {props.submitLabel}
        </button>
      </form>

      <p className="mt-6 text-sm text-muted">{props.children}</p>
    </section>
  );
}

interface FieldProps {
  label: string;
  name: string;
  type: string;
  autoComplete: string;
  minLength?: number;
  maxLength?: number;
  hint?: string;
}

function Field({ label, hint, ...input }: FieldProps) {
  const hintId = hint && `${input.name}-hint`;
  return (
    <div>
      <label htmlFor={input.name} className="font-medium">
        {label}
      </label>
      <input
        {...input}
        id={input.name}
        required
        aria-describedby={hintId}
        className="mt-1.5 w-full rounded-lg border border-line bg-panel px-3 py-2.5"
      />
      {hint && (
        <p id={hintId} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Our API writes messages for people. Anything else means we never reached it. */
function messageFor(error: Error): string {
  if (error instanceof ApiRequestError) return error.message;
  return 'The server cannot be reached. Please try again.';
}
