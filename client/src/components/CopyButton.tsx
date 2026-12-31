import { useState } from 'react';
import { Button } from './Button.tsx';

/** Copies a text that is also visible, in case the browser refuses. */
export function CopyButton({ text, label, fallback }: { text: string; label: string; fallback: string }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <>
      <Button look="secondary" onClick={copy}>
        {copied === 'yes' ? 'Kopiert' : label}
      </Button>
      <p role="status" className="mt-2 empty:hidden">
        {copied === 'failed' && fallback}
      </p>
    </>
  );
}
