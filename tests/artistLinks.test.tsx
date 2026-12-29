import {fireEvent, screen} from '@testing-library/react';
import {expect, test} from 'vitest';
import {fakeApp} from './fakeApp';
import {app, click, show} from './screen';

const top = () => app.view.get().stack.at(-1);

test('the artist under an album on Home opens that artist', async () => {
  show(await fakeApp());
  fireEvent.click((await screen.findAllByRole('button', {name: 'The Testers'}))[0]);
  expect(top()).toEqual({name: 'artist', id: 'ar1'});
});

test('the artist beside a song opens that artist, and the music is left alone', async () => {
  show(await fakeApp());
  click('Albums');
  fireEvent.click(await screen.findByRole('button', {name: 'First Album'}));
  await screen.findByRole('button', {name: 'Song 2'});
  const links = screen.getAllByRole('button', {name: 'The Testers'});
  fireEvent.click(links[links.length - 1]);
  expect(top()).toEqual({name: 'artist', id: 'ar1'});
  expect(app.player.getState().queue).toEqual([]);
});
