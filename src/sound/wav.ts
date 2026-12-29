/** Plain, uncompressed sound: the only kind browsers jump around in without landing a little off. */
export function toWav(channels: Float32Array[], rate: number): ArrayBuffer {
  const count = channels.length;
  const length = channels[0].length;
  const size = length * count * 2;
  const out = new ArrayBuffer(44 + size);
  const head = new DataView(out);
  const word = (at: number, text: string): void => {
    for (let i = 0; i < 4; i++) head.setUint8(at + i, text.charCodeAt(i));
  };
  word(0, 'RIFF');
  head.setUint32(4, 36 + size, true);
  word(8, 'WAVE');
  word(12, 'fmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, count, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * count * 2, true);
  head.setUint16(32, count * 2, true);
  head.setUint16(34, 16, true);
  word(36, 'data');
  head.setUint32(40, size, true);
  const body = new Int16Array(out, 44);
  for (let c = 0; c < count; c++) {
    const from = channels[c];
    for (let i = 0; i < length; i++) body[i * count + c] = Math.round(Math.max(-1, Math.min(1, from[i])) * 32767);
  }
  return out;
}
