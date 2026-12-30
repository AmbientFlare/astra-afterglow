# Astra Afterglow for the browser

**[Website](https://watchastra.com/afterglow/)** · **[Chrome Web Store](https://chromewebstore.google.com/detail/astra-afterglow/ppcjkkdeolpfakpjnfmhpmlimhokhefd)** · **[Download](https://github.com/AmbientFlare/astra-afterglow/releases/latest)** · **[Privacy](https://watchastra.com/afterglow/privacy/)**

![Advanced DJ: two decks with a mixer between them](docs/images/advanced-dj.png)

A music player for your own music server, with visuals that move to the beat.
Use it at your desk, or put the visuals on a projector and the music through the
PA. It is a plugin for Chrome, Edge and Firefox.

This is an early version. It is in the Chrome Web Store, and not in the Firefox store yet.

## Install it

**Chrome, Edge, Brave and other Chromium browsers**

Add it from the [Chrome Web Store](https://chromewebstore.google.com/detail/astra-afterglow/ppcjkkdeolpfakpjnfmhpmlimhokhefd). New versions install by themselves. Edge may first ask
you to allow extensions from other stores.

**Chromium browsers, without the store**

1. Download `astra-afterglow-chrome.zip` from the
   [latest release](https://github.com/AmbientFlare/astra-afterglow/releases/latest) or from
   [watchastra.com](https://watchastra.com/afterglow/#download), and unpack it in a folder you
   will keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and pick that folder.

It does not update by itself this way. For a new version, replace the files in the same folder
and press the reload button on the extension.

**Firefox**

Firefox only keeps plugins that Mozilla has signed, and this one is not signed yet. You can try it
until you close Firefox: unpack `astra-afterglow-firefox.zip`, open
`about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick
`manifest.json`.

## What it does

- Plays music folders on this computer, without a server.
- Plays from Navidrome and other servers that speak Subsonic, and from Jellyfin
  and Emby.
- Ten visuals. They can use the album covers, or your own pictures and clips.
- **Psychedelic DJ**, one page to run a night from: the queue, song search,
  playlists, the visuals and a blackout button.
- Lyrics that follow the song, word by word where somebody timed them, from your server
  or from LRCLIB.
- A separate show window for the projector. It never shows menus or song names.
- Mixes each pair of songs in the way that suits them: long and on the beat, short, or
  hardly at all. You can also set one length. Dead air is skipped.
- **Simple DJ**: buttons for bass cut, echo, sweep, build up and drop, loop and
  stutter, eight sound pads and an equalizer. Everything lands on the beat.
- **Song grabs**, in both: press Grab and the beats you just heard land on a pad. Drop them
  back in later, in the same song or another one, on top of it or instead of it. They come in
  on the beat, at the speed of the song.
- **Advanced DJ**, one button away: two real decks and a mixer, laid out like a
  Pioneer DDJ-FLX4. Wheels to scratch and nudge, cue and play, sync, loops, and eight pads
  per deck for marks, loops, beat jumps, sounds, effects and key changes. The music plays on
  when you switch.
- **Auto DJ**, a switch in both. On, it feeds both decks from one queue and does the mixing,
  and you can still play with everything. Off, you are the DJ. If a song runs out, the
  next one starts.
- Headphones: hear a deck before the room does, on a second sound output or on outputs 3
  and 4 of a DJ deck.
- Works with DJ decks that speak MIDI. The DDJ-FLX4 is set up already, and others can be
  taught: click a control on the screen, then move the one on the deck.
- DJ keys you can change yourself.
- Keeps going: when the queue runs low it adds a similar song.
- **Discover** sets how often that song is by an artist you have not played yet. It
  learns from what you finish, skip and put in playlists.
- Finds songs with no genre and offers one, going by the rest of your library.
  Nothing changes until you save it.
- Saves playlists on the computer, so the music survives a lost connection.
- Imports playlists saved as a file from Spotify, Apple Music and other apps, using
  the songs you already have.
- A small player under the toolbar button.
- Works with a mouse, a keyboard or a game controller.

## What was tested

| | |
|---|---|
| Navidrome, Jellyfin 12, Emby 4.10 | Tested with real servers |
| Gonic, LMS, Airsonic, Ampache | Tested with real servers |
| Other Subsonic servers | Should work, not tested |
| Songs in MP3, ALAC, WMA and WavPack | Played from Emby, Gonic, LMS, Airsonic and Ampache |
| Chromium | Tested |
| Firefox 162 | Signing in, playing and the visuals tested |
| DJ decks | The DDJ-FLX4 setup was tested with made-up signals, not yet with a real one |
| Edge | Same build as Chrome, not tested by itself |
| Safari | Not supported yet |

## Good to know

- LMS needs an API key to sign in. Ampache needs an API key or its separate Subsonic
  password. You make them in your account on the server.
- Browsers cannot play some kinds of song, like WMA. The server has to convert
  those. On Ampache you must turn that on in its settings file.
- You cannot rename playlists on Emby from here.
- Genres can be saved to Jellyfin and Emby, with a login that manages the server.
  Other servers only read them from the music files, so there you get a list to use
  with a tagging program.
- In Firefox you pick your music folder again after a restart. Chrome may ask you to
  allow the folder again.
- DJ decks need Chrome or Edge.
- Bluetooth headphones play late. Use a cable to cue songs.
- Mixing by hand and loops need songs up to ten minutes long.
- The beat is worked out from the sound and can be wrong. In Advanced DJ you can set it
  right, and it is remembered for that song.
- Firefox may not offer a choice of speakers. Pick them in the computer's sound
  settings instead.
- The visuals are held back from flashing the whole screen. Smaller flashes, and
  flashes in your own clips, can still happen. Look through your clips before an
  event, and warn guests who are sensitive to flashing light.

## Build it

You need Node 22 or newer, and `zip`.

```bash
npm ci
npm run check
npm test
npm run pack
```

`npm run pack` puts a zip for each browser in `release/`, next to the same files
unpacked.

- **Chrome or Edge:** open `chrome://extensions` or `edge://extensions`, turn on
  Developer mode, choose **Load unpacked** and pick `release/chrome`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, choose **Load
  Temporary Add-on** and pick `release/firefox/manifest.json`.

## Privacy

It talks to your music server, and to LRCLIB for lyrics, which you can switch off. We receive nothing. See [PRIVACY.md](PRIVACY.md).

## License

Astra Afterglow is open source under the [GNU AGPL, version 3](LICENSE). You can use it, change it and
share it. If you give people a changed version, or let them use one over a network, you must offer
them its source code under the same license.

**Want to use it in a closed product?** You need a commercial license from Blueprint Business
Consulting LLC. Write to admin@ambientflare.com.

The software it contains from others is listed in [NOTICES](public/NOTICES.txt).

Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

Astra Afterglow is an independent project. It is not made or endorsed by AlphaTheta (Pioneer DJ), LRCLIB or
the makers of the browsers and music servers named here. Their names belong to their owners.
