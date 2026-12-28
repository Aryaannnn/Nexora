import { useState } from 'react';
import { Page } from '../../components/controls';
import { dayFromNow, fromDay } from '../../data/dates';
import { messagesPerDay, toolUse } from '../../data/sample';
import { useApp } from '../../data/store';

const total = messagesPerDay.reduce((sum, count) => sum + count, 0);
const lastWeek = messagesPerDay.slice(7).reduce((sum, count) => sum + count, 0);
const weekBefore = total - lastWeek;
const change = Math.round((lastWeek / weekBefore - 1) * 100);

export function AnalyticsPage() {
  const chats = useApp((state) => state.chats.length);
  const memories = useApp((state) => state.memories.length);
  const documents = useApp((state) => state.documents.length);

  return (
    <Page title="Analytics" intro="How you use Nexora. Sample numbers in this preview.">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <section aria-labelledby="messages">
          <h2 id="messages" className="text-lg font-semibold">
            You sent {change}% more messages than the week before
          </h2>
          <p className="mt-0.5 text-soft">Messages per day, last 14 days</p>
          <DayChart />
        </section>

        <dl className="grid h-fit grid-cols-3 gap-x-4 gap-y-6 lg:grid-cols-1 lg:border-l lg:border-line lg:pl-8">
          {[
            ['Chats', chats],
            ['Saved memories', memories],
            ['Documents', documents],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse justify-end">
              <dt className="text-soft">{label}</dt>
              <dd className="text-4xl font-semibold tracking-tight">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <section className="mt-12 max-w-2xl" aria-labelledby="tools">
        <h2 id="tools" className="text-lg font-semibold">
          Document search is your most used tool
        </h2>
        <p className="mt-0.5 text-soft">Times used, last 14 days</p>
        <ul className="mt-4 space-y-4">
          {toolUse.map(({ name, uses }) => (
            <li
              key={name}
              className="grid grid-cols-[8.5rem_minmax(0,1fr)_2rem] items-center gap-3"
            >
              <span>{name}</span>
              <span
                className="h-2.5 rounded-r bg-electric"
                style={{ width: `${(uses / toolUse[0]!.uses) * 100}%` }}
              />
              <span className="text-right text-soft tabular-nums">{uses}</span>
            </li>
          ))}
        </ul>
      </section>
    </Page>
  );
}

function DayChart() {
  const [active, setActive] = useState<number>();
  const highest = Math.max(...messagesPerDay);
  const label = (index: number, options: Intl.DateTimeFormatOptions) =>
    fromDay(dayFromNow(index - 13)).toLocaleDateString(undefined, options);

  return (
    <>
      <div className="mt-6 flex h-56 items-end gap-0.5 border-b border-line-bright sm:gap-1.5">
        {messagesPerDay.map((count, index) => {
          const isActive = active === index;
          return (
            // The whole column reacts, not only the bar, so small values are easy to hit.
            <button
              key={index}
              type="button"
              onPointerEnter={() => setActive(index)}
              onPointerLeave={() => setActive(undefined)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(undefined)}
              aria-label={`${label(index, { day: 'numeric', month: 'long' })}: ${count} messages`}
              className="relative flex h-full flex-1 items-end justify-center"
            >
              <span
                className={`w-full max-w-6 rounded-t transition-colors ${isActive ? 'bg-cyan' : 'bg-electric'}`}
                style={{ height: `${(count / highest) * 84}%` }}
              />
              {(isActive || (active === undefined && index === 13)) && (
                <span
                  className="absolute text-sm font-semibold"
                  style={{ bottom: `calc(${(count / highest) * 84}% + 0.4rem)` }}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-sm text-soft">
        <span>{label(0, { day: 'numeric', month: 'short' })}</span>
        <span className="text-ink">
          {active !== undefined &&
            label(active, { weekday: 'long', day: 'numeric', month: 'long' })}
        </span>
        <span>Today</span>
      </div>
    </>
  );
}
