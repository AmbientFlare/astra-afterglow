export interface Speaker {
  id: string;
  name: string;
}

/** The part of the browser that knows the speakers. */
export type Devices = Pick<MediaDevices, 'enumerateDevices' | 'getUserMedia' | 'addEventListener'>;

/** Only some browsers can send the sound somewhere else than the computer's normal output. */
export function canPickSpeakers(): boolean {
  return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype && navigator.mediaDevices !== undefined;
}

/** The speakers the browser is willing to name. */
export async function namedSpeakers(devices: Devices): Promise<Speaker[]> {
  return (await devices.enumerateDevices())
    .filter((one) => one.kind === 'audiooutput' && one.label !== '' && !['', 'default', 'communications'].includes(one.deviceId))
    .map((one) => ({id: one.deviceId, name: one.label}));
}

/** Browsers name the speakers only after the microphone question. Nothing is recorded. */
export async function askForSpeakers(devices: Devices): Promise<Speaker[]> {
  const stream = await devices.getUserMedia({audio: true});
  const found = await namedSpeakers(devices);
  for (const track of stream.getTracks()) track.stop();
  return found;
}

/** Sends the sound to the chosen speakers, and to the normal ones while those are not there. */
export function keepSpeakers(d: {
  devices: Devices;
  chosen(): string;
  onChosen(fn: () => void): void;
  use(id: string): Promise<void>;
  notify(message: string): void;
}): void {
  let using = '';
  let asked = '';
  const apply = async (): Promise<void> => {
    const want = d.chosen();
    const known = (await d.devices.enumerateDevices()).filter((one) => one.kind === 'audiooutput' && one.deviceId !== '');
    const there = want === '' || known.length === 0 || known.some((one) => one.deviceId === want);
    const to = there ? want : '';
    if (to !== using) {
      try {
        await d.use(to);
        using = to;
      } catch {
        await d.use('').catch(() => undefined);
        using = '';
      }
    }
    if (using !== want) d.notify('The speakers you picked are not connected. The normal ones are used.');
  };
  // One at a time, so a quick plug and unplug ends right.
  let last = Promise.resolve();
  const later = (): void => {
    last = last.then(apply).catch(() => undefined);
  };
  d.devices.addEventListener('devicechange', later);
  d.onChosen(() => {
    if (d.chosen() === asked) return;
    asked = d.chosen();
    later();
  });
  asked = d.chosen();
  if (asked !== '') later();
}
