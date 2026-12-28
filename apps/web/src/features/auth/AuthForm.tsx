import type { Credentials } from '@assistant/contracts';
import { useMutation } from '@tanstack/react-query';
import type { FormEvent, ReactNode } from 'react';
import { Navigate } from 'react-router';
import { Button } from '../../components/controls';
import { Orb } from '../../components/Orb';
import { Particles } from '../../components/Particles';
import { logIn } from '../../shared/auth-client';
import { messageFor } from '../../shared/http';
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
    <div className="relative min-h-full">
      <Particles />
      <section className="relative mx-auto w-full max-w-md px-4 pb-10">
        <Orb className="mx-auto -mb-4 w-40" />
        <p className="text-center text-2xl font-semibold tracking-tight">
          Your Mind. Amplified.
        </p>

        <div className="glass mt-6 rounded-3xl p-6 sm:p-8">
          <h1 className="text-xl font-semibold">{props.title}</h1>
          {props.notice && <p className="mt-2 text-warn">{props.notice}</p>}

          <form onSubmit={submit} className="mt-5 space-y-5">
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
            <Button type="submit" kind="primary" disabled={isPending} className="w-full">
              {props.submitLabel}
            </Button>
          </form>

          <p className="mt-6 text-sm text-soft">{props.children}</p>
        </div>
      </section>
    </div>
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
        className="field mt-1.5"
      />
      {hint && (
        <p id={hintId} className="mt-1.5 text-sm text-soft">
          {hint}
        </p>
      )}
    </div>
  );
}
