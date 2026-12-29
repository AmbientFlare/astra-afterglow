/** The numbered genres of old mp3 and m4a files, in order. */
const NAMES =
  'Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock'.split(
    '|',
  );

export const genreName = (n: number): string => NAMES[n] ?? '';

/** "(17)", "17" and "(17)Rock" all mean Rock. */
export function genreText(text: string): string {
  const t = text.trim();
  const m = /^\((\d+)\)(.*)$/.exec(t);
  if (m) return m[2].trim() || genreName(Number(m[1]));
  return /^\d{1,3}$/.test(t) ? genreName(Number(t)) : t;
}
