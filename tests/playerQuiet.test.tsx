import {act, fireEvent, screen} from '@testing-library/react';
import {expect, test} from 'vitest';
import {fakeApp} from './fakeApp';
import {songs} from './fakes';
import {app, click, show} from './screen';

test('the cover, names and lyrics stay away from the visual until asked for', async () => {
  show(await fakeApp());
  act(() => {
    app.player.play(songs, {context: {type: 'songs', name: 'x'}});
    app.go({name: 'player'});
  });
  const page = document.querySelector('.player')!;
  fireEvent.mouseMove(window);
  expect(page.classList.contains('words')).toBe(false);
  click('Lyrics');
  expect(page.classList.contains('words')).toBe(true);
  expect(screen.getByRole('button', {name: 'Lyrics'}).getAttribute('aria-pressed')).toBe('true');
  click('Lyrics');
  expect(page.classList.contains('words')).toBe(false);
});
