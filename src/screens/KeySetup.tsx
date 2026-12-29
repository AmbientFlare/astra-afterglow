import {useState, type JSX} from 'react';
import {useApp} from '../app/context';
import {DJ_ACTIONS, keysOf, setKey} from '../app/djActions';
import {useStore} from '../store/useStore';

/** The person's own keys for the DJ buttons. */
export function KeySetup(): JSX.Element {
  const app = useApp();
  useStore(app.settings);
  const keys = keysOf(app);
  const [message, setMessage] = useState('');
  return (
    <section>
      <h2>Keys for the DJ page</h2>
      <p className="detail">Click a box and press the key you want. Backspace empties it. These keys work on the DJ page and over the player.</p>
      {message !== '' && <p role="status">{message}</p>}
      <div className="key-list">
        {DJ_ACTIONS.map(({id, name}) => (
          <label key={id}>
            {name}
            <input
              readOnly
              value={keys[id].toUpperCase()}
              onKeyDown={(e) => {
                if (e.key === 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
                e.preventDefault();
                const empty = e.key === 'Backspace' || e.key === 'Delete';
                if (e.key.length > 1 && !empty) return;
                const good = setKey(app, id, empty ? '' : e.key.toLowerCase());
                setMessage(good ? '' : `${e.key === ' ' ? 'Space' : e.key.toUpperCase()} already does something else. Try another key.`);
              }}
            />
          </label>
        ))}
      </div>
      <button type="button" onClick={() => app.settings.set({keys: {}})}>
        Use the normal keys
      </button>
    </section>
  );
}
