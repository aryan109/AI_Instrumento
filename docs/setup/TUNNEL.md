# Plan: a fixed https address for the hub, internal use only

Status: **plan, not set up.** Nothing here runs until you have done "What I need from you" below.

## The goal

- One fixed address, for example `https://play.yourdomain.com`, that works from any phone or laptop,
  at home or away, with **no Tailscale** on those devices.
- Only the people you name can open it: they sign in once with an email code.
- Videos still render on this computer (the GPU is here). The address only carries them out.
- https unlocks what plain http cannot: MIDI keyboards and the microphone on phones and laptops, and a
  Play page that opens fully offline once installed.

## How it works

```
phone / laptop ──https──▶ Cloudflare (sign-in check) ──tunnel──▶ cloudflared on this PC ──▶ hub :3000
```

- **Cloudflare Tunnel**: a small program (`cloudflared`) on this computer opens an outgoing connection
  to Cloudflare. Nothing is opened on your router, and your home address stays hidden. It does not
  conflict with Tailscale.
- **Cloudflare Access**: Cloudflare asks every visitor to sign in before any request reaches the hub.
  The free plan covers up to 50 people. Sign-in is a one-time code sent to an email you have allowed.
- **On the local network** nothing changes: `http://keysutra.local/play` with the access code keeps
  working, and is faster at home because it skips the internet.

## What I will build (about half a day, then a test with you)

1. **`npm run hub -- --tunnel`**: starts `cloudflared` with the tunnel's token (kept in
   `hub/tunnel.json`, never in git) and prints the https address. Optionally installed as a Windows
   service so the address works whenever the PC is on, even before `npm run hub` runs (it then shows
   "the hub is starting").
2. **Trust the sign-in, not the route**: requests through the tunnel reach the hub from `localhost`,
   so "local" can no longer mean "trusted". The middleware will check Cloudflare's signed sign-in
   token (the `Cf-Access-Jwt-Assertion` header: signature, audience and expiry, against your team's
   public keys). Requests without a valid one on the public address are refused. The access code stays
   for the local network.
3. **Installable, offline Play page** (https only): a web app manifest and a service worker, so "Add
   to home screen" gives an app icon, and the page and kept songs open with no connection at all.
4. **MIDI keyboard on phones and laptops**: already in the Play page; it switches on by itself on https.
5. **Who is who**: the signed-in email shows on the page, ready for per-person progress later.
6. Tests for the token check (valid, expired, wrong audience, missing), and the guide in
   `docs/setup/HUB.md`.

## What I need from you

1. **A domain on Cloudflare.** Do you have one? If it is with another registrar, its nameservers must
   move to Cloudflare (Cloudflare shows the two names to set), or you buy one through Cloudflare
   (about US$10 a year). Tell me the domain and the name you want, for example `play.yourdomain.com`.
2. **A Cloudflare account, signed in by you.** I will not create accounts or type passwords. Turning
   on Zero Trust may ask for a card even on the free plan.
3. **The emails allowed in** (yours, and anyone else for now).
4. **Your OK to install `cloudflared`** on this computer (`winget install Cloudflare.cloudflared`) and
   to send the hub's traffic through Cloudflare. That is a change from "everything stays on this
   device": the videos and song names then pass through Cloudflare's network (encrypted, and only to
   people who signed in).

## Setting it up together (about 20 minutes)

1. You sign in to the Cloudflare dashboard in a browser on this PC.
2. **Zero Trust → Networks → Tunnels → Create a tunnel** (type *Cloudflared*), named `keysutra-hub`.
   Copy the token it shows; I save it to `hub/tunnel.json`.
3. In the tunnel, add a **public hostname**: `play.yourdomain.com` → `http://localhost:3000`.
4. **Zero Trust → Access → Applications → Add → Self-hosted**: the same hostname, with a policy
   "Allow" for the emails from step 3 above, signing in with a one-time PIN. Copy the application's
   **AUD tag** and your **team name** (`<team>.cloudflareaccess.com`); I put both in `hub/tunnel.json`.
5. I start the hub with `--tunnel` and we check from your phone on mobile data (Wi-Fi off): sign in
   with the emailed code, pick a song, play, keep it on the device, then a MIDI keyboard over USB-C.

## Things to know

- **This computer must be on** for the address to work, as it is today. Making it work while the PC
  is off is a later step: the videos would be uploaded to cloud storage (Cloudflare R2, private with
  short-lived links) and the page hosted by Cloudflare too. Rendering stays here.
- **Speed away from home** depends on this PC's upload speed: a 720p video needs about 6 Mbit/s to
  play without waiting. "Keep on this device" at home avoids it entirely.
- **Video through Cloudflare**: for a few internal users this is ordinary use. Serving lots of video
  to many people is what Cloudflare's paid video and storage products are for; that matters only when
  this becomes a public service.
- **Alternatives considered**: *Tailscale Funnel* gives a fixed https address but no sign-in in front
  of it, so it is not internal-only. *ngrok* has a free fixed address, but its sign-in check is paid.
  *Opening a router port* exposes your home address and needs certificates and a sign-in system built
  from scratch.
