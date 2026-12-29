import type {JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import {choicesFor, choicesOf, ofFile, ofFolder, setPictures, togglePictures} from '../app/folders';
import type {Folder, OwnFile} from '../contracts';
import {useStore} from '../store/useStore';
import {Thumb} from './PictureFolders';
import {useMenuFocus} from './useMenuFocus';

function nameOf(choice: string, folders: Folder[], own: OwnFile[]): string {
  const folder = folders.find((one) => ofFolder(one.id) === choice);
  return folder?.name ?? own.find((file) => ofFile(file.id) === choice)?.name ?? '';
}

/** Which songs have pictures of their own. */
export function SongPicturesList(): JSX.Element {
  const app = useApp();
  const {own} = useStore(app.pictures);
  const {songPictures, folders} = useStore(app.settings);
  const {queue, index} = usePlayer();
  const song = queue[index]?.song;
  return (
    <section>
      <h2>Pictures for certain songs</h2>
      <p className="detail">For any other song, right-click it and pick Choose its pictures.</p>
      {song !== undefined && (
        <button type="button" onClick={() => app.view.set({menu: 'songPictures', menuSong: song})}>
          Choose pictures for {song.title}
        </button>
      )}
      <ul className="files">
        {songPictures.map((one) => (
          <li key={one.key}>
            <span className="file-name">
              {one.title}, {one.artist}
            </span>
            <span className="detail">{choicesOf(one).map((choice) => nameOf(choice, folders, own)).join(', ')}</span>
            <button
              type="button"
              aria-label={`Remove the pictures for ${one.title}`}
              onClick={() => app.settings.set({songPictures: songPictures.filter((other) => other.key !== one.key)})}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SongPicturesDialog(): JSX.Element {
  const app = useApp();
  const {menuSong} = useStore(app.view);
  const {own} = useStore(app.pictures);
  const {folders} = useStore(app.settings);
  const dialog = useMenuFocus<HTMLDivElement>();
  const now = choicesFor(app, menuSong ?? undefined);
  const close = (): void => app.view.set({menu: null, menuSong: null});
  const choice = (show: string, what: JSX.Element | string): JSX.Element => (
    <button
      key={show}
      type="button"
      aria-pressed={now.includes(show)}
      onClick={() => menuSong !== null && togglePictures(app, menuSong, show)}
    >
      {what}
    </button>
  );
  return (
    <>
      <div className="behind-menu" onClick={close} />
      <div className="menu visual-menu" role="dialog" aria-label="Pictures for this song" ref={dialog}>
        <h2>Pictures for {menuSong?.title}</h2>
        <p className="detail">Pick as many as you like. They take turns while the song plays.</p>
        <button type="button" aria-pressed={now.length === 0} onClick={() => menuSong !== null && setPictures(app, menuSong, [])}>
          The same as other songs
        </button>
        {folders.length > 0 && <h2>Folders</h2>}
        <div className="choices">{folders.map((one) => choice(ofFolder(one.id), one.name))}</div>
        {own.length > 0 ? <h2>Pictures and clips</h2> : <p>Add pictures on the Psychedelic DJ page first.</p>}
        <div className="choices">
          {own.map((file) =>
            choice(
              ofFile(file.id),
              <span className="pick-file">
                <Thumb file={file} />
                {file.name}
              </span>,
            ),
          )}
        </div>
        <button type="button" onClick={close}>
          Done
        </button>
      </div>
    </>
  );
}
