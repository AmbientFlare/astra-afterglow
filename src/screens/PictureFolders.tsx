import {useEffect, useRef, useState, type JSX} from 'react';
import {useApp} from '../app/context';
import {makeFolder, ofFolder, removeFile, removeFolder, renameFolder} from '../app/folders';
import {reloadOwn} from '../app/pictures';
import type {OwnFile} from '../contracts';
import {useStore} from '../store/useStore';
import {Choice} from './Choice';

const COVERS = {album: 'The album cover', artist: 'Pictures of the artist'};

/** A small picture of the file, so it can be told apart from the others. */
export function Thumb({file}: {file: OwnFile}): JSX.Element {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const made = URL.createObjectURL(file.blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file.blob]);
  if (url === '') return <span className="thumb" />;
  return file.kind === 'video' ? (
    <video className="thumb" src={url} muted preload="metadata" />
  ) : (
    <img className="thumb" src={url} alt="" loading="lazy" />
  );
}

/** The person's own pictures and clips, in folders. They never leave this computer. */
export function PictureFolders(): JSX.Element {
  const app = useApp();
  const {own} = useStore(app.pictures);
  const {folders, picturesFrom, pictures} = useStore(app.settings);
  const picker = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const [name, setName] = useState('');
  /** The folder being looked at. '' is everything. */
  const [openId, setOpenId] = useState('');
  const open = folders.find((one) => one.id === openId);
  const shown = open === undefined ? own : own.filter((file) => file.folder === open.id);

  const add = async (files: File[]): Promise<void> => {
    const usable = files.filter((file) => !file.type.startsWith('audio/'));
    const {added, refused} = await app.files.add(usable, open?.id);
    const bad = [...refused, ...files.filter((file) => !usable.includes(file)).map((file) => file.name)];
    await reloadOwn(app);
    const notes: string[] = [];
    if (bad.length > 0) notes.push(`These could not be added: ${bad.join(', ')}.`);
    if (added.length > 0 && !app.settings.get().clipNoticeSeen) {
      notes.push('Your own clips are not checked for flashing. Look through them before an event.');
      app.settings.set({clipNoticeSeen: true});
    }
    setMessage(notes.join(' '));
  };
  const run = (work: Promise<void>): void => {
    work.catch(() => setMessage('That did not work. Try again.'));
  };
  const from = Object.fromEntries([
    ['all', 'All my pictures'],
    ...folders.map((one) => [ofFolder(one.id), one.name]),
    ['covers', 'No pictures of mine'],
  ]) as Record<string, string>;

  return (
    <section
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        run(add([...e.dataTransfer.files]));
      }}
    >
      <h2>My pictures and clips</h2>
      <Choice label="Visuals use" value={picturesFrom} from={from} pick={(to) => app.settings.set({picturesFrom: to})} />
      <Choice label="Without my pictures, use" value={pictures} from={COVERS} pick={(to) => app.settings.set({pictures: to})} />
      <div className="actions" role="group" aria-label="Folders">
        <button type="button" aria-pressed={open === undefined} onClick={() => setOpenId('')}>
          Everything
        </button>
        {folders.map((one) => (
          <button key={one.id} type="button" aria-pressed={one.id === openId} onClick={() => setOpenId(one.id)}>
            {one.name}
          </button>
        ))}
      </div>
      <form
        className="actions"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() === '') return;
          setOpenId(makeFolder(app, name.trim()));
          setName('');
        }}
      >
        <input aria-label="New folder name" placeholder="New folder name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Make folder</button>
      </form>
      {open !== undefined && (
        <div className="actions">
          <input
            key={open.id}
            aria-label="Folder name"
            defaultValue={open.name}
            onBlur={(e) => {
              const to = e.target.value.trim();
              if (to === '') e.target.value = open.name;
              else if (to !== open.name) renameFolder(app, open.id, to);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          <button type="button" onClick={() => run(removeFolder(app, open.id))}>
            Remove folder, keep pictures
          </button>
        </div>
      )}
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept="image/*,video/*"
        aria-label="Pictures or clips to add"
        onChange={(e) => {
          run(add([...(e.target.files ?? [])]));
          e.target.value = '';
        }}
      />
      <button type="button" onClick={() => picker.current?.click()}>
        {open === undefined ? 'Add pictures or clips' : `Add to ${open.name}`}
      </button>
      <p className="detail">{shown.length === 0 ? 'Nothing here yet. You can also drop files here.' : `${shown.length} here. You can also drop files here.`}</p>
      {message !== '' && <p role="status">{message}</p>}
      <ul className="files">
        {shown.map((file) => (
          <li key={file.id}>
            <Thumb file={file} />
            <span className="file-name">{file.name}</span>
            <select
              aria-label={`Folder for ${file.name}`}
              value={file.folder ?? ''}
              onChange={(e) => run(app.files.move(file.id, e.target.value).then(() => reloadOwn(app)))}
            >
              <option value="">No folder</option>
              {folders.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
            <button type="button" aria-label={`Remove ${file.name}`} onClick={() => run(removeFile(app, file.id))}>
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
