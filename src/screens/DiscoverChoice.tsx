import type {JSX} from 'react';
import type {Discover} from '../contracts';
import {useApp} from '../app/context';
import {useStore} from '../store/useStore';
import {Choice} from './Choice';

const LEVELS: Record<Discover, string> = {
  familiar: 'Familiar: artists I know',
  mix: 'Mix: sometimes new',
  adventurous: 'Adventurous: often new',
};

/** What kind of songs are added by themselves. */
export function DiscoverChoice(): JSX.Element {
  const app = useApp();
  const {discover} = useStore(app.settings);
  return <Choice label="Discover" value={discover} from={LEVELS} pick={(to) => app.settings.set({discover: to})} />;
}
