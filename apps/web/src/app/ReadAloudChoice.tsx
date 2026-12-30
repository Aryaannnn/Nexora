import { Choice } from '../components/controls';
import { useReadAloud } from '../features/speech/read-aloud-setting';

export function ReadAloudChoice() {
  const { isOn, setIsOn } = useReadAloud();
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-4">
      <span>
        Read new answers aloud
        <span className="block text-sm text-soft">Only on this device</span>
      </span>
      <Choice
        label="Read new answers aloud"
        options={{ off: 'Off', on: 'On' }}
        value={isOn ? 'on' : 'off'}
        onChange={(value) => setIsOn(value === 'on')}
      />
    </div>
  );
}
