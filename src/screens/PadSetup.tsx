import {useEffect, useRef, useState, type JSX} from 'react';
import {useApp} from '../app/context';
import type {DjPad, OwnFile} from '../contracts';
import {MADE} from '../sound/madeSounds';
import {PAD_COLORS, setPad} from '../store/djSettings';
import {Choice} from './Choice';

const PLAY: Record<DjPad['play'], string> = {once: 'Once', repeat: 'Again and again, until pressed again'};

/** Changes one pad at a time. */
export function PadSetup({pads}: {pads: DjPad[]}): JSX.Element {
  const app = useApp();
  const picker = useRef<HTMLInputElement>(null);
  const [at, setAt] = useState(0);
  const [own, setOwn] = useState<OwnFile[]>([]);
  const [open, setOpen] = useState(false);
  const pad = pads[at];
  const load = async (): Promise<void> => setOwn((await app.files.list()).filter((file) => file.kind === 'audio'));
  const change = (patch: Partial<DjPad>): void => app.settings.set({pads: setPad(app.settings.get(), at, patch)});
  useEffect(() => {
    if (open) load().catch(() => undefined);
    // Only when it opens.
  }, [open]);

  const add = async (file: File): Promise<void> => {
    const usable = !/^(image|video)\//.test(file.type);
    const {added} = await app.files.add(usable ? [file] : []);
    const one = added[0];
    if (one === undefined || one.kind !== 'audio') {
      if (one !== undefined) await app.files.remove(one.id);
      app.notify(`${file.name} could not be added. Pick a short sound file.`);
      return;
    }
    await load();
    change({sound: one.id, name: file.name.replace(/\.[^.]+$/, '').slice(0, 24)});
  };
  const remove = async (): Promise<void> => {
    await app.files.remove(pad.sound);
    // Every pad that used it gets back the sound it came with.
    app.settings.set({pads: pads.map((one) => (one.sound === pad.sound ? {...one, sound: '', name: ''} : one))});
    await load();
  };
  const sounds: Record<string, string> = {...MADE, ...Object.fromEntries(own.map((file) => [file.id, file.name]))};
  if (!(pad.sound in sounds)) sounds[pad.sound] = 'My sound';

  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Change the pads</summary>
      <Choice label="Pad" value={String(at)} from={Object.fromEntries(pads.map((one, i) => [String(i), `${i + 1}: ${one.name}`]))} pick={(to) => setAt(Number(to))} />
      <Choice label="Sound" value={pad.sound} from={sounds} pick={(sound) => change({sound, name: sounds[sound].replace(/\.[^.]+$/, '').slice(0, 24)})} />
      <div className="actions">
        <button type="button" onClick={() => picker.current?.click()}>
          Use my own sound
        </button>
        {!(pad.sound in MADE) && (
          <button type="button" onClick={() => void remove()}>
            Remove my sound
          </button>
        )}
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        accept="audio/*"
        aria-label="A sound for this pad"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file !== undefined) void add(file);
        }}
      />
      <label className="setting">
        Name
        <input value={pad.name} maxLength={24} onChange={(e) => change({name: e.target.value})} />
      </label>
      <div className="actions" role="group" aria-label="Color">
        {PAD_COLORS.map((color, i) => (
          <button key={color} type="button" className="swatch" style={{background: color}} aria-label={`Color ${i + 1}`} aria-pressed={pad.color === color} onClick={() => change({color})} />
        ))}
      </div>
      <label className="setting">
        Volume
        <input type="range" min="0" max="1" step="0.05" value={pad.volume} onChange={(e) => change({volume: Number(e.target.value)})} />
      </label>
      <Choice label="Plays" value={pad.play} from={PLAY} pick={(play) => change({play})} />
      <label className="check">
        <input type="checkbox" checked={pad.onBeat} onChange={(e) => change({onBeat: e.target.checked})} />
        Wait for the beat
      </label>
    </details>
  );
}
