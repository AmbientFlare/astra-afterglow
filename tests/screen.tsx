import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach} from 'vitest';
import type {App} from '../src/app/app';
import {AppContext} from '../src/app/context';
import {Root} from '../src/screens/Root';

/** The app on screen in the current test. */
export let app: App;
export const show = (a: App) => { app = a; render(<AppContext.Provider value={a}><Root /></AppContext.Provider>); };
export const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', {name}));
export const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), {target: {value}});
afterEach(() => { app?.player.stop(); cleanup(); });
