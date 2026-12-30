import type { Receipt as ReceiptData } from '@assistant/contracts';
import { useState, type ReactNode } from 'react';
import { Dialog } from '../../components/Dialog';
import { Orb } from '../../components/Orb';
import { voiceLevel } from '../speech/voice-level';
import { useDocuments } from '../documents/use-documents';
import { STATES } from './states';
import {
  CANNOT_PROVE,
  describeChange,
  describeMemories,
  describeRefused,
  describeSent,
  describeSteps,
  describeTime,
  describeTool,
  OUTCOMES,
} from './words';

/** A small button that says what left the computer, and opens the whole receipt. */
export function Receipt({ receipt }: { receipt: ReceiptData }) {
  const [isOpen, setIsOpen] = useState(false);
  const { label, icon: Icon, text, ball } = STATES[receipt.state];
  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm text-soft transition-colors hover:bg-white/7 hover:text-ink"
      >
        <span
          aria-hidden="true"
          className={`size-3 shrink-0 rounded-full bg-radial-[at_35%_30%] ${ball}`}
        />
        <Icon className={`size-4 shrink-0 ${text}`} aria-hidden="true" />
        <span>Receipt: {label}</span>
      </button>
      {isOpen && (
        <Dialog title="Receipt" onClose={() => setIsOpen(false)}>
          <Details receipt={receipt} />
        </Dialog>
      )}
    </>
  );
}

function Details({ receipt }: { receipt: ReceiptData }) {
  const { state, documentIds, sent, changed, isLocked, refused, tools } = receipt;
  const { label, icon: Icon, text, tone } = STATES[state];
  const stopped = [
    ...(isLocked
      ? ['Changing tasks was locked, because Nexora read a file for this answer.']
      : []),
    ...refused.map(describeRefused),
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-2">
        <Orb tone={tone} voice={voiceLevel} className="-my-2 -ml-3 w-20 shrink-0" />
        <p className={`flex items-center gap-2 text-lg font-semibold ${text}`}>
          <Icon className="size-5 shrink-0" aria-hidden="true" />
          {label}
        </p>
      </div>
      <Part title="What left your PC">
        {state === 'not-known' && (
          <p>
            {sent.length > 0
              ? 'A connection failed. Your PC may have looked for the service, so we cannot say that nothing left.'
              : 'The record of this answer is missing or not complete, so we cannot say.'}
          </p>
        )}
        <Lines
          lines={sent.map(describeSent)}
          empty={state === 'nothing-left' ? 'Nothing.' : undefined}
        />
      </Part>
      <Part title="What was used">
        <Lines
          lines={tools.map(describeTool)}
          empty={receipt.model === null ? 'Not known.' : 'No tools.'}
        />
        {receipt.memories !== undefined && <p>{describeMemories(receipt.memories)}</p>}
        {documentIds.length > 0 && <Files ids={documentIds} />}
      </Part>
      <Part title="What changed">
        <Lines lines={changed.map(describeChange)} empty="No task was changed." />
      </Part>
      <Part title="What was locked or refused">
        <Lines lines={stopped} empty="Nothing that we know of." />
      </Part>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-sm">
        <Fact name="Model">{receipt.model ?? 'Not known'}</Fact>
        <Fact name="Steps">{describeSteps(receipt)}</Fact>
        <Fact name="Time">{describeTime(receipt.durationMs)}</Fact>
        <Fact name="End">{OUTCOMES[receipt.outcome]}</Fact>
      </dl>
      <section className="rounded-xl border border-line p-3.5 text-sm text-soft">
        <h3 className="font-semibold text-ink">What this cannot prove</h3>
        <p className="mt-1">
          Our code wrote this down while it worked. The AI cannot see or change it. It
          covers only what Nexora itself did for this answer, not:
        </p>
        <Lines lines={CANNOT_PROVE} />
      </section>
    </div>
  );
}

/** Looked up now, so the name of a deleted file is not kept anywhere in the receipt. */
function Files({ ids }: { ids: string[] }) {
  const { data, error } = useDocuments();
  if (error) return <p>The names of the files cannot be loaded now.</p>;
  if (!data) return <p>Loading the names of the files…</p>;
  const names = ids.map((id) => data.find((file) => file.id === id)?.name);
  return (
    <ul className="list-disc pl-5" aria-label="Files that were read">
      {names.map((name, index) => (
        <li key={ids[index]} className="[overflow-wrap:anywhere]">
          Read: {name ?? 'a file that was deleted'}
        </li>
      ))}
    </ul>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1 text-sm">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Lines({ lines, empty }: { lines: string[]; empty?: string }) {
  if (lines.length === 0) return empty ? <p className="text-soft">{empty}</p> : null;
  return (
    <ul className="list-disc pl-5">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-soft">{name}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}
