import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, IconButton } from '../../components/controls';

const SHOW_RESULT_MS = 2000;

interface CopyButtonProps {
  label: string;
  getText: () => string;
  /** Shows the label as words, instead of only an icon. */
  hasWords?: boolean;
}

export function CopyButton({ label, getText, hasWords = false }: CopyButtonProps) {
  const [result, setResult] = useState<'copied' | 'failed'>();

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), SHOW_RESULT_MS);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(getText());
      setResult('copied');
    } catch {
      setResult('failed'); // The browser may forbid it.
    }
  }

  const icon = result === 'copied' ? Check : Copy;
  return (
    <span className="flex items-center">
      {hasWords ? (
        <Button icon={icon} onClick={() => void copy()}>
          {label}
        </Button>
      ) : (
        <IconButton icon={icon} label={label} size="small" onClick={() => void copy()} />
      )}
      <span role="status" className="text-sm text-soft not-empty:pl-2">
        {result === 'copied' && 'Copied'}
        {result === 'failed' && 'Not copied. Select the text instead.'}
      </span>
    </span>
  );
}
