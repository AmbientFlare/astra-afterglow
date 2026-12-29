import {useEffect, useRef, type RefObject} from 'react';

/** Focuses a menu's first button when it opens, and gives the focus back when it closes. */
export function useMenuFocus<T extends HTMLElement>(): RefObject<T | null> {
  const menu = useRef<T>(null);
  useEffect(() => {
    const before = document.activeElement;
    menu.current?.querySelector('button')?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return menu;
}
