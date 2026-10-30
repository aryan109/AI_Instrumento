# The hub: render on this computer, play on any device

This computer has the GPU, so it renders each song's video **once** and stores it. Phones, tablets
and laptops on the same network open the **Play** page and only play the stored video back. They
draw nothing themselves, so even a small or old device can use it.

## Start it

```bash
npm run hub
```

- The first time, it builds the app (a few minutes). Later starts reuse the build unless the code
  changed. `--no-build` always reuses it.
- It prints the addresses to open, for example `http://192.168.50.110:3000/play`.
- It renders a video for every song in `examples/` and `hub/songs/`, one at a time. A 70-second song
  takes about a minute.
- Stop it with Ctrl+C.

Options:
- `--res 1080p` and `--fps 60` give a sharper video (720p and 30 fps by default, which suits phones).
  Changing either renders every song again.
- `--no-render` serves the songs without rendering new ones.
- `--port 3001` uses a different port.

## On the other device

Open the address in the browser (Chrome, Safari, Edge). On a phone, "Add to home screen" makes it
feel like an app.

1. Pick a song. While its video is still being made, the list shows how far along it is.
2. Choose a section. On files that keep one phrase per MIDI track, each track is a section.
3. **Learn**: play the section, loop it, slow it to 50% or 75%. The pitch stays the same.
4. **Practise**: press Start. The video stops at each note and lights the key until you press it,
   then plays on. At the end of the section it shows how many presses were right.
   - Press keys on the on-screen piano.
   - On a laptop, A S D F G H J K L are the white keys and W E T Y U O P the black keys.
   - A MIDI keyboard also works, but only on https (see below).
5. **Add a song (MIDI)** sends a file to the hub, which renders it within a few seconds.

## Where things are kept

- `hub/songs/`: songs added from the Play page.
- `hub/renders/<id>/`: one folder per song, holding `song.mid`, `timeline.json`, `video.mp4` and
  `manifest.json`. The id is a hash of the file, so an edited file renders again.
- `hub/index.json`: the song list the Play page shows.

All of these are local files and stay out of git. Delete a render folder to make that video again.

## Limits

- Browsers only allow a **MIDI keyboard** and the **microphone** on https pages or on localhost.
  From another device, use Tailscale (`tailscale serve 3000`) for an https address, or on Android
  Chrome add the address under `chrome://flags` → "Insecure origins treated as secure".
- The full app (`/learn`, `/` and the rest) still renders in 3D on the device. Use `/play` on small
  devices.
- This computer must be on, with `npm run hub` running.
