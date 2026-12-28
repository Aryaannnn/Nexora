import { Link } from 'react-router';
import { useSession } from '../../shared/session-store';
import { AuthForm } from './AuthForm';

export function LoginPage() {
  const hasExpired = useSession((state) => state.hasExpired);

  return (
    <AuthForm
      title="Log in"
      submitLabel="Log in"
      path="/auth/login"
      passwordKind="current-password"
      notice={hasExpired ? 'Your session has ended. Please log in again.' : undefined}
    >
      No account yet?{' '}
      <Link to="/register" className="font-medium text-accent hover:underline">
        Create one
      </Link>
    </AuthForm>
  );
}
