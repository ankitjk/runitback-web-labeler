// "How to label": the page's own guide for someone who has never labelled
// anything. It explains what to do and which keys do it. What each class
// means is not here: that comes from RunItBack's schema and opens in a window
// from the class list, with pictures. No class is named in this text.
//
// Every instruction here is something the tool does as written: when the
// keys or the screen change, change this with them.
import { useEffect, useRef } from 'preact/hooks';
import type { Schema } from '../core/schema';
import { PROJECT } from '../core/project';
import { receiver } from './send';

/**
 * `schema` is given on the labelling screen, where the guide can use the schema's own words.
 * `canSend` says whether this page has a "Complete" button; without it, labels are saved to a file.
 */
export function Guide({ schema, canSend = receiver !== '', onClose }: { schema?: Schema; canSend?: boolean; onClose: () => void }) {
  const group = schema?.groupName ?? 'game';
  const fields = schema?.groupFields.map((f) => f.name.toLowerCase()) ?? [];
  // The ones the schema requires before the labels can be sent.
  const needed = schema?.groupFields.filter((f) => f.required).map((f) => f.name.toLowerCase()) ?? [];
  const and = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0] ?? '');
  // The guide is taller than a small window: it takes the keyboard, so the arrow and page keys scroll it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div class="dialog" onClick={onClose}>
      <div class="guide" ref={box} tabIndex={-1} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="How to label">
        <h2>How to label</h2>
        <p>
          You watch a set and say what is happening on screen, moment by moment. {PROJECT} uses what you mark to teach its
          software to recognise those moments by itself. You do not need to know how that works. You only need to watch closely.
        </p>

        <h3>The idea</h3>
        <p>
          At every moment of a {group}, one of the situations in the list of classes is true. Your job is to say which one,
          and the moment it changes to another. Every moment gets a label, from the start of the video to its end.
        </p>

        <h3>Labelling</h3>
        {!schema && <p>To begin: {receiver ? 'sign in' : 'type a handle'}, paste the video's YouTube address, and press <b>Label on YouTube</b>. Then:</p>}
        <ol>
          <li>Press the key for what is on screen right now. Each class in the list has its key beside it. That starts your first label.</li>
          <li>Press <kbd>Space</kbd> to play, and watch.</li>
          <li>When the situation changes, press the key of the new one. That one press ends the label before it and starts the next.</li>
          <li>
            To catch the moment, pause with <kbd>Space</kbd> and move one step at a time with <kbd>←</kbd> and <kbd>→</kbd>.
            Then press the key.
          </li>
          <li>
            Between one {group} of the set and the next, press <kbd>G</kbd> once, then the key for what is on screen. Anywhere
            in the break between the two will do (such as on the Stage select or Character select screen): it does not
            have to be the exact moment the next {group} starts.
            {fields.length > 0 && <> Then set its {and(fields)} in the panel at the top right. Do this for the first {group} too.{needed.length > 0 && canSend && ` The labels cannot be sent without the ${and(needed)}.`}</>}
          </li>
          <li>
            Press <kbd>E</kbd> whenever you stop: at the very end, before you fix an earlier label, and before you close the
            video. <kbd>E</kbd> ends the label you are in. Until then it is not saved.
          </li>
        </ol>

        <h3>Not sure which class it is?</h3>
        <p>
          Click a class in the list: a window opens with what it means and pictures of it. <b>How to choose</b>, above the
          list, explains the close calls.
        </p>

        <h3>Fixing a mistake</h3>
        <p>First pause with <kbd>Space</kbd> and press <kbd>E</kbd>. Then:</p>
        <ul>
          <li>
            <b>A label has the wrong class:</b> click it in the coloured bar under the video, press <kbd>C</kbd>, then the
            right key.
          </li>
          <li>
            <b>A label starts or ends at the wrong moment:</b> click it in the coloured bar, move to where it should start
            or end with <kbd>←</kbd> and <kbd>→</kbd>, and press <kbd>[</kbd> for its start or <kbd>]</kbd> for its end.
          </li>
          <li>
            <b>To remove the last label you made:</b> <kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>⌘</kbd>+<kbd>Z</kbd> on a Mac).
          </li>
        </ul>
        <p>
          The coloured bar shows the {group} you are in. When you are done, press <b>Next unlabelled</b> to go back to where
          you were, then the key for what is on screen.
        </p>

        <h3>Finishing</h3>
        <ul>
          <li><b>Next unlabelled</b> jumps to the next part you have not labelled yet.</li>
          {canSend
            ? <li>When the whole video is labelled, press <b>Complete</b>, then <b>Send</b>.</li>
            : <li>When the whole video is labelled, press <b>Download current labels</b>.</li>}
          <li>
            You can stop at any time: press <kbd>E</kbd> first. Your work is kept in this browser, and <b>Continue</b> on the
            first screen brings you back to where you stopped.
          </li>
        </ul>

        <h3>Take your time</h3>
        <p>A careful label is worth more than a fast one. <b>Speed</b>, under the video, slows it down.</p>

        <h3>Questions</h3>
        <p>Reach out to me on Discord if you are unsure of anything, have any questions, or want to provide feedback!</p>

        <button class="primary" onClick={onClose}>Got it</button>
        <p class="hint">Esc closes this. It is always behind the <b>How to label</b> button.</p>
      </div>
    </div>
  );
}
