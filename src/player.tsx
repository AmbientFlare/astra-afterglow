import {createRoot} from 'react-dom/client';
import {createApp} from './app/app';
import {connectDesk, connectPhones, createDesk} from './app/desk';
import {createMidi, MidiContext} from './app/midi';
import {connectReactions, pushable} from './app/reactions';
import type {DjPad, OwnFile} from './contracts';
import {AppContext} from './app/context';
import {CHANNEL, connectShow} from './app/control';
import {connectInput} from './app/input';
import {connectMediaKeys} from './app/mediaKeys';
import {takeTurn} from './app/onePlayer';
import {connectPictures} from './app/pictures';
import {answerRemote, REMOTE, showThisTab, type Ask} from './app/remote';
import {sendSound, SOUND_CHANNEL} from './link/soundLink';
import {Root} from './screens/Root';
import {browserAccess} from './servers/access';
import {createLrclib} from './servers/lrclib';
import {servers} from './shared';
import {createCanPlay} from './sound/formats';
import {askWorker} from './sound/askWorker';
import {browserFeel, firstPart} from './sound/feel';
import {createSongFiles} from './sound/files';
import {createOutput} from './sound/output';
import {createGrabBox} from './sound/grabBox';
import {createPadBox} from './sound/padBox';
import {createPerformer} from './sound/performer';
import {browserStudy, createShapes} from './sound/shapes';
import {canPickSpeakers, keepSpeakers} from './sound/speakers';
import {createWebEngine} from './sound/webEngine';
import {equalOf, padsOf} from './store/djSettings';
import {openNotes} from './store/notes';
import {openBlobs} from './store/blobs';
import {askScan} from './local/askScan';
import {LOCAL_SONG} from './local/localServer';
import {createSavedShapes} from './store/savedShapes';
import {corrected, createSongMarks} from './store/songMarks';
import {createFindArt, OWN} from './visuals/art';
import {VisualContext, type VisualTools} from './visuals/Visual';
import './styles/base.css';
import './styles/visual.css';
import './styles/player.css';
import './styles/familiar.css';
import './styles/big.css';

const root = createRoot(document.getElementById('root')!);

async function start(): Promise<void> {
  await takeTurn(navigator.locks, () => {
    const show = (): void => new BroadcastChannel(REMOTE).postMessage({ask: 'show'} satisfies Ask);
    root.render(
      <main className="waiting">
        <h1>Astra Afterglow is already open</h1>
        <p>It runs in one tab at a time, so songs never play over each other.</p>
        <button type="button" onClick={show}>
          Show it
        </button>
      </main>,
    );
  });
  const audio = document.createElement('audio');
  const blobs = await openBlobs();
  const output = createOutput();
  const ask = askWorker();
  const listen = browserFeel(ask);
  const canPlay = createCanPlay((mime) => audio.canPlayType(mime));
  // The settings exist once the app does.
  let fitted = (): boolean => true;
  let wholeSongs = (): boolean => false;
  let tooLong = (_title: string): void => undefined;
  const volumes = [1, 1];
  let padsNow = (): DjPad[] => padsOf({pads: []});
  let keepPitch = (): boolean => false;
  let titleOf = (_key: string): string => '';
  let localFile = (_url: string): Promise<File | undefined> => Promise.resolve(undefined);
  /** A song that is on this computer, by its address. */
  const kept = (url: string): Promise<Blob | undefined> =>
    url.startsWith(LOCAL_SONG) ? localFile(url) : blobs.get<Blob>('songs', url.slice('saved:'.length));
  const shapes = createShapes(browserStudy(ask), createSavedShapes(blobs));
  const marks = createSongMarks(blobs);
  const engine = createWebEngine({
    output,
    files: createSongFiles({kept}),
    shapes,
    correct: (url, shape) => corrected(shape, marks.get(url)),
    canPlay,
    fitted: () => fitted(),
    wholeSongs: () => wholeSongs(),
    volumeOf: (side) => volumes[side],
    onTooLong: (item) => tooLong(item.key),
  });
  const desk = createDesk({
    engine,
    strips: output.strips,
    phones: output.phones,
    volume: (side, loud) => void (volumes[side] = loud),
    marks,
    shape(url) {
      const shape = shapes.look(url, '');
      return shape ? corrected(shape, marks.get(url)) : null;
    },
  });
  const hearing = pushable(output);
  const app = await createApp({
    kv: await openNotes(blobs, localStorage),
    servers,
    access: browserAccess,
    blobs,
    scan: askScan,
    lyrics: createLrclib(),
    engine,
    dj: {
      desk,
      ...createPerformer({rack: output.rack, clock: output.clock, engine, loops: output.loops}),
      pads: createPadBox({
        sampler: output.sampler,
        clock: output.clock,
        grid: engine.grid,
        pads: () => padsNow(),
        file: async (id) => (await blobs.get<OwnFile>('files', id))?.blob,
      }),
      grabs: createGrabBox({
        sound: output.grabs,
        ask,
        blobs,
        clock: output.clock,
        grid: engine.grid,
        playing: () => engine.status().state !== 'paused',
        keepPitch: () => keepPitch(),
        from: (side) => engine.grabFrom(side),
        title: (key) => titleOf(key),
      }),
    },
    async feel(song, server) {
      const {url, headers} = server.stream(song, canPlay);
      const here = /^(saved|local):/.test(url) ? await kept(url) : undefined;
      const signal = AbortSignal.timeout(15_000);
      return listen(await firstPart(here ? new Response(here) : await fetch(url, {headers, credentials: 'omit', signal})));
    },
  });
  localFile = (url) => app.local?.file(url) ?? Promise.resolve(undefined);
  fitted = () => app.settings.get().mixStyle === 'auto';
  wholeSongs = () => app.settings.get().mixStyle === 'whole';
  tooLong = (key) => {
    const song = app.player.getState().queue.find((one) => one.key === key)?.song;
    app.notify(`${song?.title ?? 'A song'} is longer than 10 minutes, so it only plays with Auto DJ on.`);
  };
  keepPitch = () => app.settings.get().keepPitch;
  titleOf = (key) => app.player.getState().queue.find((one) => one.key === key)?.song.title ?? '';
  padsNow = () => padsOf(app.settings.get());
  connectDesk(app, desk);
  connectPhones(app, output.phones);
  const midi = createMidi(app, desk);
  connectReactions(app, hearing.push);
  let tuned = '';
  const setTuned = (): void => {
    const {amounts, echoBeats} = app.settings.get();
    const now = JSON.stringify([amounts, echoBeats]);
    if (now === tuned) return;
    tuned = now;
    output.rack.tune(amounts, echoBeats);
  };
  setTuned();
  app.settings.subscribe(setTuned);
  let equal = '';
  const setEqual = (): void => {
    const now = equalOf(app.settings.get());
    if (JSON.stringify(now) === equal) return;
    equal = JSON.stringify(now);
    output.rack.equalize(now.on, now.bands, now.preamp);
  };
  setEqual();
  app.settings.subscribe(setEqual);
  const setVolume = (): void => output.setVolume(app.settings.get().volume);
  setVolume();
  app.settings.subscribe(setVolume);
  if (canPickSpeakers()) {
    keepSpeakers({
      devices: navigator.mediaDevices,
      chosen: () => app.settings.get().outputId,
      onChosen: app.settings.subscribe,
      use: output.useSpeakers,
      notify: app.notify,
    });
  }
  answerRemote(app, new BroadcastChannel(REMOTE), () => void showThisTab());
  connectInput(window, app);
  connectMediaKeys(app, navigator.mediaSession);
  connectPictures(app);
  const playing = (): boolean => app.player.getState().phase === 'playing';
  sendSound(new BroadcastChannel(SOUND_CHANNEL), hearing, () => app.view.get().showOpen && playing());
  const tools: VisualTools = {
    hearing,
    find: createFindArt(blobs),
    onBad(address) {
      const file = app.pictures.get().own.find((one) => OWN + one.id === address);
      if (file !== undefined) app.notify(`${file.name} cannot be shown in this browser.`);
    },
  };
  const leave = connectShow(app, new BroadcastChannel(CHANNEL));
  window.addEventListener('pagehide', leave);
  root.render(
    <AppContext.Provider value={app}>
     <MidiContext.Provider value={midi}>
      <VisualContext.Provider value={tools}>
        <Root />
      </VisualContext.Provider>
     </MidiContext.Provider>
    </AppContext.Provider>,
  );
}

start().catch(() => {
  root.render(<p role="alert">Astra Afterglow could not start. Close this tab and open it again.</p>);
});
