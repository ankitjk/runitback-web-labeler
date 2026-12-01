import { useState } from 'preact/hooks';
import { Labeler } from './Labeler';
import { Setup, type Start } from './Setup';

export function App() {
  const [start, setStart] = useState<Start | null>(null);
  const [notice, setNotice] = useState('');
  return start ? (
    <Labeler start={start} onExit={(message) => { setNotice(message); setStart(null); }} />
  ) : (
    <Setup notice={notice} onStart={(s) => { setNotice(''); setStart(s); }} />
  );
}
