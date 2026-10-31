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
- It prints the addresses to open and the **access code**:
  - `http://keysutra.local/play`: a fixed name that always points at this computer's Wi-Fi or Ethernet
    address, never at Tailscale or a virtual adapter. No port number is needed while port 80 is free.
  - `http://192.168.50.110/play` (the plain address): for devices that do not resolve `.local` names.
- It renders a video for every song in `examples/` and `hub/songs/`, one at a time. A 70-second song
  takes about a minute.
- Stop it with Ctrl+C.

Options:
- `--res 1080p` and `--fps 60` give a sharper video (720p and 30 fps by default, which suits phones).
  Changing either renders every song again.
- `--no-render` serves the songs without rendering new ones.
- `--port 3001` uses a different port for the app (port 80 still forwards to it).
- `--name studio` answers to `http://studio.local` instead. `--no-mdns` turns the name off.
- `--code piano-2026` sets the access code (it is kept in `hub/access.json`). `--open` asks for none.

## On the other device

Open `http://keysutra.local/play` in the browser (Chrome, Safari, Edge) and type the access code
once; the device remembers it for a year. On a phone, "Add to home screen" makes it feel like an app.

- The name works out of the box on iPhone, iPad, Mac, Windows and Linux, and on recent Android
  versions. If a device says the site cannot be found, use the plain address instead.
- Tailscale can stay off on the other devices: the name and the address are on your own network.

1. Pick a song. While its video is still being made, the list shows how far along it is.
2. Choose a section. On files that keep one phrase per MIDI track, each track is a section.
3. **Learn**: play the section, loop it, slow it to 50% or 75%. The pitch stays the same.
4. **Practise**: press Start. The video stops at each note and lights the key until you press it,
   then plays on. At the end of the section it shows how many presses were right.
   - Press keys on the on-screen piano.
   - On a laptop, A S D F G H J K L are the white keys and W E T Y U O P the black keys.
   - A MIDI keyboard also works, but only on https (see below).
5. **Keep on this device** downloads the song's video (about 50 MB for a 70-second song). It then
   plays from the device: it starts at once, seeks instantly, and still plays when the hub is off
   while the Play page is open. "Remove" frees the space.
6. **Add a song (MIDI)** sends a file to the hub, which renders it within a few seconds.

## In the phone or desktop app

**The Android app needs no hub:** its build copies every finished song into the app, and new
songs come as a new app version ([ANDROID.md](ANDROID.md), section 4). So before building it, let
the hub finish rendering (at 1080p for a tablet: `npm run hub -- --res 1080p`).

The desktop apps (Windows, Mac) carry the pages inside, so they reach the hub by its address:

1. Open **Play** (it is in the menu; on a phone the Library also suggests it).
2. The first time, it asks for the **hub address** (`keysutra.local` is filled in; use the plain
   address if that is not found) and the **access code**. It remembers both. **Change** next to the
   hub's address in the list connects to another one.
3. **Keep every song on this device** is on: each finished song downloads once (about 50 MB each),
   one at a time. After that the phone plays every song with no Wi-Fi and no hub, even from a cold
   start, and only ever plays finished videos, so a slow phone keeps all of Learn and Practise.
   Turn it off to keep only the songs you choose.
4. A **MIDI keyboard** (USB-OTG or Bluetooth) works in Practise, because the app has native MIDI;
   no https is needed.

## Where things are kept

- `hub/songs/`: songs added from the Play page.
- `hub/renders/<id>/`: one folder per song, holding `song.mid`, `timeline.json`, `video.mp4` and
  `manifest.json`. The id is a hash of the file, so an edited file renders again.
- `hub/index.json`: the song list the Play page shows.
- `hub/access.json`: the access code. Change it with `--code`; every device then asks again.

All of these are local files and stay out of git. Delete a render folder to make that video again.

## Who can use it

Only devices on your network, and only with the access code: every page, song list and video asks for
it. Wrong codes are slowed down after five tries a minute. The code travels over plain http, so treat
it as a door lock for the house, not a bank vault; the hosted service below adds https and real logins.

## Limits

- Browsers only allow a **MIDI keyboard** and the **microphone** on https pages or on localhost.
  From another device, use Tailscale (`tailscale serve 3000`) for an https address, or on Android
  Chrome add the address under `chrome://flags` → "Insecure origins treated as secure".
- The full app (`/learn`, `/` and the rest) still renders in 3D on the device. Use `/play` on small
  devices; the Library suggests it on phones and on machines with 4 GB or 4 cores or fewer.
- This computer must be on, with `npm run hub` running. Kept songs play without it only while the
  Play page is already open: loading the page from scratch offline needs https (see below).

## Next: a hosted service

The hub is built so the same pieces can move to the cloud later:
- **Address**: a tunnel (for example Cloudflare Tunnel) gives a fixed `https://` name that works
  from anywhere, with no Tailscale on the devices. With https, MIDI keyboards, the microphone and fully
  offline pages also work.
- **Who can use it**: the access code becomes a real sign-in (for example Cloudflare Access with
  email codes), so it stays internal.
- **Videos**: rendered files can live in a storage bucket (for example Cloudflare R2), served through
  short-lived signed links so they stay private.

Each of these needs an account and sends data off this computer, so none is turned on yet. The plan,
and what it needs from you, is in [TUNNEL.md](TUNNEL.md).
