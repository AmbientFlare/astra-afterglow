import type {JSX} from 'react';
import {useApp} from '../app/context';
import {useStore} from '../store/useStore';

/** The one switch for who mixes. */
export function AutoDj(): JSX.Element | null {
  const app = useApp();
  const {autoDj} = useStore(app.settings);
  return app.dj === null ? null : (
    <button
      type="button"
      className="auto-dj"
      aria-pressed={autoDj}
      title={autoDj ? 'The songs mix themselves. Press to do it yourself.' : 'Press and the songs mix themselves.'}
      onClick={() => app.settings.set({autoDj: !autoDj})}
    >
      Auto DJ {autoDj ? 'on' : 'off'}
    </button>
  );
}
