export interface Phones {
  set(to: {left: boolean; right: boolean; room: number; volume: number}): void;
  /** '' for none, 'deck' for outputs 3 and 4 of the speakers, or a device. False when it is not there. */
  route(id: string): Promise<boolean>;
  /** Other speakers may have other outputs. */
  speakersChanged(): void;
}

/** A second sound that only the DJ hears: the decks that are picked, blended with what the room hears. */
export function createPhones(ac: AudioContext, room: AudioNode, whole: AudioNode, taps: [AudioNode, AudioNode]): Phones {
  const [left, right, picked, all, out] = Array.from({length: 5}, () => ac.createGain());
  for (const one of [left, right, picked, all]) one.gain.value = 0;
  taps[0].connect(left).connect(picked);
  taps[1].connect(right).connect(picked);
  whole.connect(all);
  // Both decks and the room at once can be too much for one pair of ears.
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  picked.connect(limiter);
  all.connect(limiter);
  limiter.connect(out);
  room.connect(ac.destination);
  let asked = '';
  let four: AudioNode[] = [];
  let player: HTMLAudioElement | null = null;
  let stream: MediaStreamAudioDestinationNode | null = null;

  const plain = (): void => {
    if (four.length > 0) {
      room.disconnect();
      four.forEach((one) => one.disconnect());
      four = [];
      ac.destination.channelCount = Math.min(2, ac.destination.maxChannelCount);
      ac.destination.channelInterpretation = 'speakers';
      room.connect(ac.destination);
    }
    out.disconnect();
    player?.pause();
    if (player) player.srcObject = null;
    [player, stream] = [null, null];
  };
  /** Outputs 1 and 2 for the room, 3 and 4 for the headphones, as DJ decks have them. */
  const split = (): boolean => {
    if (ac.destination.maxChannelCount < 4) return false;
    ac.destination.channelCount = 4;
    ac.destination.channelInterpretation = 'discrete';
    const merger = ac.createChannelMerger(4);
    four = [merger];
    [room, out].forEach((from, pair) => {
      // One channel must become two before it is split, or one ear hears nothing.
      const two = ac.createGain();
      two.channelCount = 2;
      two.channelCountMode = 'explicit';
      const splitter = ac.createChannelSplitter(2);
      four.push(two, splitter);
      if (pair === 0) room.disconnect();
      from.connect(two).connect(splitter);
      splitter.connect(merger, 0, pair * 2);
      splitter.connect(merger, 1, pair * 2 + 1);
    });
    merger.connect(ac.destination);
    return true;
  };
  const route = async (id: string): Promise<boolean> => {
    asked = id;
    plain();
    if (id === '') return true;
    if (id === 'deck') return split();
    const el = new Audio() as HTMLAudioElement & {setSinkId?(id: string): Promise<void>};
    if (el.setSinkId === undefined) return false;
    stream = ac.createMediaStreamDestination();
    out.connect(stream);
    el.srcObject = stream.stream;
    player = el;
    try {
      await el.setSinkId(id);
      if (player !== el) return true;
      await el.play();
      return true;
    } catch (e) {
      // It may only sound after the first click on the page.
      if (e instanceof DOMException && e.name === 'NotAllowedError' && player === el) {
        addEventListener('pointerdown', () => void el.play().catch(() => undefined), {once: true});
        return true;
      }
      // Never through the speakers of the room instead.
      if (player === el) plain();
      return false;
    }
  };
  const glide = (param: AudioParam, to: number): void => void param.setTargetAtTime(to, ac.currentTime, 0.015);
  return {
    set(to) {
      glide(left.gain, to.left ? 1 : 0);
      glide(right.gain, to.right ? 1 : 0);
      glide(picked.gain, Math.cos((to.room * Math.PI) / 2));
      glide(all.gain, Math.sin((to.room * Math.PI) / 2));
      glide(out.gain, to.volume * to.volume);
    },
    route,
    speakersChanged() {
      if (asked === 'deck') void route('deck');
    },
  };
}
