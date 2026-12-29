import {useContext, useEffect, useMemo, useState, type JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import {comingUp, createControls, loadOn, nameOf} from '../app/controls';
import type {Desk} from '../app/desk';
import {MidiContext, type Midi} from '../app/midi';
import {KILL_DB} from '../sound/strip';
import {useStore} from '../store/useStore';
import {AutoDj} from './AutoDj';
import {DeckPanel} from './DeckPanel';
import {Dial, PartsContext, Press, Slide} from './DeckParts';
import {PhonesChoice} from './SpeakerChoice';

const LOOK_MS = 60;
/** So many of the coming songs are in view. */
const ROWS = 6;

/** The two decks of Advanced DJ, with the mixer between them. */
export function DjDecks(): JSX.Element | null {
  const {dj} = useApp();
  return dj?.desk === undefined ? null : <Decks desk={dj.desk} />;
}

const NO_MIDI = {can: false, asking: false, refused: false, decks: [], learning: false, wants: ''};

function Decks({desk}: {desk: Desk}): JSX.Element {
  const app = useApp();
  const midi = useContext(MidiContext);
  const [, look] = useState(0);
  const [state, setState] = useState(midi?.state.get() ?? NO_MIDI);
  const controls = useMemo(() => midi?.controls ?? createControls(app, desk), [app, desk, midi]);
  useEffect(() => midi?.state.subscribe(() => setState(midi.state.get())), [midi]);
  useEffect(() => {
    const timer = setInterval(() => look((n) => n + 1), LOOK_MS);
    return () => clearInterval(timer);
  }, []);
  const {learning, wants} = state;
  const parts = useMemo(() => ({controls, learning, wants, want: (id: string) => midi?.want(id)}), [controls, learning, wants, midi]);
  const [left, right] = desk.decks();
  return (
    <PartsContext.Provider value={parts}>
      <div className="sides">
        <DeckPanel desk={desk} side={0} now={left} />
        <Mixer desk={desk} midi={midi} state={state} />
        <DeckPanel desk={desk} side={1} now={right} />
      </div>
    </PartsContext.Provider>
  );
}

function Mixer({desk, midi, state}: {desk: Desk; midi: Midi | null; state: typeof NO_MIDI | ReturnType<Midi['state']['get']>}): JSX.Element {
  const app = useApp();
  const {keepPitch, autoDj} = useStore(app.settings);
  const says = autoDj
    ? desk.hand()
      ? 'You do this mix. Auto DJ carries on after it.'
      : 'It mixes by itself. You can still play with everything.'
    : desk.mode() === 'free' && desk.free() === null
      ? 'Getting the decks ready…'
      : 'You are the DJ. If a song runs out, the next one starts.';
  return (
    <section className="middle" aria-label="Mixer">
      <AutoDj />
      <p className="detail">{says}</p>
      <div className="strips">
        <Channel desk={desk} side={0} />
        <Channel desk={desk} side={1} />
      </div>
      <Slide id="fader" name="Crossfader" className="fader" plain={0.5} />
      <div className="actions">
        <button type="button" aria-pressed={keepPitch} title="Changing the speed leaves the notes alone" onClick={() => app.settings.set({keepPitch: !keepPitch})}>
          Key lock
        </button>
        <button type="button" onClick={() => desk.plainKnobs()}>
          Reset knobs
        </button>
      </div>
      <Coming desk={desk} />
      <details>
        <summary>Headphones</summary>
        <div className="strips">
          <Dial id="room" name="Deck or room" plain={0} />
          <Dial id="phonesVolume" name="Loudness" plain={0.7} />
        </div>
        <PhonesChoice />
        <p className="detail">Press 🎧 on a deck to hear it before the room does.</p>
      </details>
      {midi !== null && <Hardware midi={midi} state={state} />}
    </section>
  );
}

const TONES = [['high', 'High'], ['mid', 'Mid'], ['low', 'Bass']] as const;

/** One channel of the mixer, from the trim down to the volume. */
function Channel({desk, side}: {desk: Desk; side: number}): JSX.Element {
  const where = nameOf(side);
  const both = useStore(desk.knobs);
  const name = side === 0 ? 'Left' : 'Right';
  return (
    <div className="channel" role="group" aria-label={`${name} channel`}>
      <Dial id={`${where}.gain`} name="Trim" plain={0.5} />
      {TONES.map(([id, tone]) => {
        const gone = both[where][id] <= KILL_DB;
        return (
          <Dial
            key={id}
            id={`${where}.${id}`}
            name={tone}
            plain={0.5}
            label={
              <button type="button" className="kill" aria-pressed={gone} aria-label={`${tone} off`} title={`${tone} off`} onClick={() => desk.turn(side, {[id]: gone ? 0 : KILL_DB})}>
                {tone}
              </button>
            }
          />
        );
      })}
      <Dial id={`${where}.filter`} name="Filter" plain={0.5} />
      <Press id={`${where}.phones`} name={`${name} deck in the headphones`} title="Hear this deck in the headphones">
        🎧
      </Press>
      <Slide id={`${where}.volume`} name={`${name} volume`} className="upright" plain={1} />
    </div>
  );
}

/** What comes next. The knob of a DJ deck goes through it, and each song goes on either deck. */
function Coming({desk}: {desk: Desk}): JSX.Element {
  const app = useApp();
  usePlayer();
  const {row} = useStore(desk.look);
  const all = comingUp(app, desk);
  const marked = Math.min(row, all.length - 1);
  const from = Math.max(0, Math.min(marked - 2, all.length - ROWS));
  return (
    <div className="coming">
      <h2>Next songs</h2>
      {all.length === 0 && <p className="detail">Nothing is waiting. Add songs to the queue.</p>}
      <ul aria-label="Next songs">
        {all.slice(from, from + ROWS).map(({key, song}, i) => (
          <li key={key} className={from + i === marked ? 'marked' : ''}>
            <button type="button" aria-label={`${song.title} on the left deck`} title="On the left deck" onClick={() => loadOn(app, desk, 0, song, key)}>
              ‹
            </button>
            <span className="file-name" title={`${song.title}, ${song.artist}`}>
              {song.title}
            </span>
            <button type="button" aria-label={`${song.title} on the right deck`} title="On the right deck" onClick={() => loadOn(app, desk, 1, song, key)}>
              ›
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Real DJ decks on a cable. */
function Hardware({midi, state}: {midi: Midi; state: ReturnType<Midi['state']['get']>}): JSX.Element {
  const app = useApp();
  const {midiLearned} = useStore(app.settings);
  const {can, asking, refused, decks, learning, wants} = state;
  return (
    <details>
      <summary>{decks.length > 0 ? `DJ deck: ${decks.map((one) => one.name).join(', ')}` : 'Plug in a DJ deck'}</summary>
      {!can && <p className="detail">This browser cannot use DJ decks. Chrome and Edge can.</p>}
      {can && decks.length === 0 && (
        <>
          <p className="detail">Plug it in with its USB cable, then connect. The browser asks you once.</p>
          <button type="button" disabled={asking} onClick={() => void midi.connect()}>
            {asking ? 'Asking…' : 'Connect'}
          </button>
          {refused && <p role="alert">The browser did not allow it. Allow MIDI for this page, then connect again.</p>}
        </>
      )}
      {decks.length > 0 && (
        <>
          <p className="detail">
            {learning
              ? wants === ''
                ? 'Click a control on the screen.'
                : `Now move the one on your deck for: ${midi.controls[wants].name}.`
              : decks.some((one) => one.known)
                ? 'Its buttons and knobs are set up already.'
                : 'Teach it: press Learn, click a control here, then move the one on your deck.'}
          </p>
          <div className="actions">
            <button type="button" aria-pressed={learning} onClick={() => midi.learn(!learning)}>
              {learning ? 'Done' : 'Learn'}
            </button>
            {decks
              .filter((one) => midiLearned[one.name] !== undefined)
              .map((one) => (
                <button key={one.name} type="button" onClick={() => midi.forget(one.name)}>
                  Forget what {one.name} learned
                </button>
              ))}
          </div>
        </>
      )}
    </details>
  );
}
