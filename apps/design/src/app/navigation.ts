import {
  AudioLines,
  Brain,
  ChartColumn,
  FileText,
  House,
  ListChecks,
  MessageSquare,
  Plug,
  Settings2,
  type LucideIcon,
} from 'lucide-react';
import type { View } from '../data/types';

export interface NavigationItem {
  view: View;
  label: string;
  icon: LucideIcon;
}

export const PLACES: NavigationItem[] = [
  { view: 'home', label: 'Home', icon: House },
  { view: 'documents', label: 'My documents', icon: FileText },
  { view: 'memory', label: 'AI memory', icon: Brain },
  { view: 'tasks', label: 'Tasks', icon: ListChecks },
  { view: 'tools', label: 'Connected tools', icon: Plug },
  { view: 'analytics', label: 'Analytics', icon: ChartColumn },
  { view: 'preferences', label: 'Settings', icon: Settings2 },
];

export const CHAT: NavigationItem = { view: 'chat', label: 'Chat', icon: MessageSquare };
export const VOICE: NavigationItem = { view: 'voice', label: 'Voice', icon: AudioLines };

export const VIEWS: View[] = [...PLACES, CHAT, VOICE].map(({ view }) => view);
