/** Server messages talk about the computer, never about the TV. */
export function plainWords(message: string): string {
  return message
    .replace(/Fire TV Stick/g, 'computer')
    .replace(/Fire TV/g, 'computer')
    .replace(/\bTV\b/g, 'computer');
}