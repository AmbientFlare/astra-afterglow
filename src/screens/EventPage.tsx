import type {JSX, ReactNode} from 'react';
import {useApp} from '../app/context';
import type {DjTab} from '../contracts';
import {useStore} from '../store/useStore';
import {switchLevel} from '../app/djActions';
import {DjDeck} from './DjDeck';
import {DjDecks} from './DjDecks';
import {DjMusic} from './DjMusic';
import {DjPerform} from './DjPerform';
import {KeySetup} from './KeySetup';
import {EventPlaylists} from './EventPlaylists';
import {PictureFolders} from './PictureFolders';
import {SongPicturesList} from './SongPictures';
import {SpeakerChoice} from './SpeakerChoice';
import {VisualSettings} from './VisualSettings';

const CHECKLIST = ['Plug in the laptop', 'Turn off sleep', 'Silence notifications'];

const TABS: Array<{id: DjTab; name: string; show(): ReactNode}> = [
  {id: 'music', name: 'Music', show: () => <DjMusic />},
  {id: 'perform', name: 'Perform', show: () => <DjPerform />},
  {id: 'visuals', name: 'Visuals', show: () => <VisualSettings />},
  {
    id: 'pictures',
    name: 'Pictures',
    show: () => (
      <>
        <PictureFolders />
        <SongPicturesList />
      </>
    ),
  },
  {
    id: 'ready',
    name: 'Get ready',
    show: () => (
      <>
        <EventPlaylists />
        <section>
          <h2>Before the event</h2>
          {CHECKLIST.map((item) => (
            <label key={item} className="check">
              <input type="checkbox" />
              {item}
            </label>
          ))}
          <SpeakerChoice />
        </section>
        <KeySetup />
      </>
    ),
  },
];

export function EventPage(): JSX.Element {
  const app = useApp();
  const {djTab} = useStore(app.view);
  const {djLevel} = useStore(app.settings);
  const advanced = djLevel === 'advanced' && app.dj?.desk !== undefined;
  return (
    <div className={advanced ? 'event event-advanced' : 'event'}>
      <header>
        <h1>Psychedelic DJ</h1>
        <div className="actions" role="group" aria-label="What to change">
          {TABS.map((tab) => (
            <button key={tab.id} type="button" aria-pressed={tab.id === djTab} onClick={() => app.view.set({djTab: tab.id})}>
              {tab.name}
            </button>
          ))}
        </div>
        {app.dj?.desk !== undefined && (
          <button type="button" title="The music and the visuals go on" onClick={() => switchLevel(app)}>
            {advanced ? 'Back to Simple DJ' : 'Advanced DJ'}
          </button>
        )}
      </header>
      <DjDeck />
      {advanced && <DjDecks />}
      {/* All of them stay, so a search or a tick is still there on the way back. */}
      {TABS.map((tab) => (
        <div key={tab.id} className={`desk desk-${tab.id}`} hidden={tab.id !== djTab}>
          {tab.show()}
        </div>
      ))}
    </div>
  );
}
