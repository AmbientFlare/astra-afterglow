import type {CSSProperties, JSX} from 'react';
import type {Dj} from '../app/app';
import {useApp, usePlayer} from '../app/context';
import {grab, hitGrab, hitPad, keysOf, loop, mixNow, nextFeel, nextVisual, resetSound, stutter, STUTTER_BEATS} from '../app/djActions';
import type {GrabBox} from '../sound/grabBox';
import type {Lamp} from '../sound/performer';
import type {Effect} from '../sound/rack';
import {padsOf} from '../store/djSettings';
import {useStore} from '../store/useStore';
import {EffectSetup} from './EffectSetup';
import {Equalizer} from './Equalizer';
import {GrabLength, GrabSetup} from './GrabSetup';
import {PadSetup} from './PadSetup';

const BEATS = [1, 2, 4, 8, 16];
const BUTTONS: Array<{effect: Effect; name: string; on: string; does: string}> = [
  {effect: 'bass', name: 'Bass cut', on: 'Bass back', does: 'Takes the low notes out until you press again.'},
  {effect: 'echo', name: 'Echo', on: 'Echo off', does: 'Repeats the music softly, in time.'},
  {effect: 'sweep', name: 'Sweep', on: 'Open up', does: 'Slowly makes the music sound far away.'},
  {effect: 'build', name: 'Build up', on: 'Drop', does: 'Thins the music out. Press again for the drop.'},
];
const MORE: typeof BUTTONS = [
  {effect: 'space', name: 'Big room', on: 'Small room', does: 'Makes it sound like a huge hall.'},
  {effect: 'flanger', name: 'Jet', on: 'Jet off', does: 'A slow whoosh, like a plane passing.'},
  {effect: 'phaser', name: 'Swirl', on: 'Swirl off', does: 'Makes the music turn around itself.'},
];

/** Things to play with while the music mixes itself. Everything lands on the beat. */
export function DjPerform(): JSX.Element {
  const {dj} = useApp();
  if (dj === null) return <p>The sound buttons do not work here.</p>;
  return (
    <>
      <Buttons dj={dj} />
      <Pads dj={dj} />
      {dj.grabs && <Grabs dj={dj} box={dj.grabs} />}
      <Equalizer />
    </>
  );
}

function Pad(p: {lamp: Lamp; name: string; hint: string; color?: string; off?: boolean; press(): void}): JSX.Element {
  return (
    <button
      type="button"
      className={`pad pad-${p.lamp}`}
      style={{'--pad': p.color} as CSSProperties}
      title={p.hint}
      aria-pressed={p.lamp === 'on'}
      disabled={p.off}
      onClick={p.press}
    >
      {p.name}
      <span className="pad-note">{p.lamp === 'waiting' ? 'On the beat…' : p.lamp === 'on' ? 'On' : ''}</span>
    </button>
  );
}

/** What a button does and its key, for people who point at it. */
function useHint(): (id: string, does: string) => string {
  const app = useApp();
  useStore(app.settings);
  const keys = keysOf(app);
  return (id, does) => (keys[id] === '' ? does : `${does} Key: ${keys[id].toUpperCase()}`.trim());
}

export function MixNow(): JSX.Element | null {
  const app = useApp();
  return app.dj === null ? null : <MixPad dj={app.dj} />;
}
function MixPad({dj}: {dj: Dj}): JSX.Element {
  const app = useApp();
  const {mix} = useStore(dj.state);
  const playing = usePlayer().phase === 'playing';
  const hint = useHint();
  return <Pad lamp={mix} name="Mix now" hint={hint('mix', 'Goes to the next song at the next good moment.')} off={!playing} press={() => mixNow(app)} />;
}

function Buttons({dj}: {dj: Dj}): JSX.Element {
  const app = useApp();
  const s = useStore(dj.state);
  const stuttering = useStore(dj.looping).beats === STUTTER_BEATS;
  const {loopBeats, djLevel, feel, autoDj} = useStore(app.settings);
  // The decks have their own loops when somebody plays them.
  const byHand = djLevel === 'advanced' && !autoDj;
  // What is on keeps its button, or it could not be switched off.
  const buttons = [...BUTTONS, ...MORE.filter((one) => djLevel === 'advanced' || s[one.effect] !== 'off')];
  const playing = usePlayer().phase === 'playing';
  const hint = useHint();
  return (
    <section>
      <h2>Play with the music</h2>
      <div className="pads">
        {buttons.map((one) => (
          <Pad
            key={one.effect}
            lamp={s[one.effect]}
            name={s[one.effect] === 'on' ? one.on : one.name}
            hint={hint(one.effect, one.does)}
            // What is on can always be switched off.
            off={!playing && s[one.effect] === 'off'}
            press={() => dj.press(one.effect)}
          />
        ))}
        {(!byHand || s.loop !== 'off') && <Pad
          lamp={s.loop}
          name={s.loop === 'off' ? 'Loop' : 'End loop'}
          hint={hint('loop', 'Repeats a few beats. Press again and the song goes on right after them.')}
          off={!playing && s.loop === 'off'}
          press={() => void loop(app)}
        />}
        {!byHand && <Pad
          lamp={stuttering ? s.loop : 'off'}
          name={stuttering ? 'Stutter off' : 'Stutter'}
          hint={hint('stutter', 'Repeats a tiny piece very fast. Press again and the song goes on.')}
          off={!playing && !stuttering}
          press={() => void stutter(app)}
        />}
        <Pad lamp="off" name="Reset sound" hint={hint('reset', 'Switches every effect, loop and pad off at once.')} press={() => resetSound(app)} />
        <Pad lamp="off" name="Next visual" hint={hint('visual', 'Changes what is on the wall.')} press={() => nextVisual(app)} />
        <Pad lamp="off" name={`Visuals: ${feel}`} hint={hint('feel', 'How wild the visuals are.')} press={() => nextFeel(app)} />
      </div>
      <label className="setting">
        Beats in a loop
        <select value={loopBeats} disabled={s.loop !== 'off'} onChange={(e) => app.settings.set({loopBeats: Number(e.target.value)})}>
          {BEATS.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      {djLevel === 'advanced' && <EffectSetup />}
    </section>
  );
}

function Pads({dj}: {dj: Dj}): JSX.Element {
  const app = useApp();
  const {pads: lamps} = useStore(dj.pads.lamps);
  const pads = padsOf(useStore(app.settings));
  const hint = useHint();
  return (
    <section>
      <h2>Sound pads</h2>
      <div className="pads">
        {pads.map((pad, i) => (
          <Pad key={i} lamp={lamps[i]} name={pad.name} color={pad.color} hint={hint(`pad${i + 1}`, '')} press={() => void hitPad(app, i)} />
        ))}
      </div>
      <PadSetup pads={pads} />
    </section>
  );
}


/** Pieces of songs, to drop into this song or another one. */
function Grabs({dj, box}: {dj: Dj; box: GrabBox}): JSX.Element {
  const app = useApp();
  const {pads: lamps} = useStore(box.lamps);
  const {grabs} = useStore(box.list);
  const playing = usePlayer().phase === 'playing';
  const hint = useHint();
  return (
    <section>
      <h2>Song grabs</h2>
      <p className="detail">Press Grab right after a part you like. Then press its pad to drop it back in, in this song or another one.</p>
      <div className="pads">
        <Pad lamp="off" name="Grab" hint={hint('grab', 'Puts the beats you just heard on a pad.')} off={!playing} press={() => void grab(app, null)} />
        {grabs.map((one, i) => (
          <Pad
            key={i}
            lamp={lamps[i]}
            name={one?.name ?? `+${i + 1}`}
            color={one?.color}
            hint={hint(`grab${i + 1}`, one ? 'Drops this piece into the music.' : 'Grabs onto this pad.')}
            off={!playing && one === null}
            press={() => void hitGrab(app, i)}
          />
        ))}
      </div>
      <GrabLength />
      <GrabSetup dj={dj} />
    </section>
  );
}
