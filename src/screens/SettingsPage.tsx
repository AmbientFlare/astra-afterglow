import {useId, type JSX} from 'react';
import {useApp} from '../app/context';
import {LONGEST_MIX, mixSeconds, SHORTEST_MIX} from '../store/settings';
import {useStore} from '../store/useStore';
import {Choice} from './Choice';
import {DiscoverChoice} from './DiscoverChoice';
import {MusicFolders} from './MusicFolders';
import {SpeakerChoice} from './SpeakerChoice';

const LOOKS = {familiar: 'Familiar', big: 'Big and smooth'};

export function SettingsPage(): JSX.Element {
  const app = useApp();
  const s = useStore(app.settings);
  const {server} = useStore(app.view);
  const isLocal = server?.profile.kind === 'local';
  const waiting = app.waiting();
  const crossfade = useId();
  const mix = mixSeconds(s.crossfadeSec);
  // One step below the shortest mix is off.
  const off = SHORTEST_MIX - 1;
  const auto = s.mixStyle === 'auto';
  const whole = s.mixStyle === 'whole';
  const length = whole ? 'Short fades' : mix === 0 ? 'Off' : `${mix} seconds`;
  const set = app.settings.set;
  return (
    <div className="settings">
      <h1>Settings</h1>
      <section>
        <h2>Looks</h2>
        <Choice label="Home look" value={s.homeLook} from={LOOKS} pick={(homeLook) => set({homeLook})} />
        <Choice label="Player look" value={s.playerLook} from={LOOKS} pick={(playerLook) => set({playerLook})} />
      </section>
      <section>
        <h2>Sound</h2>
        <SpeakerChoice />
        <Choice
          label="Mixing songs"
          value={s.mixStyle}
          from={{auto: 'Fit each pair of songs', set: 'Always the same length', whole: 'Whole songs, short fades'}}
          pick={(mixStyle) => set({mixStyle})}
        />
        <div className="setting">
          <label htmlFor={crossfade}>Crossfade</label>
          <input
            id={crossfade}
            type="range"
            min={off}
            max={LONGEST_MIX}
            step={1}
            value={mix || off}
            aria-valuetext={auto ? 'Fits the songs' : length}
            onChange={(e) => {
              const to = Number(e.target.value);
              // Picking a length means wanting that length.
              set({crossfadeSec: to === off ? 0 : to, mixStyle: 'set'});
            }}
          />
          <output htmlFor={crossfade}>{auto ? 'Fits the songs' : length}</output>
        </div>
        <p className="detail">Songs with a similar speed are mixed on the beat.</p>
        <label className="setting">
          Even out volume
          <input
            type="checkbox"
            checked={s.evenVolume === 'auto'}
            onChange={(e) => set({evenVolume: e.target.checked ? 'auto' : 'off'})}
          />
        </label>
      </section>
      <section>
        <h2>Discover</h2>
        <DiscoverChoice />
        <p className="detail">
          This is for the songs that are added when your queue runs out. It learns from what you finish, skip and put in
          playlists. That stays in this browser.
        </p>
        <button
          type="button"
          onClick={() => void app.forgetTaste().then(() => app.notify('It starts over with learning what you like.'))}
        >
          Forget what I like
        </button>
      </section>
      <section>
        <h2>Lyrics</h2>
        <label className="setting">
          Find lyrics on LRCLIB
          <input type="checkbox" checked={s.findLyrics} onChange={(e) => set({findLyrics: e.target.checked})} />
        </label>
        <p className="detail">
          LRCLIB is a free lyrics site. It has lyrics your server may miss, and for some songs the time of every word. It
          gets the song, artist and album names and the length, only when you open the lyrics.
        </p>
      </section>
      {isLocal && app.local !== null && <MusicFolders local={app.local} />}
      {server !== null && !isLocal && (
        <section>
          <h2>Your library</h2>
          <p className="detail">Songs with a genre are easier to find, and it helps to pick songs that go together.</p>
          <button type="button" onClick={() => app.go({name: 'tags'})}>
            Find songs with no genre
          </button>
        </section>
      )}
      <section>
        <h2>Help and account</h2>
        {server !== null && (
          <p className="detail">
            {isLocal
              ? 'You are listening to the music on this computer.'
              : `Signed in to ${server.profile.product} as ${server.profile.userName}`}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={() => app.view.set({menu: 'help'})}>
            Show all keys
          </button>
          {isLocal ? (
            <button type="button" onClick={() => void app.useServer()}>
              {waiting === null ? 'Use a music server' : `Back to ${waiting.product}`}
            </button>
          ) : (
            <>
              {app.local !== null && (
                <button type="button" onClick={() => void app.useLocal()}>
                  Use music on this computer
                </button>
              )}
              <button type="button" onClick={() => void app.signOut()}>
                Sign out
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
