import { Search, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: 'primary' | 'quiet' | 'danger';
  icon?: LucideIcon;
};

const KINDS = {
  primary:
    'bg-linear-to-r from-[#3f78f2] to-[#5a63f0] text-white shadow-[0_8px_26px_-12px_#4c86ff] hover:brightness-112',
  quiet: 'glass text-ink hover:border-line-bright',
  danger: 'border border-bad/35 bg-bad/10 text-bad hover:bg-bad/18',
};

export function Button({ kind = 'quiet', icon: Icon, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 font-medium transition-[filter,border-color,background-color] disabled:opacity-45 ${KINDS[kind]} ${rest.className ?? ''}`}
    >
      {Icon && <Icon className="size-4.5 shrink-0" />}
      {children}
    </button>
  );
}

export function IconButton(props: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  size?: 'small' | 'normal';
  disabled?: boolean;
  className?: string;
}) {
  const { icon: Icon, label, size = 'normal' } = props;
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={label}
      title={label}
      className={`flex shrink-0 items-center justify-center rounded-lg text-soft transition-colors hover:bg-white/7 hover:text-ink disabled:opacity-40 ${
        size === 'small' ? 'size-8' : 'size-10'
      } ${props.className ?? ''}`}
    >
      <Icon className={size === 'small' ? 'size-4' : 'size-5'} />
    </button>
  );
}

export function Switch(props: {
  label: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.isOn}
      aria-label={props.label}
      onClick={() => props.onChange(!props.isOn)}
      className={`flex h-7 w-12 shrink-0 items-center rounded-full border px-1 transition-colors ${
        props.isOn
          ? 'justify-end border-electric bg-electric/70'
          : 'justify-start border-line-bright bg-white/5'
      }`}
    >
      <motion.span layout className="size-4.5 rounded-full bg-white" />
    </button>
  );
}

/** A few options in a row, of which one is chosen. */
export function Choice<T extends string>(props: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      className="glass flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl p-1"
    >
      {props.options.map((option) => {
        const isChosen = option === props.value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={isChosen}
            onClick={() => props.onChange(option)}
            className={`relative min-h-9 rounded-lg px-3.5 text-[0.95rem] whitespace-nowrap transition-colors ${
              isChosen ? 'text-ink' : 'text-soft hover:text-ink'
            }`}
          >
            {isChosen && (
              <motion.span
                layoutId={id}
                className="absolute inset-0 rounded-lg border border-line-bright bg-white/9"
              />
            )}
            <span className="relative">{option}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SearchField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="relative block w-full">
      <span className="sr-only">{props.label}</span>
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-soft" />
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

/** The frame of every screen except home, chat and voice. */
export function Page(props: {
  title: string;
  intro: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-10">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <h1 className="text-[1.9rem] leading-tight font-semibold tracking-tight">
              {props.title}
            </h1>
            <p className="mt-1.5 max-w-xl text-soft">{props.intro}</p>
          </div>
          {props.action}
        </header>
        <div className="mt-7">{props.children}</div>
      </div>
    </div>
  );
}
