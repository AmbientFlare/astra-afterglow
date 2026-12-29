import {useEffect, useState} from 'react';

/** Covers kept on this computer have to be opened first. */
export function useCoverSource(url: string, open?: (address: string) => Promise<Blob>): string {
  const [opened, setOpened] = useState({url: '', src: ''});
  const saved = url.startsWith('saved-art:');
  useEffect(() => {
    if (!saved || open === undefined) return;
    let src = '';
    let gone = false;
    open(url).then(
      (blob) => {
        if (gone) return;
        src = URL.createObjectURL(blob);
        setOpened({url, src});
      },
      () => undefined,
    );
    return () => {
      gone = true;
      URL.revokeObjectURL(src);
    };
  }, [url, saved, open]);
  if (!saved) return url;
  return opened.url === url ? opened.src : '';
}
