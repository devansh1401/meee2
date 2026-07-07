# site radio

the `♪ radio` toggle in the header is a tiny live radio. it plays through one
reused `<audio>` element and tries the `STATIONS` list in
`src/components/MusicToggle.astro` in order, settling on the first gentle
lofi / instrumental stream that connects. no accounts or api keys; stream
urls come from the open [radio-browser.info](https://www.radio-browser.info)
directory. everything plays at 25% volume with a slow fade-in.

`theme.mp3` in this folder is the last-resort fallback (last entry in the
list) — it plays when no station is reachable, so the toggle always works. to
change it, replace the file; keep it instrumental, gentle, and loopable.

## fallback track

- **gymnopédie no. 1** — composed by erik satie (public domain), arranged and
  performed by kevin macleod (incompetech.com)
- license: [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) —
  attribution required (kept here and shown in the toggle's tooltip when the
  fallback is playing)
- source: [wikimedia commons](https://commons.wikimedia.org/wiki/File:Gymnopedie_No._1_(ISRC_USUAN1100787).mp3),
  re-encoded to 112kbps

## changing stations

edit `STATIONS` in `src/components/MusicToggle.astro` — each entry is a stream
url plus a credit line (shown in the toggle's tooltip). find stations at
radio-browser.info; use https urls only (http streams are blocked on a
deployed https site), and prefer direct mp3/aac streams (hls `.m3u8` urls
don't play in most browsers' audio elements). keep the static `theme.mp3`
entry last so there's always a fallback.
