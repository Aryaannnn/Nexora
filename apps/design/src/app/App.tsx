import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useEffect, type ComponentType } from 'react';
import { Toasts } from '../components/Toasts';
import { go, useApp } from '../data/store';
import type { View } from '../data/types';
import { AnalyticsPage } from '../features/analytics/AnalyticsPage';
import { ChatPage } from '../features/chat/ChatPage';
import { DocumentsPage } from '../features/documents/DocumentsPage';
import { HomePage } from '../features/home/HomePage';
import { MemoryPage } from '../features/memory/MemoryPage';
import { PreferencesPage } from '../features/preferences/PreferencesPage';
import { TasksPage } from '../features/tasks/TasksPage';
import { ToolsPage } from '../features/tools/ToolsPage';
import { VoicePage } from '../features/voice/VoicePage';
import { MobileNav } from './MobileNav';
import { VIEWS } from './navigation';
import { Sidebar } from './Sidebar';

const PAGES: Record<Exclude<View, 'voice'>, ComponentType> = {
  home: HomePage,
  chat: ChatPage,
  memory: MemoryPage,
  documents: DocumentsPage,
  tasks: TasksPage,
  tools: ToolsPage,
  analytics: AnalyticsPage,
  preferences: PreferencesPage,
};

export function App() {
  const view = useApp((state) => state.view);
  const { look, glow, still } = useApp((state) => state.preferences);

  // The address decides which screen opens, and the Back button works.
  useEffect(() => {
    function follow() {
      const wanted = VIEWS.find((item) => item === location.hash.slice(1));
      if (wanted) useApp.setState({ view: wanted });
    }
    follow();
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.look = look;
    root.style.setProperty('--glow', String(glow));
    root.toggleAttribute('data-still', still);
  }, [look, glow, still]);

  const Page = view === 'voice' ? undefined : PAGES[view];

  return (
    <MotionConfig
      reducedMotion={still ? 'always' : 'user'}
      transition={{ type: 'spring', bounce: 0.12, duration: 0.45 }}
    >
      <div className="ambient flex h-full">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="relative min-h-0 flex-1">
            <AnimatePresence mode="wait" initial={false}>
              {Page && (
                <motion.div
                  key={view}
                  className="absolute inset-0"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                >
                  <Page />
                </motion.div>
              )}
            </AnimatePresence>
          </main>
          <MobileNav />
        </div>
        <AnimatePresence>
          {view === 'voice' && <VoicePage onLeave={() => go('chat')} />}
        </AnimatePresence>
        <Toasts />
      </div>
    </MotionConfig>
  );
}
