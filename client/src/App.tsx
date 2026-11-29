import DevStt from './screens/DevStt';
import Emergency from './screens/Emergency';
import Setup from './screens/Setup';
import Speak from './screens/Speak';
import Tiles from './screens/Tiles';
import Conversation from './screens/Conversation';
import Progress from './screens/Progress';
import { ErrorBoundary } from './components/ErrorBoundary';
import Phrases from './screens/Phrases';
import Settings from './screens/Settings';
import Pain from './screens/Pain';
import Train from './screens/Train';
import Triage from './screens/Triage';
import { ReminderCard } from './components/ReminderCard';
import { AppProvider, useApp } from './state';

function Screens() {
  const { screen, profile, profileLoading } = useApp();
  if (screen === 'dev-stt') return <DevStt />;
  if (profileLoading) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <span aria-hidden className="h-14 w-14 animate-spin rounded-full border-4 border-paper/30 border-t-accent" />
      </div>
    );
  }
  if (screen === 'setup' || !profile) return <Setup />;
  if (screen === 'emergency') return <Emergency />;
  if (screen === 'tiles') return <Tiles />;
  if (screen === 'pain') return <Pain />;
  if (screen === 'train') return <Train />;
  if (screen === 'triage') return <Triage />;
  if (screen === 'conversation') return <Conversation />;
  if (screen === 'progress') return <Progress />;
  if (screen === 'settings') return <Settings />;
  if (screen === 'phrases') return <Phrases />;
  return <Speak />;
}

/** Reminders appear over the everyday screens, never over setup, settings or an emergency. */
function Reminders() {
  const { screen, profile } = useApp();
  return profile && ['speak', 'tiles', 'conversation', 'progress'].includes(screen) ? <ReminderCard /> : null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <Reminders />
        <Screens />
      </AppProvider>
    </ErrorBoundary>
  );
}
