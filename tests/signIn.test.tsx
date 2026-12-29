import {screen} from '@testing-library/react';
import {expect, test, vi} from 'vitest';
import {ServerError} from '../src/shared';
import {fakeApp} from './fakeApp';
import {found, profile} from './fakes';
import {click, show, type} from './screen';

test('sign in: address, then name and password, then Home', async () => {
  const signIn = vi.fn(async () => profile);
  show(await fakeApp({signedIn: false, servers: {signIn}}));
  type('Server address', 'music.test'); click('Connect');
  await screen.findByText('Navidrome');
  type('User name', 'sam'); type('Password', 'secret'); click('Sign in');
  await screen.findByRole('heading', {name: 'Home'});
  expect(signIn).toHaveBeenCalledWith(found, {type: 'password', userName: 'sam', password: 'secret'});
});
test('sign in: refusing permission is explained, and nothing is contacted', async () => {
  const detect = vi.fn();
  show(await fakeApp({signedIn: false, allow: false, servers: {detect}}));
  type('Server address', 'music.test'); click('Connect');
  expect((await screen.findByRole('alert')).textContent).toBe('Astra Afterglow needs your permission to reach that address.');
  expect(detect).not.toHaveBeenCalled();
});
test('sign in: a wrong password shows the reason and keeps the form', async () => {
  show(await fakeApp({signedIn: false, servers: {signIn: async () => { throw new ServerError('auth', 'Wrong name or password.'); }}}));
  type('Server address', 'music.test'); click('Connect');
  await screen.findByText('Navidrome');
  click('Sign in');
  expect((await screen.findByRole('alert')).textContent).toBe('Wrong name or password.');
  expect(screen.getByLabelText('Password')).toBeTruthy();
});
