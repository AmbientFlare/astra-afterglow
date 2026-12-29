import {VISUALS, type ShowState} from '../contracts';
import type {FindArt} from './art';
import {Calm} from './calm';
import {Ear} from './ear';
import {bind, program, put, target, texture, type Program, type Target} from './gl';
import {LOOKS} from './looks';
import {COMMON, CORNERS, EFFECTS, withEffect} from './shaders';
import {Slots, type Slot} from './slots';

const W = 960;
const H = 540;
const LIGHT = {dim: 0, medium: 1, bright: 2};
const FEEL = {calm: 0.55, normal: 1, wild: 1.35};
/** The visuals with sliders of their own. For the others, painter turns up what they all share. */
export const HAS_KNOBS = ['clipmix', 'melt', 'projection'];

/** The room light, from the mockup, and how much light is kept (see Calm). */
const LAMP = `precision mediump float; varying vec2 uv; uniform sampler2D prev; uniform float glow, keep, vivid;
void main(){ vec3 c=texture2D(prev,uv).rgb*keep; c=clamp(mix(vec3(dot(c,vec3(.3,.59,.11))),c,vivid),0.,1.); vec3 lamp=vec3(1.,.84,.68);
  vec3 dim=pow(c,vec3(1.08))*.5*vec3(1.,.9,.8); vec3 up=(1.-exp(-c*2.3))/.9; float y=dot(up,vec3(.3,.59,.11));
  vec3 lit=1.-(1.-clamp(mix(vec3(y),up,.88),0.,1.)*.92)*(1.-lamp*.4);
  gl_FragColor=vec4(glow<1.?mix(dim,c,glow):mix(c,lit,glow-1.),1.); }`;
const COPY = 'precision mediump float; varying vec2 uv; uniform sampler2D prev; void main(){ gl_FragColor=texture2D(prev,uv); }';
const SMALL = [32, 18] as const;

const own = (s: ShowState): boolean => HAS_KNOBS.includes(s.visual);

export interface Painter {
  set(state: ShowState): void;
  frame(ms: number, smooth: Uint8Array, raw: Uint8Array): void;
  close(): void;
}

export function createPainter(canvas: HTMLCanvasElement, find: FindArt, onBad: (address: string) => void): Painter {
  canvas.width = W;
  canvas.height = H;
  const gl = canvas.getContext('webgl', {antialias: false, alpha: false});
  if (gl === null) throw new Error('This browser cannot draw the visuals.');
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // Each is made when first shown: all at once would freeze the window.
  const made = new Map<string, Program>();
  const shader = (text: string): Program => {
    const known = made.get(text) ?? program(gl, CORNERS, text);
    made.set(text, known);
    return known;
  };
  let [now, before]: Target[] = [target(gl, W, H), target(gl, W, H)];
  const mixes = [target(gl, W, H), target(gl, W, H)];
  const small = target(gl, ...SMALL);
  const pixels = new Uint8Array(SMALL[0] * SMALL[1] * 4);
  const ear = new Ear();
  const spectrum = texture(gl, 64, 1, gl.LUMINANCE, ear.bands);
  const plain = (): WebGLTexture => texture(gl, 1, 1, gl.RGB, new Uint8Array([40, 36, 44]));
  const cover = plain();
  const fan = plain();
  const soft = plain();
  const slots = new Slots(gl, [plain(), plain()], find, onBad);
  const calm = new Calm();
  let state: ShowState | null = null;
  let base = 0;
  let glow = 1;
  let last = 0;
  let clock = 0;
  let closed = false;
  const shown = {cover: '', fan: ''};

  const loadInto = async (what: 'cover' | 'fan', address: string, w: number, h: number): Promise<void> => {
    if (address === '' || shown[what] === address) return;
    shown[what] = address;
    const image = await find(address).then(({blob}) => createImageBitmap(blob));
    if (closed || shown[what] !== address) return image.close();
    const sheet = document.createElement('canvas');
    sheet.width = w;
    sheet.height = h;
    const scale = Math.max(w / image.width, h / image.height);
    const [iw, ih] = [image.width * scale, image.height * scale];
    sheet.getContext('2d')!.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
    image.close();
    put(gl, 7, what === 'cover' ? cover : fan, sheet);
    if (what === 'fan') return;
    const small = document.createElement('canvas');
    small.width = small.height = 96;
    const paint = small.getContext('2d')!;
    paint.filter = 'blur(7px)';
    paint.drawImage(sheet, -12, -12, 120, 120);
    put(gl, 7, soft, small);
  };

  const run = (p: Program, out: Target, a: Slot, b: Slot, artUnit: number, t: number, s: ShowState): void => {
    p.use();
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.frame);
    ['prev', 'spec', 'art', 'art2', 'cover', 'fan', 'soft'].forEach((name, i) => gl.uniform1i(p.at(name), i));
    gl.uniform1i(p.at('art'), artUnit);
    const feel = FEEL[s.feel] * (own(s) ? 1 : 2 * s.knobs[1]);
    const values: Record<string, number> = {
      t, ph: ear.phase, bass: ear.bass * feel, mid: ear.mid * feel, treb: ear.treb * feel, beat: ear.beat * feel,
      age: ear.age, hue: ear.hue % 1, am: slots.mix, cut: ear.cut % 512, since: ear.sinceCut,
      fx: b.effect, fx0: a.effect, tr: slots.transition,
    };
    for (const name in values) gl.uniform1f(p.at(name), values[name]);
    const slide = (x: Slot): number => 0.5 - 0.5 * Math.cos((Math.PI * x.age) / x.hold);
    gl.uniform4f(p.at('fa'), a.aspect, slide(a), a.lift, 0);
    gl.uniform4f(p.at('fb'), b.aspect, slide(b), b.lift, 0);
    gl.uniform4f(p.at('kn'), ...s.knobs);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const brightness = (): number => {
    const copy = shader(COPY);
    copy.use();
    gl.uniform1i(copy.at('prev'), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, small.frame);
    gl.viewport(0, 0, ...SMALL);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, ...SMALL, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.viewport(0, 0, W, H);
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) sum += 0.3 * pixels[i] + 0.59 * pixels[i + 1] + 0.11 * pixels[i + 2];
    return sum / (255 * SMALL[0] * SMALL[1]);
  };

  return {
    set(next) {
      state = next;
      base = Math.max(0, VISUALS.findIndex((one) => one.id === next.visual));
      slots.setList(next.pictures, base, next.knobs[3]);
      const first = next.cover || next.pictures[0] || '';
      loadInto('cover', first, 640, 640).catch(() => (shown.cover = ''));
      loadInto('fan', next.fan || first, 1024, 576).catch(() => (shown.fan = ''));
    },
    frame(ms, smooth, raw) {
      if (state === null || closed || gl.isContextLost()) return;
      const dt = Math.min(0.05, (ms - last) / 1000 || 0.016);
      last = ms;
      const speed = state.knobs[3];
      ear.pace = own(state) ? 1 : 4 ** (2 * speed - 1);
      clock += dt * ear.pace;
      if (ear.listen(dt, smooth, raw, state.playing)) slots.onBeat(base, speed);
      slots.tick(dt, base, speed);
      bind(gl, 1, spectrum);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, ear.bands);
      const {to} = slots;
      const from = slots.from.art === null ? to : slots.from;
      bind(gl, 2, from.texture);
      bind(gl, 3, to.texture);
      bind(gl, 4, cover);
      bind(gl, 5, fan);
      bind(gl, 6, soft);
      bind(gl, 0, before.texture);
      gl.viewport(0, 0, W, H);
      const t = clock;
      if (base === 1) {
        // Clip Mix: draw each picture with its own effect, then blend the two.
        const effect = (slot: Slot): Program => shader(COMMON + withEffect(EFFECTS[Math.floor(slot.effect)]));
        bind(gl, 4, null);
        bind(gl, 5, null);
        run(effect(to), mixes[0], to, to, 3, t, state);
        if (slots.mix < 1) run(effect(from), mixes[1], from, from, 2, t, state);
        bind(gl, 4, mixes[0].texture);
        bind(gl, 5, mixes[1].texture);
      }
      run(shader(COMMON + LOOKS[base]), now, from, to, 2, t, state);
      bind(gl, 0, now.texture);
      const keep = calm.keep(brightness(), dt);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const lamp = shader(LAMP);
      lamp.use();
      gl.uniform1i(lamp.at('prev'), 0);
      glow += (LIGHT[state.light] - glow) * Math.min(1, dt * 3);
      gl.uniform1f(lamp.at('glow'), glow);
      gl.uniform1f(lamp.at('keep'), keep);
      gl.uniform1f(lamp.at('vivid'), own(state) ? 1 : 2 * state.knobs[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      [now, before] = [before, now];
    },
    close() {
      closed = true;
      // Browsers allow only a few of these at a time, and are slow to clean up.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      slots.close();
    },
  };
}
