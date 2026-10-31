import { describe, it, expect, afterEach, vi } from 'vitest';
import { corsHeaders, isAppOrigin } from '../apps/web/src/access';
import { connectHub, forgetHub, hubFetch, hubLink, hubUrl, normalizeHubAddress } from '../apps/web/src/components/play/hub-client';
import { isLightDevice } from '../apps/web/src/components/play/device';

/** a stand-in for the phone/desktop app: a window with the Tauri marker and a localStorage */
function asApp() {
  const store = new Map<string, string>();
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
}

describe('the apps reach the hub', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('only the apps may call the hub from another origin', () => {
    expect(isAppOrigin('http://tauri.localhost')).toBe(true);
    expect(isAppOrigin('https://tauri.localhost')).toBe(true);
    expect(isAppOrigin('tauri://localhost')).toBe(true);
    expect(isAppOrigin('http://tauri.localhost.evil.example')).toBe(false);
    expect(isAppOrigin('http://evil.example')).toBe(false);
    expect(isAppOrigin(null)).toBe(false);
    expect(corsHeaders('http://tauri.localhost')['access-control-allow-headers']).toContain('x-keysutra-key');
  });

  it('typed hub addresses become a base address', () => {
    expect(normalizeHubAddress('')).toBe('http://keysutra.local');
    expect(normalizeHubAddress(' keysutra.local ')).toBe('http://keysutra.local');
    expect(normalizeHubAddress('192.168.1.20:3000/')).toBe('http://192.168.1.20:3000');
    expect(normalizeHubAddress('http://192.168.1.20/play')).toBe('http://192.168.1.20');
    expect(normalizeHubAddress('https://hub.example.com')).toBe('https://hub.example.com');
  });

  it('in a browser the hub is the page itself, with no key', () => {
    expect(hubLink()).toEqual({ base: '', key: '' });
    expect(hubUrl('/api/hub/renders/a/video.mp4')).toBe('/api/hub/renders/a/video.mp4');
  });

  it('in the app: connect keeps the address and key, which then go with every request', async () => {
    asApp();
    expect(hubLink()).toBeNull();
    expect(await hubFetch('/api/hub/songs')).toBeNull();

    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/hub/unlock')) {
        const { code } = JSON.parse(String(init?.body));
        return code === 'ABCD-EFGH' ? Response.json({ key: 'k+/=' }) : Response.json({ error: 'That code is not right.' }, { status: 401 });
      }
      return Response.json({ songs: [] });
    });
    vi.stubGlobal('fetch', fetch);

    expect(await connectHub('192.168.1.20', 'WRONG')).toEqual({ ok: false, error: 'That code is not right.' });
    expect(hubLink()).toBeNull();
    expect(await connectHub('192.168.1.20', 'ABCD-EFGH')).toEqual({ ok: true });
    expect(hubLink()).toEqual({ base: 'http://192.168.1.20', key: 'k+/=' });

    await hubFetch('/api/hub/songs');
    const [url, init] = fetch.mock.calls.at(-1)!;
    expect(url).toBe('http://192.168.1.20/api/hub/songs');
    expect(new Headers(init?.headers).get('x-keysutra-key')).toBe('k+/=');
    expect(hubUrl('/api/hub/renders/a/video.mp4')).toBe('http://192.168.1.20/api/hub/renders/a/video.mp4?k=k%2B%2F%3D');

    forgetHub();
    expect(hubLink()).toBeNull();
  });

  it('says so plainly when no hub answers', async () => {
    asApp();
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('network');
    });
    const r = await connectHub('keysutra.local', 'ABCD-EFGH');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/No hub answers at http:\/\/keysutra\.local/);
  });

  it('phones and small machines are pointed to Play', () => {
    expect(isLightDevice({ deviceMemory: 2, hardwareConcurrency: 8 }, 1400)).toBe(true);
    expect(isLightDevice({ deviceMemory: 8, hardwareConcurrency: 4 }, 1400)).toBe(true);
    expect(isLightDevice({ deviceMemory: 8, hardwareConcurrency: 8, maxTouchPoints: 5 }, 390)).toBe(true);
    expect(isLightDevice({ deviceMemory: 8, hardwareConcurrency: 8, maxTouchPoints: 5 }, 1024)).toBe(false);
    expect(isLightDevice({ deviceMemory: 16, hardwareConcurrency: 12 }, 1920)).toBe(false);
    expect(isLightDevice({}, 1920)).toBe(false);
  });
});
