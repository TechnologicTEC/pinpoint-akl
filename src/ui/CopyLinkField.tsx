import { useId, useRef, useState } from 'react';
import { Button } from './Button';

type CopyLinkFieldProps = {
  label: string;
  link: string;
  buttonText: string;
  /** The copy button's `data-testid`. */
  testId?: string;
};

/** A link to send, in a field for browsers that refuse the clipboard. */
export function CopyLinkField({ label, link, buttonText, testId }: CopyLinkFieldProps) {
  const fieldId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage('Link copied.');
    } catch {
      fieldRef.current?.focus();
      fieldRef.current?.select();
      setMessage('The link is selected. Copy it from the box.');
    }
  }

  return (
    <div className="mt-4">
      <label htmlFor={fieldId} className="block font-extrabold">
        {label}
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          ref={fieldRef}
          id={fieldId}
          readOnly
          value={link}
          className="min-h-11 min-w-0 flex-1 basis-56 rounded-control border border-line-strong bg-sunken px-3 text-ink"
        />
        <Button variant="secondary" data-testid={testId} onClick={() => void copy()}>
          {buttonText}
        </Button>
      </div>
      {/* Always here, so that what appears in it is read out. */}
      <p role="status" className="mt-1 text-sm text-ink-muted">
        {message}
      </p>
    </div>
  );
}
