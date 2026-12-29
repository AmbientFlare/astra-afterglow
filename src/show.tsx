import {createRoot} from 'react-dom/client';
import {CHANNEL} from './app/control';
import {connectShowWindow} from './app/showWindow';
import {receiveSound, SOUND_CHANNEL} from './link/soundLink';
import {createAwake} from './sound/awake';
import {openBlobs} from './store/blobs';
import {createFindArt} from './visuals/art';
import {Visual, VisualContext, type VisualTools} from './visuals/Visual';
import './styles/visual.css';

// Never any words here, not even for an error: this is what the room sees.
const root = createRoot(document.getElementById('root')!);

async function start(): Promise<void> {
  const tools: VisualTools = {
    hearing: receiveSound(new BroadcastChannel(SOUND_CHANNEL)),
    find: createFindArt(await openBlobs()),
    onBad: () => undefined,
  };
  // The projector must not go dark either.
  createAwake()(true);
  const leave = connectShowWindow(window, new BroadcastChannel(CHANNEL), (state) =>
    root.render(
      <VisualContext.Provider value={tools}>
        <div className="wall">
          <Visual state={state} />
        </div>
      </VisualContext.Provider>,
    ),
  );
  window.addEventListener('pagehide', leave);
}

start().catch(() => undefined);
