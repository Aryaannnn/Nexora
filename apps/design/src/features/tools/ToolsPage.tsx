import {
  Calculator,
  CalendarDays,
  CloudSun,
  FileSearch,
  Globe,
  ListChecks,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Page, Switch } from '../../components/controls';
import { setTool, useApp } from '../../data/store';
import type { Tool } from '../../data/types';

const ICONS: Record<string, LucideIcon> = {
  calculator: Calculator,
  documents: FileSearch,
  tasks: ListChecks,
  weather: CloudSun,
  calendar: CalendarDays,
  web: Globe,
};

export function ToolsPage() {
  const tools = useApp((state) => state.tools);
  return (
    <Page
      title="Connected tools"
      intro="What Nexora may do for you. A tool that is off is invisible to the AI."
    >
      <div className="grid gap-8 lg:grid-cols-2">
        <ToolList
          title="Works on its own"
          intro="Nothing here is hard to undo."
          tools={tools.filter(({ asksFirst }) => !asksFirst)}
        />
        <ToolList
          title="Asks you first"
          intro="You see exactly what will happen, and approve it."
          tools={tools.filter(({ asksFirst }) => asksFirst)}
        />
      </div>
    </Page>
  );
}

function ToolList(props: { title: string; intro: string; tools: Tool[] }) {
  return (
    <section>
      <h2 className="text-lg font-semibold">{props.title}</h2>
      <p className="mt-0.5 text-soft">{props.intro}</p>
      <ul className="glass mt-4 divide-y divide-line rounded-2xl px-4">
        {props.tools.map(({ id, name, description, enabled }) => {
          const Icon = ICONS[id] ?? Wrench;
          return (
            <li key={id} className="flex items-center gap-4 py-4">
              <Icon
                className={`size-6 shrink-0 transition-colors ${enabled ? 'text-cyan' : 'text-soft'}`}
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{name}</p>
                <p className="text-sm text-soft">{description}</p>
              </div>
              <Switch
                label={name}
                isOn={enabled}
                onChange={(isOn) => setTool(id, isOn)}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
