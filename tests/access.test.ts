import {expect, test} from 'vitest';
import {originsFor} from '../src/servers/access';
import {plainWords} from '../src/servers/words';

test('asks only for the address that was typed', () => {
  expect(originsFor('http://192.168.1.5:4533/music')).toEqual(['http://192.168.1.5/*']);
  expect(originsFor(' HTTPS://Music.Example.com ')).toEqual(['https://music.example.com/*']);
  expect(originsFor('192.168.1.5:4533')).toEqual(['http://192.168.1.5/*', 'https://192.168.1.5/*']);
});
test('nonsense asks for nothing', () => {
  expect(originsFor('')).toEqual([]);
  expect(originsFor('my server')).toEqual([]);
});
test('messages written for the TV talk about the computer', () => {
  expect(plainWords('Your server signed this TV out. Sign in again.')).toBe('Your server signed this computer out. Sign in again.');
  expect(plainWords('Restart the Fire TV to get it back.')).toBe('Restart the computer to get it back.');
});
