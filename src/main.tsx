import { render } from 'preact';
import { App } from './ui/App';
import { answerSignIn } from './ui/send';
import './ui/style.css';

// The small window Discord sends a person back to after signing in is this same page. It passes the
// answer to the labelling tab and shows nothing else.
const root = document.getElementById('app')!;
const answered = answerSignIn();
if (answered === 'signed') render(<p class="signed">Signed in with Discord. This window can be closed: go back to the labelling tab.</p>, root);
else if (answered === 'refused') render(<p class="signed">Discord did not sign you in. This window can be closed: go back to the labelling tab to try again.</p>, root);
else render(<App />, root);
