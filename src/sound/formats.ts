/**
 * The one place that knows how a codec name becomes a MIME type for the audio
 * element. The browser answers canPlayType; an empty answer means no.
 */
const TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  alac: 'audio/mp4; codecs="alac"',
  flac: 'audio/flac',
  vorbis: 'audio/ogg; codecs="vorbis"',
  opus: 'audio/ogg; codecs="opus"',
  wav: 'audio/wav',
};

/**
 * ask() is HTMLAudioElement.canPlayType: '' means no, anything else means yes.
 * Codecs with no known type, like wma, are no without asking.
 */
export function createCanPlay(
  ask: (mime: string) => string,
): (codec: string, container: string) => boolean {
  return (codec: string, container: string): boolean => {
    const c = codec.trim().toLowerCase();
    const box = container.trim().toLowerCase();
    let mime: string | undefined;
    if (c === 'pcm') {
      // Raw PCM only has a home in a wav container; aiff and the rest are no.
      mime = box === 'wav' ? 'audio/wav' : undefined;
    } else if ((c === 'opus' || c === 'vorbis') && box === 'webm') {
      // Opus and vorbis really live in a webm container, not an ogg one.
      mime = `audio/webm; codecs="${c}"`;
    } else {
      mime = TYPES[c];
    }
    return mime !== undefined && ask(mime) !== '';
  };
}