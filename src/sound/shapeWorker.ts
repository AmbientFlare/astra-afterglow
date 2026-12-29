import {shapeOf} from './shape';
import {bend} from './bend';
import {toWav} from './wav';

export type Task = {id: number; sound: Float32Array[]} | {id: number; channels: Float32Array[]; rate: number} | {id: number; bend: Float32Array[]; rate: number; by: number};

/** Both sides as one. */
function together(sides: Float32Array[]): Float32Array {
  const [sound, ...others] = sides;
  if (others.length === 0) return sound;
  for (let i = 0; i < sound.length; i++) {
    for (const one of others) sound[i] += one[i];
    sound[i] /= sides.length;
  }
  return sound;
}

// Its own thread, so that the visuals never stutter while a song is looked at.
self.onmessage = (e: MessageEvent<Task>): void => {
  const task = e.data;
  if ('sound' in task) return self.postMessage({id: task.id, answer: shapeOf(together(task.sound))});
  if ('bend' in task) {
    const made = bend(task.bend, task.rate, task.by);
    return self.postMessage({id: task.id, answer: made}, {transfer: made.map((one) => one.buffer)});
  }
  const wav = toWav(task.channels, task.rate);
  // As a file, the browser keeps it outside the app's own memory.
  self.postMessage({id: task.id, answer: new Blob([wav], {type: 'audio/wav'})});
};
