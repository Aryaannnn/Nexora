import type { ToolUse } from '@assistant/contracts';
import { Calculator, Clock, CloudSun, type LucideIcon } from 'lucide-react';
import { LINK } from '../../components/controls';

const TOOLS: Record<ToolUse['name'], { title: string; icon: LucideIcon }> = {
  calculate: { title: 'Calculator', icon: Calculator },
  current_time: { title: 'Date and time', icon: Clock },
  weather: { title: 'Weather', icon: CloudSun },
};
const STATUS: Record<ToolUse['status'], { text: string; colour: string }> = {
  running: { text: 'Running…', colour: 'text-cyan' },
  done: { text: 'Done', colour: 'text-good' },
  failed: { text: 'Failed', colour: 'text-bad' },
};

/** Shows that Nexora used a tool, what the tool was given, and how it went. */
export function ToolCard({ tool }: { tool: ToolUse }) {
  const { title, icon: Icon } = TOOLS[tool.name];
  const status = STATUS[tool.status];
  return (
    <div className="w-fit max-w-full rounded-2xl border border-line bg-white/4 px-4 py-2.5 text-sm">
      <div className="flex items-center gap-3">
        <Icon
          className={`size-4 shrink-0 ${status.colour} ${tool.status === 'running' ? 'motion-safe:animate-pulse' : ''}`}
          aria-hidden="true"
        />
        <span className="font-medium">{title}</span>
        {/* Plain text, because the model chose these words. */}
        <span className="min-w-0 truncate text-soft" title={tool.input}>
          {tool.input}
        </span>
        <span role="status" className={`ml-auto ${status.colour}`}>
          {status.text}
        </span>
      </div>
      {tool.name === 'weather' && (
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noopener noreferrer"
          className={`mt-1 inline-block ${LINK} underline`}
        >
          Weather data by Open-Meteo
        </a>
      )}
    </div>
  );
}
