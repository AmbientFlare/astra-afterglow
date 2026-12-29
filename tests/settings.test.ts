import {expect, test, vi} from 'vitest';
import {createSettings, DEFAULTS, SETTINGS_KEY} from '../src/store/settings';
import {fakeKv} from './fakes';

test('starts with the defaults', () => {
  const s = createSettings(fakeKv()).get();
  expect(s).toEqual(DEFAULTS);
  expect(s).toMatchObject({homeLook: 'familiar', playerLook: 'big', whenQueueEnds: 'similar', crossfadeSec: 6, volume: 1});
});
test('a change is saved, announced and still there next time', () => {
  const kv = fakeKv(), s = createSettings(kv), heard = vi.fn();
  s.subscribe(heard);
  s.set({light: 'dim'});
  expect(heard).toHaveBeenCalledTimes(1);
  expect(createSettings(kv).get().light).toBe('dim');
});
test('damaged settings fall back to the defaults', () => {
  expect(createSettings(fakeKv({[SETTINGS_KEY]: '{oops'})).get()).toEqual(DEFAULTS);
  expect(createSettings(fakeKv({[SETTINGS_KEY]: '[1]'})).get()).toEqual(DEFAULTS);
});
