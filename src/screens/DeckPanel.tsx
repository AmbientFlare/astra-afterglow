import {useState, type JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import {heard, JUMPS, KEYS, LOOP_SIZES, nameOf} from '../app/controls';
import {PAD_MODES, type Desk, type PadMode} from '../app/desk';
import {isPlaying} from '../app/playing';
import type {Grab} from '../sound/grabBox';
import {EFFECTS} from '../sound/rack';
import type {DeckNow} from '../sound/webEngine';
import {padsOf} from '../store/djSettings';
import type {Cue} from '../store/songMarks';
import {createStore} from '../store/store';
import {useStore} from '../store/useStore';
import {DeckBeat} from './DeckBeat';
import {GrabLength, GrabSetup} from './GrabSetup';
import {Press, Slide, Wheel} from './DeckParts';
import {DeckPick} from './DeckPick';
import {Wave} from './Wave';

const SIDES = ['Left deck', 'Right deck'];
const clock = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

const MODE_NAMES: Record<PadMode, string> = {cues: 'Hot cue', loops: 'Beat loop', jump: 'Beat jump', sounds: 'Sampler', grabs: 'Grabs', effects: 'Effects', key: 'Key shift'};
const EFFECT_NAMES: Record<(typeof EFFECTS)[number], string> = {bass: 'Bass cut', echo: 'Echo', sweep: 'Sweep', build: 'Build up', space: 'Big room', flanger: 'Jet', phaser: 'Swirl'};
const sizeName = (beats: number | null): string =>
  beats === null ? '∞' : (LOOP_SIZES.find(([size]) => size === beats)?.[1] ?? (beats < 1 ? `1/${Math.round(1 / beats)}` : String(beats)));
function padName(mode: PadMode, i: number, cue: Cue | null, sounds: Array<{name: string}>, grabs: Array<Grab | null>): string {
  if (mode === 'cues') return cue === null ? `+${i + 1}` : cue.name;
  if (mode === 'loops') return LOOP_SIZES[i][1];
  if (mode === 'jump') return JUMPS[i] < 0 ? `◄ ${-JUMPS[i]}` : `${JUMPS[i]} ►`;
  if (mode === 'sounds') return sounds[i].name;
  if (mode === 'grabs') return grabs[i]?.name ?? `+${i + 1}`;
  if (mode === 'effects') return EFFECTS[i] ? EFFECT_NAMES[EFFECTS[i]] : 'All off';
  return KEYS[i] === 0 ? 'Normal' : `${KEYS[i] > 0 ? '+' : ''}${KEYS[i]}`;
}

const NO_GRABS = createStore<{grabs: Array<Grab | null>}>({grabs: []});

/** One deck: what plays on it, where it is, its speed, its sound and its marks. */
export function DeckPanel({desk, side, now}: {desk: Desk; side: number; now: DeckNow}): JSX.Element {
  const app = useApp();
  const {queue} = usePlayer();
  const {grabs} = useStore(app.dj?.grabs?.list ?? NO_GRABS);
  const sounds = padsOf(useStore(app.settings));
  useStore(desk.marks.changed);
  const [editing, setEditing] = useState(false);
  const song = queue.find((one) => one.key === now.key)?.song;
  const empty = song === undefined;
  const busy = isPlaying(app.player);
  const bpm = now.beat && (60_000 / now.beat.everyMs) * now.rate;
  const {cues} = desk.marks.get(now.url);
  const setCue = (at: number, cue: Cue | null): void => {
    desk.marks
      .set(now.url, {cues: cues.map((old, i) => (i === at ? cue : old))})
      .catch(() => app.notify('This mark could not be saved.'));
  };
  const [where, label] = [nameOf(side), SIDES[side]];
  const free = desk.free();
  const view = free?.view(side);
  // While people hear a deck, its song stays.
  const taken = free === null ? now.current && busy : now.running && heard(desk, side);
  const look = useStore(desk.look);
  const mode = look[where];
  const knobs = useStore(desk.knobs)[where];
  const beats = free === null ? (now.current ? app.dj?.looping.get().beats : null) : view?.loop?.on ? view.loop.beats : null;
  const loops = free === null ? beats != null : view?.loop?.on === true;
  return (
    <section className={`side ${now.current ? 'side-on' : ''}`} aria-label={label}>
      <div className="side-top">
        <p className="now-title">{song?.title ?? (view?.coming ? 'Loading…' : 'Empty')}</p>
        <p className="detail">
          {empty ? 'Pick a song below. It comes here.' : `${clock(now.positionMs)} / ${clock(now.durationMs)}${bpm ? ` · ${bpm.toFixed(1)} BPM` : ' · No steady beat'}`}
        </p>
      </div>
      <Wave desk={desk} side={side} close label={`${label}, close view`} />
      <Wave desk={desk} side={side} close={false} label={`${label}, whole song`} />
      <div className="loop-strip" role="group" aria-label="Loop">
        <Press id={`${where}.loopIn`} name="Loop in" off={empty}>In</Press>
        <Press id={`${where}.loopOut`} name="Loop out" off={empty}>Out</Press>
        <Press id={`${where}.${loops || view?.loop ? 'reloop' : 'loop4'}`} name={loops ? 'End loop' : view?.loop ? 'Loop again' : 'Loop 4 beats'} off={empty}>
          {loops ? 'Exit' : view?.loop ? 'Reloop' : '4 beats'}
        </Press>
        <Press id={`${where}.half`} name="Half the loop" off={!loops}>½×</Press>
        <span className="loop-size">{loops ? sizeName(beats ?? null) : '–'}</span>
        <Press id={`${where}.double`} name="Double the loop" off={!loops}>2×</Press>
      </div>
      <div className="jog">
        <div className="jog-keys">
          <Press id={`${where}.sync`} title="Keeps both songs on the same beat" off={empty}>Sync</Press>
          <Press id={`${where}.start`} name="To the start" title="To the start" off={empty}>⏮</Press>
          <Press id={`${where}.cue`} className="cue" title="Stopped: marks this place, and plays while you hold it. Playing: back to the mark." off={empty}>Cue</Press>
          <Press id={`${where}.play`} className="play" name={now.running ? 'Pause' : 'Play'} off={empty}>{now.running ? '❚❚' : '►'}</Press>
        </div>
        <Wheel side={side} at={now.positionMs} off={empty} />
        <div className="tempo">
          <Press id={`${where}.range`} title="How far the speed slider reaches">±{look.range}%</Press>
          <Slide id={`${where}.tempo`} name={`Speed of the ${label.toLowerCase()}`} className="upright-down" plain={0.5} off={empty} />
          <span className="knob-value">{`${now.rate >= 1 ? '+' : ''}${((now.rate - 1) * 100).toFixed(1)}%`}</span>
        </div>
      </div>
      <div className="pad-modes" role="group" aria-label={`Pads of the ${label.toLowerCase()}`}>
        {PAD_MODES.map((one) => (
          <Press key={one} id={`${where}.mode.${one}`}>{MODE_NAMES[one]}</Press>
        ))}
        <Press id={`${where}.grab`} className="grab" title="Puts the beats you just heard on a pad" off={empty}>Grab</Press>
      </div>
      <div className="cues" role="group" aria-label={`Pads on the ${label.toLowerCase()}`}>
        {cues.map((cue, i) => (
          <Press
            key={i}
            id={`${where}.${mode}${i + 1}`}
            off={empty && mode !== 'sounds' && mode !== 'effects' && !(mode === 'grabs' && grabs[i])}
            color={mode === 'cues' ? cue?.color : mode === 'grabs' ? grabs[i]?.color : undefined}
            title={mode === 'grabs' ? (grabs[i] ? 'Drops this piece into the music' : 'Grab onto this pad') : mode !== 'cues' ? undefined : cue === null ? 'Mark this place' : `Jump to ${clock(cue.ms)}`}
          >
            {padName(mode, i, cue, sounds, grabs)}
          </Press>
        ))}
      </div>
      {mode === 'grabs' && app.dj !== null && (
        <>
          <GrabLength />
          <GrabSetup dj={app.dj} />
        </>
      )}
      {!taken && <DeckPick desk={desk} side={side} label={`Song on the ${label.toLowerCase()}`} title={song?.title ?? ''} off={free === null && !now.current && now.running} />}
      <details open={editing} onToggle={(e) => setEditing(e.currentTarget.open)}>
        <summary>Marks, beat and filter</summary>
        {editing && !empty && (
          <>
            {cues.map(
              (cue, i) =>
                cue !== null && (
                  <div key={i} className="actions">
                    <input aria-label={`Name of mark ${i + 1}`} value={cue.name} maxLength={14} onChange={(e) => setCue(i, {...cue, name: e.target.value})} />
                    <input aria-label={`Color of mark ${i + 1}`} type="color" value={cue.color} onChange={(e) => setCue(i, {...cue, color: e.target.value})} />
                    <button type="button" onClick={() => setCue(i, null)}>
                      Delete
                    </button>
                  </div>
                ),
            )}
            <DeckBeat key={now.url} desk={desk} now={now} />
            <Knob name="Filter edge" value={knobs.ring * 100} low={0} high={100} step={1} unit="" set={(to) => desk.turn(side, {ring: to / 100})} />
          </>
        )}
      </details>
    </section>
  );
}

export function Knob(p: {name: string; value: number; low: number; high: number; step: number; unit: string; off?: boolean; set(to: number): void}): JSX.Element {
  return (
    <label className="knob" title="Double-click for the middle">
      <span>{p.name}</span>
      <input type="range" min={p.low} max={p.high} step={p.step} value={p.value} disabled={p.off} onChange={(e) => p.set(Number(e.target.value))} onDoubleClick={() => p.set(0)} />
      <span className="knob-value">{`${p.value > 0 ? '+' : ''}${p.value.toFixed(p.step < 1 ? 1 : 0)}${p.unit}`}</span>
    </label>
  );
}
