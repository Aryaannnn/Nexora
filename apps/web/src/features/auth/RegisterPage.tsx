import { Link } from 'react-router';
import { LINK } from '../../components/controls';
import { AuthForm } from './AuthForm';

export function RegisterPage() {
  return (
    <AuthForm
      title="Create an account"
      submitLabel="Create account"
      path="/auth/register"
      passwordKind="new-password"
      passwordHint="At least 12 characters. A few random words work well."
    >
      Already have an account?{' '}
      <Link to="/login" className={LINK}>
        Log in
      </Link>
    </AuthForm>
  );
}
