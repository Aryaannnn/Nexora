import { Link } from 'react-router';
import { useSession } from '../../shared/session-store';
import { LINK } from '../../components/controls';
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
      <Link to="/register" className={LINK}>
        Create one
      </Link>
    </AuthForm>
  );
}
