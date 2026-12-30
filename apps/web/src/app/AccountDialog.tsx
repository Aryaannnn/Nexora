import { Activity, Brain } from 'lucide-react';
import { Link } from 'react-router';
import { Dialog } from '../components/Dialog';
import { LogoutButton } from '../features/auth/LogoutButton';
import { useSession } from '../shared/session-store';
import { ReadAloudChoice } from './ReadAloudChoice';
import { ThemeChoice } from './ThemeChoice';

interface AccountDialogProps {
  canLogOut: boolean;
  hasMemory: boolean;
  canSpeak: boolean;
  onClose: () => void;
}

export function AccountDialog(props: AccountDialogProps) {
  const { canLogOut, hasMemory, canSpeak, onClose } = props;
  const email = useSession((state) => state.session?.user.email);

  return (
    <Dialog title="Account" onClose={onClose}>
      <p className="text-sm text-soft">Logged in as</p>
      <p className="font-medium break-words">{email}</p>
      <div className="mt-5 flex items-center justify-between gap-4 border-y border-line py-4">
        <span>Theme</span>
        <ThemeChoice />
      </div>
      {canSpeak && <ReadAloudChoice />}
      {/* There is no room for these in the bar on a phone. */}
      {hasMemory && (
        <Link
          to="/memory"
          onClick={onClose}
          className="flex min-h-12 items-center gap-2 border-b border-line md:hidden"
        >
          <Brain className="size-4.5 text-soft" aria-hidden="true" />
          Memory
        </Link>
      )}
      <Link
        to="/status"
        onClick={onClose}
        className="flex min-h-12 items-center gap-2 border-b border-line md:hidden"
      >
        <Activity className="size-4.5 text-soft" aria-hidden="true" />
        System status
      </Link>
      {canLogOut && (
        <div className="mt-5">
          <LogoutButton />
        </div>
      )}
    </Dialog>
  );
}
