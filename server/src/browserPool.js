const puppeteer = require('puppeteer');
const { createLogger } = require('./logger');

const log = createLogger('browserPool');

// Lazily launches and owns a single shared Chromium instance. Everything that
// needs a page depends on this abstraction rather than on Puppeteer's launch
// details, so browser configuration lives in exactly one place.
class BrowserPool {
  constructor({ chromePath } = {}) {
    this.chromePath = chromePath;
    this.browser = null;
    this.launching = null;
    this.launchOptions = {
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-software-rasterizer',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--disable-ipc-flooding-protection',
        '--memory-pressure-off',
        '--js-flags=--max_old_space_size=256',
        // Secure DNS + Encrypted Client Hello: hides the hostname from ISP
        // SNI filters (e.g. cinesrc.st is reset on some Spanish networks).
        '--enable-features=DnsOverHttps,EncryptedClientHello',
        '--dns-over-https-templates=https://cloudflare-dns.com/dns-query',
      ],
    };
    if (chromePath) {
      this.launchOptions.executablePath = chromePath;
    }
  }

  async acquire() {
    if (this.browser && this.browser.connected === false) {
      log.warn('cached browser is disconnected; discarding');
      this.browser = null;
    }
    if (this.browser) {
      log.debug('reusing existing Chromium instance');
      return this.browser;
    }
    // Concurrent callers share the in-flight launch instead of starting their own.
    if (!this.launching) {
      this.launching = this._launch().finally(() => {
        this.launching = null;
      });
    } else {
      log.debug('waiting for in-flight Chromium launch');
    }
    return this.launching;
  }

  async _launch() {
    const startedAt = Date.now();
    log.info('launching Chromium', { executablePath: this.chromePath || 'bundled' });
    const browser = await puppeteer.launch(this.launchOptions);
    log.info('Chromium launched', {
      durationMs: Date.now() - startedAt,
      pid: browser.process() ? browser.process().pid : null,
    });
    browser.on('disconnected', () => {
      log.warn('Chromium disconnected');
      if (this.browser === browser) {
        this.browser = null;
      }
    });
    this.browser = browser;
    return browser;
  }

  async close() {
    // Let a pending launch settle so its browser is not leaked.
    if (this.launching) {
      await this.launching.catch(() => {});
    }
    const browser = this.browser;
    if (browser) {
      log.info('closing Chromium');
      this.browser = null;
      await browser.close().catch((err) => log.warn('error while closing Chromium', { error: err }));
    }
  }
}

module.exports = { BrowserPool };
