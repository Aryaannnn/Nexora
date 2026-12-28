import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { IconButton } from '../../components/controls';

const SHOW_RESULT_MS = 2000;

export function CopyButton(props: { label: string; getText: () => string }) {
  const [result, setResult] = useState<'copied' | 'failed'>();

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), SHOW_RESULT_MS);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(props.getText());
      setResult('copied');
    } catch {
      setResult('failed'); // The browser may forbid it.
    }
  }

  return (
    <span className="flex items-center">
      <IconButton
        icon={result === 'copied' ? Check : Copy}
        label={props.label}
        size="small"
        onClick={() => void copy()}
      />
      <span role="status" className="text-sm text-soft">
        {result === 'copied' && 'Copied'}
        {result === 'failed' && 'Not copied. Select the text instead.'}
      </span>
    </span>
  );
}
