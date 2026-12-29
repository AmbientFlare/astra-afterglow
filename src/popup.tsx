import {createRoot} from 'react-dom/client';
import {REMOTE} from './app/remote';
import {Popup} from './screens/Popup';
import {openBlobs} from './store/blobs';
import {createFindArt} from './visuals/art';
import './styles/popup.css';

const find = async (address: string): Promise<Blob> => (await createFindArt(await openBlobs())(address)).blob;

createRoot(document.getElementById('root')!).render(
  <Popup
    channel={new BroadcastChannel(REMOTE)}
    open={() => void chrome.tabs.create({url: 'player.html'})}
    close={() => window.close()}
    find={find}
  />,
);
