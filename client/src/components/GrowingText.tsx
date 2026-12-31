import type { TextareaHTMLAttributes } from 'react';

interface GrowingTextProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
  /** For the text and its invisible copy, so both must break their lines alike. */
  look?: string;
}

/**
 * For every field in which someone writes words about food. Without `autocomplete="off"` and
 * never called "Name": the iPhone then offers the own contact instead of words.
 */
export const WORDS = { autoCorrect: 'on', autoCapitalize: 'sentences', spellCheck: true } as const;

/** A text field that is as tall as its text. An invisible copy of the text gives the height. */
export function GrowingText({ value, className = '', look = 'rounded-[10px] bg-transparent px-1 py-[11px]', ...props }: GrowingTextProps) {
  return (
    <div className={`grid min-w-0 ${className}`}>
      <div aria-hidden="true" className={`invisible col-start-1 row-start-1 leading-[1.4] whitespace-pre-wrap wrap-anywhere ${look}`}>
        {value || props.placeholder}{' '}
      </div>
      <textarea
        rows={1}
        value={value}
        {...WORDS}
        className={`col-start-1 row-start-1 block w-full min-w-0 resize-none overflow-hidden leading-[1.4] wrap-anywhere placeholder:text-braun-leise ${look}`}
        {...props}
      />
    </div>
  );
}
