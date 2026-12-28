import { Search, type LucideIcon } from 'lucide-react';
import { useId, type ButtonHTMLAttributes } from 'react';

const KINDS = {
  primary:
    'bg-linear-to-r from-[#3568e6] to-[#5a5fee] text-white shadow-[0_8px_26px_-12px_#4c86ff] hover:brightness-110',
  quiet: 'glass text-ink hover:border-line-bright',
  danger: 'border border-bad/35 bg-bad/10 text-bad hover:bg-bad/20',
};

/** The look of a button, for links that should look like one too. */
export const buttonLook = (kind: keyof typeof KINDS) =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 font-medium whitespace-nowrap transition-[filter,border-color,background-color] disabled:opacity-50 ${KINDS[kind]}`;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: keyof typeof KINDS;
  icon?: LucideIcon;
};

export function Button(props: ButtonProps) {
  const { kind = 'quiet', icon: Icon, children, className = '', ...rest } = props;
  return (
    <button type="button" {...rest} className={`${buttonLook(kind)} ${className}`}>
      {Icon && <Icon className="size-4.5 shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

/** A button without words. The label is for screen readers and the mouse pointer. */
export function IconButton(props: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  size?: 'normal' | 'small';
}) {
  const { icon: Icon, label, onClick, size = 'normal' } = props;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex shrink-0 items-center justify-center rounded-lg text-soft transition-colors hover:bg-white/7 hover:text-ink ${size === 'small' ? 'size-9' : 'size-10'}`}
    >
      <Icon className={size === 'small' ? 'size-4' : 'size-5'} aria-hidden="true" />
    </button>
  );
}

/** A row of options where exactly one is chosen. */
export function Choice<T extends string>(props: {
  label: string;
  /** What is saved, and the words that people see. */
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  const options = Object.entries(props.options) as [T, string][];
  return (
    <fieldset className="glass flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl p-1">
      <legend className="sr-only">{props.label}</legend>
      {options.map(([value, label]) => (
        <label
          key={value}
          className={`flex min-h-9 cursor-pointer items-center rounded-lg border px-3 text-sm whitespace-nowrap has-focus-visible:outline-2 has-focus-visible:outline-cyan ${props.value === value ? 'border-line-bright bg-white/9 text-ink' : 'border-transparent text-soft hover:text-ink'}`}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={props.value === value}
            onChange={() => props.onChange(value)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export function SearchField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{props.label}</span>
      <Search
        className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-soft"
        aria-hidden="true"
      />
      <input
        type="search"
        placeholder={props.label}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        className="field pl-11!"
      />
    </label>
  );
}

/** Links inside a text, and small buttons that look like one. */
export const LINK = 'font-medium text-cyan hover:underline';
