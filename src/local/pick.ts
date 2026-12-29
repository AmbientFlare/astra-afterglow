import type {Picked} from './localMusic';

type Picker = (o: {id: string; mode: 'read'; startIn: 'music'}) => Promise<FileSystemDirectoryHandle>;

/** Chrome and Edge can remember a folder; Firefox hands over the files each time. */
export const canRemember = (): boolean => 'showDirectoryPicker' in window;

/** Lets the person choose a folder. null when they changed their mind. */
export async function pickFolder(): Promise<Picked | null> {
  if (canRemember()) {
    try {
      const pick = (window as unknown as {showDirectoryPicker: Picker}).showDirectoryPicker;
      const from = await pick.call(window, {id: 'music', mode: 'read', startIn: 'music'});
      return {name: from.name, from};
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return null;
      throw e;
    }
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.webkitdirectory = true;
  return new Promise((resolve) => {
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const files = [...(input.files ?? [])];
      if (files.length === 0) return resolve(null);
      const cut = files[0].webkitRelativePath.indexOf('/');
      resolve({
        name: files[0].webkitRelativePath.slice(0, cut),
        from: files.map((file) => ({path: file.webkitRelativePath.slice(cut + 1), file})),
      });
    };
    input.click();
  });
}
