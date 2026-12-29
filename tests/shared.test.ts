import {expect, test} from 'vitest';
import {createPlayer, servers} from '../src/shared';
test('loads', () => { expect(typeof servers.detect).toBe('function'); expect(typeof createPlayer).toBe('function'); });
