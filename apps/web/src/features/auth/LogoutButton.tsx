import { useMutation } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { Button } from '../../components/controls';
import { logOut } from '../../shared/auth-client';
import { useSession } from '../../shared/session-store';

/** Shown only to someone who is logged in. */
export function LogoutButton() {
  const isLoggedIn = useSession((state) => state.session !== null);
  const { mutate, isPending, isError } = useMutation({ mutationFn: logOut });
  if (!isLoggedIn) return null;

  return (
    <>
      {isError && (
        <p role="alert" className="mb-3 text-sm text-bad">
          Not logged out. Try again.
        </p>
      )}
      <Button
        icon={LogOut}
        onClick={() => mutate()}
        disabled={isPending}
        className="w-full"
      >
        Log out
      </Button>
    </>
  );
}
