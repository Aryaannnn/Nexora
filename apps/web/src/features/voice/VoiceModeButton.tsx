import { AudioLines } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button, IconButton } from '../../components/controls';
import { rememberClick } from './open-click';

/** Opens voice mode, in this chat or in a new one. */
export function VoiceModeButton(props: { chatId?: string; isSmall?: boolean }) {
  const { chatId, isSmall } = props;
  const navigate = useNavigate();
  function open() {
    rememberClick();
    void navigate(chatId ? `/voice/${chatId}` : '/voice');
  }
  return isSmall ? (
    <IconButton icon={AudioLines} label="Voice mode" onClick={open} />
  ) : (
    <Button icon={AudioLines} onClick={open} className="mt-5 rounded-full! px-5">
      Voice mode
    </Button>
  );
}
