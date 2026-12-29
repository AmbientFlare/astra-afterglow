import type {Command, LinkMessage, ShowState} from '../contracts';

/** The slice of BroadcastChannel the two windows share; tests can stand in for it. */
export type Channel = Pick<BroadcastChannel, 'postMessage' | 'close'> & {
  onmessage: ((e: MessageEvent) => void) | null;
};

const send = (ch: Channel, msg: LinkMessage): void => {
  ch.postMessage(msg);
};

/**
 * The control window's end of the link: it answers a show window's hello with
 * the full state, then pushes new state whenever the show asks or changes.
 */
export function controlLink(
  ch: Channel,
  on: {
    state(): ShowState;
    command(c: Command): void;
    problem(message: string): void;
    open(isOpen: boolean): void;
  },
): {push(): void; close(): void} {
  ch.onmessage = (e: MessageEvent) => {
    const msg = e.data as LinkMessage;
    if (msg.type === 'hello') {
      on.open(true);
      send(ch, {type: 'state', state: on.state()});
    } else if (msg.type === 'command') {
      on.command(msg.command);
    } else if (msg.type === 'problem') {
      on.problem(msg.message);
    } else if (msg.type === 'bye') {
      on.open(false);
    }
  };
  return {
    push: () => send(ch, {type: 'state', state: on.state()}),
    close: () => {
      ch.onmessage = null;
      ch.close();
    },
  };
}

/**
 * The show window's end of the link: it announces itself with a hello, lives on
 * the state it is given, and sends commands and problems back.
 */
export function showLink(
  ch: Channel,
  on: {state(s: ShowState): void},
): {command(c: Command): void; problem(message: string): void; hello(): void; close(): void} {
  ch.onmessage = (e: MessageEvent) => {
    const msg = e.data as LinkMessage;
    if (msg.type === 'state') on.state(msg.state);
  };
  send(ch, {type: 'hello'});
  return {
    command: (c: Command) => send(ch, {type: 'command', command: c}),
    problem: (message: string) => send(ch, {type: 'problem', message}),
    /** Said again now and then, so a control window that restarts finds the show. */
    hello: () => send(ch, {type: 'hello'}),
    close: () => {
      ch.onmessage = null;
      send(ch, {type: 'bye'});
      ch.close();
    },
  };
}