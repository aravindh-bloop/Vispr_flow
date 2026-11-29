import DevStt from './screens/DevStt';
import Emergency from './screens/Emergency';
import Setup from './screens/Setup';
import Speak from './screens/Speak';
import Tiles from './screens/Tiles';
import Conversation from './screens/Conversation';
import Progress from './screens/Progress';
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
  if (screen === 'conversation') return <Conversation />;
  if (screen === 'progress') return <Progress />;
  return <Speak />;
}

export default function App() {
  return (
    <AppProvider>
      <Screens />
    </AppProvider>
  );
}
