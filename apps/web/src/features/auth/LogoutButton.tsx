import { useMutation } from '@tanstack/react-query';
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
        <span role="alert" className="text-sm text-bad">
          Not logged out. Try again.
        </span>
      )}
      <button
        type="button"
        onClick={() => mutate()}
        disabled={isPending}
        className="cursor-pointer rounded-lg px-2 py-2 text-sm whitespace-nowrap text-muted sm:px-3 transition-colors hover:bg-line/50 hover:text-ink disabled:cursor-default disabled:opacity-60"
      >
        Log out
      </button>
    </>
  );
}
