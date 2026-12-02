/* ========================================================
   PWA tests (issue #27): install button (Android), Add to Home
   Screen hint (iPhone/iPad), service worker caching rules.
   ======================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import pwaModule from '../js/pwa.js';
import swModule from '../sw.js';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fromRoot = (path) => join(root, path);

const { PwaSupport, isAppleMobile, isInstalled, canUseServiceWorker, IOS_HINT_DISMISSED_KEY } = pwaModule;
const { APP_SHELL, CACHE_VERSION, FONT_CACHE, routeFor, installShell, removeOldCaches, respond } = swModule;

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';

/* ---------- a pretend window, so each test controls the device ---------- */
function fakeWindow({ userAgent = ANDROID, platform = 'Linux', maxTouchPoints = 5, standalone = false,
  protocol = 'https:', hostname = 'iamazurecore.github.io', serviceWorker = true } = {}) {
  const listeners = {};
  const nav = { userAgent, platform, maxTouchPoints };
  if (serviceWorker) nav.serviceWorker = { register: vi.fn(async () => ({ scope: './' })) };
  return {
    document,
    navigator: nav,
    location: { protocol, hostname },
    localStorage,
    matchMedia: (query) => ({ matches: standalone && query === '(display-mode: standalone)' }),
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    fire: (type, event) => (listeners[type] || []).forEach((fn) => fn(event)),
  };
}

function addPageMarkup() {
  document.body.innerHTML = `
    <button id="installBtn" hidden>Install app</button>
    <aside id="iosInstallHint" hidden><button data-action="dismiss-ios-hint"></button></aside>`;
}

function fakeInstallPrompt(outcome = 'accepted') {
  return { preventDefault: vi.fn(), prompt: vi.fn(), userChoice: Promise.resolve({ outcome }) };
}

beforeEach(addPageMarkup);
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('device checks', () => {
  it('recognises iPhone and the newer iPads that report as a Mac with touch', () => {
    expect(isAppleMobile({ userAgent: IPHONE })).toBe(true);
    expect(isAppleMobile({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isAppleMobile({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    expect(isAppleMobile({ userAgent: ANDROID })).toBe(false);
  });

  it('knows when it was opened from the home screen', () => {
    expect(isInstalled(fakeWindow({ standalone: true }))).toBe(true);
    expect(isInstalled({ ...fakeWindow(), navigator: { standalone: true } })).toBe(true); // iOS Safari
    expect(isInstalled(fakeWindow())).toBe(false);
  });

  it('uses the service worker only on HTTPS or this computer', () => {
    expect(canUseServiceWorker(fakeWindow())).toBe(true);
    expect(canUseServiceWorker(fakeWindow({ protocol: 'http:', hostname: 'localhost' }))).toBe(true);
    expect(canUseServiceWorker(fakeWindow({ protocol: 'http:', hostname: 'example.com' }))).toBe(false);
    expect(canUseServiceWorker(fakeWindow({ protocol: 'file:', hostname: '' }))).toBe(false);
    expect(canUseServiceWorker(fakeWindow({ serviceWorker: false }))).toBe(false);
  });
});

describe('offline support', () => {
  it('registers sw.js on a secure site', async () => {
    const win = fakeWindow();
    new PwaSupport(win).start();
    expect(win.navigator.serviceWorker.register).toHaveBeenCalledWith('sw.js');
  });

  it('does not try when opened as a file, and never throws', async () => {
    const win = fakeWindow({ protocol: 'file:', hostname: '' });
    expect(await new PwaSupport(win).registerServiceWorker()).toBeNull();
    expect(win.navigator.serviceWorker.register).not.toHaveBeenCalled();
  });

  it('a failed registration is logged, not shown as a crash', async () => {
    const win = fakeWindow();
    win.navigator.serviceWorker.register.mockRejectedValue(new Error('blocked'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await new PwaSupport(win).registerServiceWorker()).toBeNull();
    expect(warn).toHaveBeenCalled();
  });
});

describe('Android: Install app button', () => {
  it('stays hidden until the browser says the app can be installed', () => {
    const win = fakeWindow();
    new PwaSupport(win).start();
    expect(document.getElementById('installBtn').hidden).toBe(true);

    const prompt = fakeInstallPrompt();
    win.fire('beforeinstallprompt', prompt);
    expect(prompt.preventDefault).toHaveBeenCalled();
    expect(document.getElementById('installBtn').hidden).toBe(false);
  });

  it('clicking it opens the install prompt once and hides the button', async () => {
    const win = fakeWindow();
    const pwa = new PwaSupport(win);
    pwa.start();
    const prompt = fakeInstallPrompt('accepted');
    win.fire('beforeinstallprompt', prompt);

    expect(await pwa.install()).toBe('accepted');
    expect(prompt.prompt).toHaveBeenCalledTimes(1);
    expect(document.getElementById('installBtn').hidden).toBe(true);
    expect(await pwa.install()).toBe('unavailable'); // a prompt can only be used once
  });

  it('the real button click triggers the prompt', () => {
    const win = fakeWindow();
    new PwaSupport(win).start();
    const prompt = fakeInstallPrompt();
    win.fire('beforeinstallprompt', prompt);
    document.getElementById('installBtn').click();
    expect(prompt.prompt).toHaveBeenCalled();
  });

  it('hides the button once the app is installed', () => {
    const win = fakeWindow();
    new PwaSupport(win).start();
    win.fire('beforeinstallprompt', fakeInstallPrompt());
    win.fire('appinstalled', {});
    expect(document.getElementById('installBtn').hidden).toBe(true);
  });

  it('shows nothing when the app is already open from the home screen', () => {
    const win = fakeWindow({ standalone: true });
    new PwaSupport(win).start();
    win.fire('beforeinstallprompt', fakeInstallPrompt());
    expect(document.getElementById('installBtn').hidden).toBe(true);
  });

  it('never shows the iPhone hint on Android', () => {
    new PwaSupport(fakeWindow()).start();
    expect(document.getElementById('iosInstallHint').hidden).toBe(true);
  });
});

describe('iPhone / iPad: Add to Home Screen hint', () => {
  it('shows the hint in Safari', () => {
    new PwaSupport(fakeWindow({ userAgent: IPHONE, platform: 'iPhone' })).start();
    expect(document.getElementById('iosInstallHint').hidden).toBe(false);
  });

  it('closing it hides it and it stays closed next time', () => {
    new PwaSupport(fakeWindow({ userAgent: IPHONE, platform: 'iPhone' })).start();
    document.querySelector('[data-action="dismiss-ios-hint"]').click();
    expect(document.getElementById('iosInstallHint').hidden).toBe(true);
    expect(localStorage.getItem(IOS_HINT_DISMISSED_KEY)).toBe('1');

    addPageMarkup(); // next visit
    new PwaSupport(fakeWindow({ userAgent: IPHONE, platform: 'iPhone' })).start();
    expect(document.getElementById('iosInstallHint').hidden).toBe(true);
  });

  it('is not shown once added to the home screen', () => {
    const win = { ...fakeWindow({ userAgent: IPHONE, platform: 'iPhone' }) };
    win.navigator.standalone = true;
    new PwaSupport(win).start();
    expect(document.getElementById('iosInstallHint').hidden).toBe(true);
  });

  it('still works when storage is blocked (private browsing)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    new PwaSupport(fakeWindow({ userAgent: IPHONE, platform: 'iPhone' })).start();
    expect(() => document.querySelector('[data-action="dismiss-ios-hint"]').click()).not.toThrow();
    expect(document.getElementById('iosInstallHint').hidden).toBe(true);
  });
});

/* ---------------- service worker ---------------- */

const ORIGIN = 'https://iamazurecore.github.io';
const req = (path, { method = 'GET', mode = 'no-cors', origin = ORIGIN } = {}) =>
  ({ url: path.startsWith('http') ? path : `${origin}/task-manager/${path}`, method, mode });

/** A pretend CacheStorage that stores responses by URL (or path). */
function fakeCaches() {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    const key = (r) => (typeof r === 'string' ? r : r.url);
    return {
      addAll: async (list) => list.forEach((path) => store.set(path, { ok: true, body: `cached ${path}` })),
      put: async (r, response) => store.set(key(r), response),
      match: async (r) => store.get(key(r)),
    };
  };
  return {
    stores,
    open,
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  };
}
const response = (body, ok = true) => ({ ok, body, type: 'basic', clone() { return this; } });

describe('service worker rules', () => {
  it('sends each kind of request to the right rule', () => {
    expect(routeFor(req('', { mode: 'navigate' }), ORIGIN)).toBe('page');
    expect(routeFor(req('js/app.js'), ORIGIN)).toBe('app-file');
    expect(routeFor(req('https://fonts.gstatic.com/s/inter.woff2'), ORIGIN)).toBe('font');
  });

  it('never touches Supabase login/sync or any change request', () => {
    expect(routeFor(req('https://abc.supabase.co/auth/v1/token'), ORIGIN)).toBe('skip');
    expect(routeFor(req('https://abc.supabase.co/rest/v1/tasks'), ORIGIN)).toBe('skip');
    expect(routeFor(req('js/app.js', { method: 'POST' }), ORIGIN)).toBe('skip');
    expect(respond(req('https://abc.supabase.co/rest/v1/tasks'), ORIGIN, fakeCaches(), vi.fn())).toBeNull();
  });

  it('install saves the whole app shell', async () => {
    const cs = fakeCaches();
    await installShell(cs);
    expect([...cs.stores.get(CACHE_VERSION).keys()]).toEqual(APP_SHELL);
  });

  it('every file in the app shell exists, so install cannot fail on a typo', () => {
    APP_SHELL.filter((path) => path !== './').forEach((path) => {
      expect(existsSync(fromRoot(path)), path).toBe(true);
    });
  });

  it('the app shell lists every script that index.html loads', () => {
    const html = readFileSync(fromRoot('index.html'), 'utf8');
    const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
    [...scripts, ...styles].forEach((path) => expect(APP_SHELL).toContain(path));
  });

  it('activate deletes old versions but keeps the current caches', async () => {
    const cs = fakeCaches();
    await cs.open('taskline-v0');
    await cs.open(CACHE_VERSION);
    await cs.open(FONT_CACHE);
    await removeOldCaches(cs);
    expect(await cs.keys()).toEqual([CACHE_VERSION, FONT_CACHE]);
  });

  it('pages come from the network when online, and the copy is saved', async () => {
    const cs = fakeCaches();
    const page = req('', { mode: 'navigate' });
    const fetchFn = vi.fn(async () => response('fresh page'));
    expect((await respond(page, ORIGIN, cs, fetchFn)).body).toBe('fresh page');
    expect((await (await cs.open(CACHE_VERSION)).match(page)).body).toBe('fresh page');
  });

  it('offline, pages fall back to the saved index.html', async () => {
    const cs = fakeCaches();
    await installShell(cs);
    const offline = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const result = await respond(req('?filter=active', { mode: 'navigate' }), ORIGIN, cs, offline);
    expect(result.body).toBe('cached index.html');
  });

  it('app files answer from the cache at once and refresh in the background', async () => {
    const cs = fakeCaches();
    const file = req('js/app.js');
    await (await cs.open(CACHE_VERSION)).put(file, response('old app.js'));
    const fetchFn = vi.fn(async () => response('new app.js'));

    expect((await respond(file, ORIGIN, cs, fetchFn)).body).toBe('old app.js');
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await (await cs.open(CACHE_VERSION)).match(file)).body).toBe('new app.js');
  });

  it('an app file not cached yet comes from the network', async () => {
    const cs = fakeCaches();
    const fetchFn = vi.fn(async () => response('from network'));
    expect((await respond(req('icons/new.png'), ORIGIN, cs, fetchFn)).body).toBe('from network');
  });

  it('a failed download (e.g. 404) is not saved over a good copy', async () => {
    const cs = fakeCaches();
    const file = req('css/style.css');
    await (await cs.open(CACHE_VERSION)).put(file, response('good css'));
    await respond(file, ORIGIN, cs, vi.fn(async () => response('not found', false)));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await (await cs.open(CACHE_VERSION)).match(file)).body).toBe('good css');
  });

  it('fonts are kept in their own cache', async () => {
    const cs = fakeCaches();
    const font = req('https://fonts.gstatic.com/s/inter.woff2');
    await respond(font, ORIGIN, cs, vi.fn(async () => response('font')));
    expect((await (await cs.open(FONT_CACHE)).match(font)).body).toBe('font');
  });
});

describe('manifest', () => {
  const manifest = JSON.parse(readFileSync(fromRoot('manifest.webmanifest'), 'utf8'));

  it('has what Android needs to offer installation', () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    const sizes = manifest.icons.map((icon) => icon.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
  });

  it('every icon file exists', () => {
    manifest.icons.forEach((icon) => {
      expect(existsSync(fromRoot(icon.src)), icon.src).toBe(true);
    });
  });
});
