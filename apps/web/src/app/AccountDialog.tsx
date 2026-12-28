import { Dialog } from '../components/Dialog';
import { LogoutButton } from '../features/auth/LogoutButton';
import { useSession } from '../shared/session-store';
import { ThemeChoice } from './ThemeChoice';

export function AccountDialog({ onClose }: { onClose: () => void }) {
  const email = useSession((state) => state.session?.user.email);

  return (
    <Dialog title="Account" onClose={onClose}>
      <p className="text-sm text-soft">Logged in as</p>
      <p className="font-medium break-words">{email}</p>
      <div className="mt-5 flex items-center justify-between gap-4 border-y border-line py-4">
        <span>Theme</span>
        <ThemeChoice />
      </div>
      <div className="mt-5">
        <LogoutButton />
      </div>
    </Dialog>
  );
}
