import type {JSX} from 'react';
import {DJ_ACTIONS, keysOf} from '../app/djActions';
import {useApp} from '../app/context';
import {VISUALS} from '../contracts';
import type {RoomLight} from '../shared';
import {useStore} from '../store/useStore';
import {useMenuFocus} from './useMenuFocus';
import {Looks} from './VisualExtras';

export const LIGHTS: Array<{id: RoomLight; name: string}> = [
  {id: 'dim', name: 'Dim'},
  {id: 'medium', name: 'Medium'},
  {id: 'bright', name: 'Bright'},
];

/** Stays open after a pick, so visuals can be compared. */
export function VisualMenu(): JSX.Element {
  const app = useApp();
  const {visual, light} = useStore(app.settings);
  const menu = useMenuFocus<HTMLDivElement>();
  const close = (): void => app.view.set({menu: null});
  return (
    <>
      <div className="behind-menu" onClick={close} />
      <div className="menu visual-menu" role="dialog" aria-label="Visual options" ref={menu}>
        <h2>Visual</h2>
        <div className="choices">
          {VISUALS.map((one) => (
            <button
              key={one.id}
              type="button"
              aria-pressed={one.id === visual}
              onClick={() => app.settings.set({visual: one.id, lookId: ''})}
            >
              {one.name}
            </button>
          ))}
        </div>
        <h2>Room light</h2>
        <div className="choices">
          {LIGHTS.map((one) => (
            <button
              key={one.id}
              type="button"
              aria-pressed={one.id === light}
              onClick={() => app.settings.set({light: one.id})}
            >
              {one.name}
            </button>
          ))}
        </div>
        <Looks />
        <button type="button" onClick={() => app.go({name: 'event'})}>
          Pictures, folders and more
        </button>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
    </>
  );
}

/** What it does, on the keyboard, on a controller. */
const KEYS: Array<[string, string, string]> = [
  ['Previous / next visual', 'Left / Right', 'D-pad left / right'],
  ['Room light', 'Up / Down', 'D-pad up / down'],
  ['Open controls, or choose', 'Enter', 'A'],
  ['Song options', 'Hold Enter', 'Hold A'],
  ['Visual options', 'M', 'Y'],
  ['Back', 'Backspace or Esc', 'B'],
  ['Play / pause', 'Space', 'X'],
  ['Previous / next song', ', and .', 'LB / RB'],
  ['Move within the song', 'Hold , or .', 'Hold LB / RB'],
  ['Blackout', 'B', 'View button'],
  ['Full screen', 'F', 'Menu button'],
  ['Pick a visual directly', '1 to 9, 0', ''],
  ['Search', '/', ''],
  ['Show all keys', '?', ''],
];

export function HelpDialog(): JSX.Element {
  const app = useApp();
  const djKeys = keysOf(app);
  const dialog = useMenuFocus<HTMLDivElement>();
  const close = (): void => app.view.set({menu: null});
  return (
    <>
      <div className="behind-menu" onClick={close} />
      <div className="menu help" role="dialog" aria-label="Keys" ref={dialog}>
        <table>
          <thead>
            <tr>
              <th>To do this</th>
              <th>Keyboard</th>
              <th>Controller</th>
            </tr>
          </thead>
          <tbody>
            {KEYS.map(([what, keyboard, controller]) => (
              <tr key={what}>
                <td>{what}</td>
                <td>{keyboard}</td>
                <td>{controller}</td>
              </tr>
            ))}
            {app.dj !== null &&
              DJ_ACTIONS.filter(({id}) => djKeys[id] !== '').map(({id, name}) => (
                <tr key={id}>
                  <td>{name}</td>
                  <td>{djKeys[id].toUpperCase()}</td>
                  <td />
                </tr>
              ))}
          </tbody>
        </table>
        <p className="detail">While browsing, the arrows and D-pad move between items.</p>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
    </>
  );
}
