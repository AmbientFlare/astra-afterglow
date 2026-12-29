interface ScreenPlace {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
}
/** Chrome and Edge can say where the other screens are, once the person allows it. */
type ScreenWindow = Window & {
  getScreenDetails?(): Promise<{screens: ScreenPlace[]; currentScreen: ScreenPlace}>;
};

const NAME = 'astra-music-show';

/** Opens the show window, on the second screen when there is one the browser will tell us about. */
export async function openShow(win: ScreenWindow, notify: (message: string) => void): Promise<void> {
  let place = 'width=960,height=540';
  const {isExtended} = win.screen as Screen & {isExtended?: boolean};
  if (isExtended === true && win.getScreenDetails !== undefined) {
    try {
      const {screens, currentScreen} = await win.getScreenDetails();
      const other = screens.find((one) => one !== currentScreen);
      if (other !== undefined) {
        place = `left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
      }
    } catch {
      // Not allowed: then it is dragged there by hand.
    }
  }
  if (win.open('show.html', NAME, `popup,${place}`) === null) {
    notify('The browser blocked the show window. Allow pop-ups here, then try again.');
  }
}
