# Store listing

**Name:** Astra Afterglow

**Short text (132 letters at most):** Play your own music, with visuals that move to the beat. For your desk, a party or a projector.

**Category:** Entertainment

**Website:** https://watchastra.com/afterglow/

**Privacy policy:** https://watchastra.com/afterglow/privacy/

**Single purpose:** play the user's own music, with visuals that move to it.

**Pictures:** the five in `docs/images`, 1280 x 800.

**Source for Firefox:** the source of the release on GitHub. Node 22 on Linux or macOS with `zip`, then `npm ci` and `npm run pack`. The result is in `release/firefox`.

**Long text**

Your own music, with visuals that move to it.

Astra Afterglow plays the music folders on your computer, or from your Navidrome, Jellyfin, Emby or other Subsonic server. Open the show window on a projector, send the sound to the PA, and run the night from one page.

- Ten visuals, with your album covers or your own pictures and clips
- Songs mixed on the beat, in the way that suits each pair
- Simple DJ: effects, loops and sound pads that land on the beat by themselves
- Song grabs: put a piece of a song on a pad and drop it back in, on the beat
- Advanced DJ: two decks and a mixer, with wheels, cue, sync, loops and pads
- Auto DJ: leave it on and it mixes by itself, or switch it off and do it yourself
- Headphones to hear the next song before the room does
- DJ decks that speak MIDI, like the DDJ-FLX4, in Chrome and Edge
- Dead air skipped, and a similar song added when the queue runs low
- A Discover setting for how often you hear artists you have not played yet
- Help with finding songs that have no genre
- Playlists saved on the computer, so a lost connection does not stop the party
- Playlists imported from a file saved from Spotify, Apple Music and others, using the songs you already have
- Lyrics that follow the song, word by word where somebody timed them, from your server or from LRCLIB, a free lyrics site
- A small player under the toolbar button
- A blackout button, and a projector window with no menus or song names
- Mouse, keyboard or game controller

You need your own music, in a folder or on a server. Astra Afterglow comes with no music.

Some visuals move fast. They are held back from flashing the whole screen, but smaller flashes can still happen.

**Why it asks for what it asks**

- *Access to your server's address:* to sign in, show your library and play. Asked for when you type the address, and only for that address.
- *Unlimited storage:* to save playlists, pictures and clips for an event.
- *Microphone, only after "Pick the speakers":* browsers need it before they name the speakers. Nothing is recorded.
- *MIDI, only after "Connect" for a DJ deck:* to read its buttons and knobs and set its lights.

**Data collected:** we receive nothing. When the lyrics are opened, the song title, artist, album and length go to LRCLIB (lrclib.net) to find them. A switch in Settings turns that off.

**Remote code:** none.

**For the reviewer:** it plays a folder with music files, picked on the first page, so no server is needed. To test one, Navidrome's public demo server can be used, if it is up; its address and login are on navidrome.org.
