/* ========================================================
   PWA support (issue #27)
   - Registers the service worker (sw.js) so the app works offline.
   - Android / Chrome / Edge: shows an "Install app" button that
     opens the browser's own install prompt.
   - iPhone / iPad (Safari): Apple has no install prompt, so a small
     hint explains "Share, then Add to Home Screen". It can be closed
     and stays closed.
   - Nothing is shown once the app is already installed.
   ======================================================== */

const IOS_HINT_DISMISSED_KEY = 'taskline_ios_hint_dismissed';

/** iPhone, iPod or iPad (newer iPads report themselves as a Mac with touch). */
function isAppleMobile(nav) {
  return /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

/** True when the app was opened from the home screen, not a browser tab. */
function isInstalled(win) {
  const standaloneMedia = typeof win.matchMedia === 'function' &&
    win.matchMedia('(display-mode: standalone)').matches;
  return standaloneMedia || win.navigator.standalone === true;
}

/** Service workers need HTTPS, except on this computer during development. */
function canUseServiceWorker(win) {
  const { protocol, hostname } = win.location;
  const secure = protocol === 'https:' || ['localhost', '127.0.0.1'].includes(hostname);
  return 'serviceWorker' in win.navigator && secure;
}

class PwaSupport {
  /** @param {Window} win */
  constructor(win) {
    this.win = win;
    this.doc = win.document;
    this.installPrompt = null;
    this.installBtn = this.doc.getElementById('installBtn');
    this.iosHint = this.doc.getElementById('iosInstallHint');
  }

  start() {
    this.registerServiceWorker();
    if (isInstalled(this.win)) return;
    this._setUpInstallButton();
    this._setUpIosHint();
  }

  /** @returns {Promise<ServiceWorkerRegistration|null>} */
  registerServiceWorker() {
    if (!canUseServiceWorker(this.win)) return Promise.resolve(null);
    return this.win.navigator.serviceWorker.register('sw.js').catch((error) => {
      console.warn('Taskline: offline support could not start', error);
      return null;
    });
  }

  /** Android/desktop Chrome and Edge fire beforeinstallprompt when the app can be installed. */
  _setUpInstallButton() {
    if (!this.installBtn) return;
    this.win.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault(); // keep it for our own button
      this.installPrompt = event;
      this.installBtn.hidden = false;
    });
    this.installBtn.addEventListener('click', () => this.install());
    this.win.addEventListener('appinstalled', () => {
      this.installPrompt = null;
      this.installBtn.hidden = true;
    });
  }

  /** Opens the browser's install prompt. @returns {Promise<string>} accepted, dismissed or unavailable */
  async install() {
    if (!this.installPrompt) return 'unavailable';
    const prompt = this.installPrompt;
    this.installPrompt = null; // each prompt can only be used once
    this.installBtn.hidden = true;
    prompt.prompt();
    const choice = await prompt.userChoice;
    return choice.outcome;
  }

  _setUpIosHint() {
    if (!this.iosHint || !isAppleMobile(this.win.navigator)) return;
    if (this._readDismissed()) return;
    this.iosHint.hidden = false;
    const close = this.iosHint.querySelector('[data-action="dismiss-ios-hint"]');
    if (close) close.addEventListener('click', () => this.dismissIosHint());
  }

  dismissIosHint() {
    this.iosHint.hidden = true;
    try {
      this.win.localStorage.setItem(IOS_HINT_DISMISSED_KEY, '1');
    } catch (error) {
      // Private mode may block storage; the hint just shows again next time.
    }
  }

  _readDismissed() {
    try {
      return this.win.localStorage.getItem(IOS_HINT_DISMISSED_KEY) === '1';
    } catch (error) {
      return false;
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PwaSupport, isAppleMobile, isInstalled, canUseServiceWorker, IOS_HINT_DISMISSED_KEY };
} else {
  document.addEventListener('DOMContentLoaded', () => {
    window.pwa = new PwaSupport(window);
    window.pwa.start();
  });
}
