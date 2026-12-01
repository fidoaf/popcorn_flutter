const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { renderPlayerPage } = require('../src/player/playerPage');

const controlsShown = (elements) => !elements.get('playback-controls').hidden;

function playerHarness({ timestamps = {}, timestampStatuses = [], query = {}, embedUrl = null, delayed = false, mediaType = 'tv', storage = null, navigator = undefined, showForm = false } = {}) {
  const media = { providerId: 'test', type: mediaType, id: '42', season: '1', episode: '2', lang: 'es', sub: '0' };
  const elements = new Map();
  const messages = [];
  const requests = [];
  const documentListeners = new Map();
  const timers = new Map();
  const createdElements = [];
  let timerId = 0;
  let resolveTimestamps;
  function element() {
    const listeners = new Map();
    return {
      hidden: true, value: '', currentTime: 0, duration: 100, readyState: 4, seeking: false, options: [], dataset: {}, style: {},
      addEventListener(event, callback) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(callback);
      },
      async dispatch(event, payload = {}) { for (const callback of listeners.get(event) || []) await callback({ type: event, ...payload }); },
      replaceChildren(...options) { this.options = options; this.value = options[0]?.value || ''; },
      get selectedOptions() { return this.options.filter((option) => option.value === this.value); },
      add(option) { this.options.push(option); },
      appendChild() {}, pause() {}, removeAttribute() {}, load() {},
      canPlayType() { return true; },
      async play() {},
      async requestFullscreen() {
        document.fullscreenElement = this;
        await document.dispatch('fullscreenchange');
      },
    };
  }
  const document = {
    fullscreenElement: null,
    addEventListener(event, callback) {
      if (!documentListeners.has(event)) documentListeners.set(event, []);
      documentListeners.get(event).push(callback);
    },
    async dispatch(event, payload) { for (const callback of documentListeners.get(event) || []) await callback(payload); },
    async exitFullscreen() {
      this.fullscreenElement = null;
      await this.dispatch('fullscreenchange');
    },
    querySelectorAll() { return []; },
    createElement(tag) {
      const created = element();
      created.tagName = tag.toUpperCase();
      createdElements.push(created);
      return created;
    },
    getElementById(id) {
      if (id === 'media-form') return null;
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
  };
  const window = {
    location: { search: '?' + new URLSearchParams({ parentOrigin: 'https://app.example', nextSeason: '2', nextEpisode: '1', ...query }) },
    parent: { postMessage(message) { if (message.type !== 'popcorn:controls') messages.push(message); } },
    addEventListener() {},
    localStorage: storage,
  };
  const context = vm.createContext({
    document, window, URLSearchParams, Date, navigator,
    setTimeout(callback, delay) {
      const id = ++timerId;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    Option: function Option(label, value) { return { textContent: label, value, dataset: {} }; },
    fetch: async (url) => {
      requests.push(url);
      if (url.startsWith('/introdb')) {
        const status = timestampStatuses.shift();
        if (status) return { ok: false, status, json: async () => ({ error: 'IntroDB request failed' }) };
        const json = delayed ? await new Promise((resolve) => { resolveTimestamps = resolve; }) : timestamps;
        return { ok: true, json: async () => json };
      }
      return { ok: true, json: async () => [] };
    },
  });
  vm.runInContext(renderPlayerPage(media, { showForm, embedUrl }).match(/<script>([\s\S]*?)<\/script>/)[1], context);
  return {
    elements, messages, requests, context, document, timers, createdElements,
    expireTimers() {
      const pending = Array.from(timers.values());
      timers.clear();
      for (const timer of pending) timer.callback();
    },
    resolve(data) { resolveTimestamps(data); },
  };
}

test('loading hides the start button and playback controls until the user starts, then buffering keeps controls usable', async () => {
  const { elements } = playerHarness();
  const video = elements.get('video');
  const start = elements.get('start-playback');
  const loading = elements.get('video-loading');
  assert.equal(loading.hidden, false);
  assert.equal(start.hidden, true);
  assert.equal(controlsShown(elements), false);
  video.readyState = 2;
  await video.dispatch('loadeddata');
  assert.equal(loading.hidden, false);
  assert.equal(start.hidden, true);
  video.readyState = 3;
  await video.dispatch('canplay');
  assert.equal(loading.hidden, true);
  assert.equal(start.hidden, false);
  assert.equal(controlsShown(elements), false);
  await start.dispatch('click');
  assert.equal(start.hidden, true);
  assert.equal(controlsShown(elements), true);
  for (const event of ['waiting', 'loadstart', 'seeking']) {
    await video.dispatch(event);
    assert.equal(loading.hidden, false);
    assert.equal(start.hidden, true);
    assert.equal(controlsShown(elements), true);
    video.seeking = true;
    await video.dispatch('canplay');
    assert.equal(loading.hidden, false);
    video.seeking = false;
    await video.dispatch('playing');
    assert.equal(loading.hidden, true);
    assert.equal(start.hidden, true);
    assert.equal(controlsShown(elements), true);
  }
});

test('ready and connecting messages clear once the user has started playback', async () => {
  const { elements } = playerHarness();
  const video = elements.get('video');
  const status = elements.get('status');
  assert.equal(status.textContent, 'Connecting to stream...');
  await video.dispatch('loadeddata');
  assert.equal(status.textContent, 'Ready to play');
  await elements.get('start-playback').dispatch('click');
  assert.equal(status.textContent, '');
  await elements.get('source').dispatch('change');
  assert.equal(status.textContent, 'Connecting to stream...');
  await video.dispatch('loadeddata');
  assert.equal(status.textContent, '');
  status.textContent = 'Connecting to stream...';
  await video.dispatch('playing');
  assert.equal(status.textContent, '');
  status.textContent = 'Playback error: fragLoadError';
  await video.dispatch('playing');
  assert.equal(status.textContent, 'Playback error: fragLoadError');
});

test('pending playback shows only loading and a rejected start restores the play action', async () => {
  const { elements } = playerHarness();
  const video = elements.get('video');
  const start = elements.get('start-playback');
  await video.dispatch('canplay');
  let rejectPlay;
  video.play = () => new Promise((_, reject) => { rejectPlay = reject; });
  const pending = start.dispatch('click');
  assert.equal(start.hidden, true);
  assert.equal(controlsShown(elements), false);
  assert.equal(elements.get('video-loading').hidden, false);
  await video.dispatch('canplay');
  assert.equal(start.hidden, true, 'Readiness cannot restore Play during a pending start');
  rejectPlay(new Error('Autoplay blocked'));
  await pending;
  assert.equal(start.hidden, false);
  assert.equal(start.disabled, false);
  assert.equal(elements.get('video-loading').hidden, true);
  assert.match(elements.get('status').textContent, /Autoplay blocked/);
});

test('fatal loading errors clear the spinner without exposing playback controls', async () => {
  const { elements } = playerHarness();
  const video = elements.get('video');
  await video.dispatch('error');
  assert.equal(elements.get('video-loading').hidden, true);
  assert.equal(elements.get('start-playback').hidden, true);
  assert.equal(controlsShown(elements), false);
  assert.equal(elements.get('retry').hidden, false);
  await video.dispatch('canplay');
  assert.equal(elements.get('start-playback').hidden, true);
});

test('source switches keep playback controls while failures hide them until retry', async () => {
  const { elements } = playerHarness();
  const video = elements.get('video');
  const start = elements.get('start-playback');
  await video.dispatch('canplay');
  await start.dispatch('click');
  await elements.get('source').dispatch('change');
  assert.equal(controlsShown(elements), true);
  assert.equal(start.hidden, true);
  assert.equal(elements.get('video-loading').hidden, false);
  await video.dispatch('canplay');
  assert.equal(controlsShown(elements), true);
  assert.equal(start.hidden, true);
  await video.dispatch('error');
  assert.equal(controlsShown(elements), false);
  await elements.get('retry').dispatch('click');
  assert.equal(controlsShown(elements), true);
  assert.equal(start.hidden, true);
  assert.equal(elements.get('video-loading').hidden, false);
  await video.dispatch('canplay');
  assert.equal(controlsShown(elements), true);
  assert.equal(elements.get('video-loading').hidden, true);
});

test('missing credits show next episode in the last 20 seconds and seeking back hides it', async () => {
  const { elements, messages } = playerHarness();
  const video = elements.get('video');
  const next = elements.get('next-episode');
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  for (const [position, visible] of [[79.999, false], [80, true], [100, true], [100.001, false], [50, false]]) {
    video.currentTime = position;
    await video.dispatch('seeked');
    assert.equal(!next.hidden, visible);
  }
  video.currentTime = 80;
  await video.dispatch('timeupdate');
  await next.dispatch('click');
  assert.equal(messages.at(-1).type, 'popcorn:next');
});

test('next action label distinguishes season rollover from the next episode', async () => {
  for (const [nextSeason, nextEpisode, label] of [['1', '3', 'Next episode'], ['2', '1', 'Next season'], ['3', '1', 'Next season']]) {
    const { elements, messages } = playerHarness({ query: { nextSeason, nextEpisode } });
    const video = elements.get('video');
    await video.dispatch('loadedmetadata');
    await elements.get('start-playback').dispatch('click');
    video.currentTime = 80;
    await video.dispatch('timeupdate');
    const button = elements.get('next-episode');
    assert.equal(button.hidden, false);
    assert.equal(button.textContent, label);
    await button.dispatch('click');
    assert.equal(messages.at(-1).type, 'popcorn:next');
  }
});

test('standalone next episode replaces browser history instead of adding an entry', async () => {
  const { elements, context } = playerHarness({ query: { parentOrigin: '' } });
  let destination;
  context.window.location.replace = (url) => { destination = new URL(url, 'https://player.example'); };
  context.window.location.assign = () => assert.fail('Episode advancement must replace the history entry');
  const video = elements.get('video');
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  video.currentTime = 80;
  await video.dispatch('timeupdate');
  await elements.get('next-episode').dispatch('click');
  assert.equal(destination.pathname, '/player');
  assert.equal(destination.searchParams.get('season'), '2');
  assert.equal(destination.searchParams.get('episode'), '1');
  assert.equal(destination.searchParams.get('lang'), 'es');
  assert.equal(destination.searchParams.has('resume'), false);
});

test('last-20-second fallback requires a TV next episode and a finite positive duration', async () => {
  for (const options of [{ mediaType: 'movie' }, { query: { nextSeason: '', nextEpisode: '' } }, { embedUrl: 'https://example.com/embed' }]) {
    const { elements } = playerHarness(options);
    const video = elements.get('video');
    await video.dispatch('loadedmetadata');
    await elements.get('start-playback').dispatch('click');
    video.currentTime = 90;
    await video.dispatch('timeupdate');
    assert.equal(elements.get('next-episode').hidden, true);
  }
  const { elements } = playerHarness();
  await elements.get('start-playback').dispatch('click');
  const video = elements.get('video');
  for (const duration of [0, NaN, Infinity]) {
    video.duration = duration;
    video.currentTime = 0;
    await video.dispatch('timeupdate');
    assert.equal(elements.get('next-episode').hidden, true);
  }
});

test('known credits keep their timing rather than using the last-20-second fallback', async () => {
  const { elements } = playerHarness({ timestamps: { credits: [{ start_ms: 50000, end_ms: 60000 }] } });
  const video = elements.get('video');
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  for (const [position, visible] of [[50, true], [60, false], [80, false]]) {
    video.currentTime = position;
    await video.dispatch('timeupdate');
    assert.equal(!elements.get('next-episode').hidden, visible);
  }
});

test('exit fullscreen fades after three seconds and activity restores it without hiding skip actions', async () => {
  const harness = playerHarness({ timestamps: { intro: [{ start_ms: 0, end_ms: 23000 }] } });
  const { elements, timers } = harness;
  const video = elements.get('video');
  const container = elements.get('video-container');
  const toggle = elements.get('fullscreen-toggle');
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  assert.equal(toggle.dataset.inactive, 'false');
  assert.equal(timers.size, 1);
  assert.equal(Array.from(timers.values())[0].delay, 3000);
  harness.expireTimers();
  assert.equal(toggle.dataset.inactive, 'true');
  assert.equal(elements.get('skip-intro').hidden, false);
  for (const event of ['pointermove', 'pointerdown', 'keydown']) {
    await container.dispatch(event);
    assert.equal(toggle.dataset.inactive, 'false');
    assert.equal(timers.size, 1);
    harness.expireTimers();
    assert.equal(toggle.dataset.inactive, 'true');
  }
});

test('fullscreen control stays hidden when fading causes the focused button to lose focus', async () => {
  const harness = playerHarness();
  const { elements, document } = harness;
  const container = elements.get('video-container');
  const toggle = elements.get('fullscreen-toggle');
  await container.dispatch('pointerdown');
  await elements.get('start-playback').dispatch('click');
  document.activeElement = toggle;
  await container.dispatch('focusin');
  harness.expireTimers();
  assert.equal(toggle.dataset.inactive, 'true');
  document.activeElement = null;
  await container.dispatch('focusout');
  assert.equal(toggle.dataset.inactive, 'true');
  assert.equal(harness.timers.size, 0);
  await container.dispatch('pointermove');
  assert.equal(toggle.dataset.inactive, 'false');
  harness.expireTimers();
  assert.equal(toggle.dataset.inactive, 'true');
});

test('fullscreen control fades after pointer exit and re-entry even when the button retains focus', async () => {
  const harness = playerHarness();
  const { elements, document } = harness;
  const container = elements.get('video-container');
  const toggle = elements.get('fullscreen-toggle');
  await elements.get('start-playback').dispatch('click');
  harness.expireTimers();
  for (let cycle = 0; cycle < 2; cycle++) {
    document.activeElement = toggle;
    await container.dispatch('pointerdown');
    await container.dispatch('focusin');
    await toggle.dispatch('click');
    assert.equal(document.fullscreenElement, null);
    await container.dispatch('pointerdown');
    await toggle.dispatch('click');
    assert.equal(document.fullscreenElement, container);
    assert.equal(toggle.dataset.inactive, 'false');
    harness.expireTimers();
    assert.equal(toggle.dataset.inactive, 'true');
    await container.dispatch('pointermove');
    assert.equal(toggle.dataset.inactive, 'false');
    harness.expireTimers();
    assert.equal(toggle.dataset.inactive, 'true');
  }
  await container.dispatch('keydown');
  harness.expireTimers();
  assert.equal(toggle.dataset.inactive, 'false');
});

test('control bar stays visible on pause and keyboard focus and also auto-hides outside fullscreen', async () => {
  const harness = playerHarness();
  const { elements, document, timers } = harness;
  const video = elements.get('video');
  const container = elements.get('video-container');
  const toggle = elements.get('fullscreen-toggle');
  await elements.get('start-playback').dispatch('click');
  document.activeElement = toggle;
  await container.dispatch('focusin');
  harness.expireTimers();
  assert.equal(toggle.dataset.inactive, 'false');
  document.activeElement = video;
  await container.dispatch('focusout');
  harness.expireTimers();
  assert.equal(toggle.dataset.inactive, 'true');
  assert.equal(container.dataset.idle, 'true');
  video.paused = true;
  await video.dispatch('pause');
  assert.equal(toggle.dataset.inactive, 'false');
  assert.equal(container.dataset.idle, 'false');
  assert.equal(timers.size, 0);
  video.paused = false;
  await video.dispatch('playing');
  assert.equal(timers.size, 1);
  await document.exitFullscreen();
  assert.equal(toggle.dataset.inactive, 'false');
  assert.equal(timers.size, 1);
  harness.expireTimers();
  assert.equal(elements.get('control-bar').dataset.inactive, 'true');
  await container.dispatch('pointermove');
  assert.equal(elements.get('control-bar').dataset.inactive, 'false');
  assert.equal(timers.size, 1);
  harness.expireTimers();
  assert.equal(elements.get('control-bar').dataset.inactive, 'true');
  await document.dispatch('mousemove', { target: {} });
  assert.equal(elements.get('control-bar').dataset.inactive, 'false', 'Movement anywhere in the frame wakes the controls');
  assert.equal(container.dataset.idle, 'false');
});

test('fullscreen targets the container and keeps intro and next actions working through exit and re-entry', async () => {
  const { elements, document, messages } = playerHarness({ timestamps: {
    intro: [{ start_ms: 10000, end_ms: 23000 }],
    credits: [{ start_ms: 80000, end_ms: null }],
  } });
  const video = elements.get('video');
  const container = elements.get('video-container');
  const toggle = elements.get('fullscreen-toggle');
  assert.equal(toggle.hidden, true);
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  assert.equal(document.fullscreenElement, container);
  assert.notEqual(document.fullscreenElement, video);
  assert.equal(toggle.hidden, false);
  assert.equal(toggle.ariaPressed, 'true');
  assert.equal(toggle.ariaLabel, 'Exit fullscreen');
  assert.equal(elements.get('fullscreen-exit-icon').hidden, false);
  assert.equal(elements.get('fullscreen-enter-icon').hidden, true);
  video.currentTime = 10;
  await video.dispatch('timeupdate');
  assert.equal(elements.get('skip-intro').hidden, false);
  await elements.get('skip-intro').dispatch('click');
  assert.equal(video.currentTime, 23);
  await document.exitFullscreen();
  assert.equal(toggle.ariaLabel, 'Enter fullscreen');
  assert.equal(toggle.ariaPressed, 'false');
  await toggle.dispatch('click');
  assert.equal(document.fullscreenElement, container);
  video.currentTime = 80;
  await video.dispatch('timeupdate');
  assert.equal(elements.get('next-episode').hidden, false);
  await elements.get('next-episode').dispatch('click');
  assert.equal(messages.at(-1).type, 'popcorn:next');
  await toggle.dispatch('click');
  assert.equal(document.fullscreenElement, null);
  assert.equal(elements.get('fullscreen-enter-icon').hidden, false);
  assert.equal(elements.get('fullscreen-exit-icon').hidden, true);
  assert.equal(toggle.title, 'Fullscreen (F)');
});

test('fullscreen rejection leaves playback and skip actions usable and reports the error', async () => {
  const { elements, document } = playerHarness({ timestamps: { intro: [{ start_ms: 0, end_ms: 23000 }] } });
  elements.get('video-container').requestFullscreen = async () => { throw new Error('Permission denied'); };
  await elements.get('video').dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  assert.equal(elements.get('start-playback').hidden, true);
  assert.equal(elements.get('skip-intro').hidden, false);
  await elements.get('fullscreen-toggle').dispatch('click');
  assert.match(elements.get('status').textContent, /Could not change fullscreen: Permission denied/);
  assert.equal(document.fullscreenElement, null);
  assert.equal(elements.get('skip-intro').hidden, false);
});

test('fullscreen control stays hidden when container fullscreen is unsupported or playback is embedded', async () => {
  const { elements } = playerHarness();
  elements.get('video-container').requestFullscreen = undefined;
  await elements.get('start-playback').dispatch('click');
  assert.equal(elements.get('fullscreen-toggle').hidden, true);
  const embedded = playerHarness({ embedUrl: 'https://example.com/embed' });
  await embedded.document.dispatch('fullscreenchange');
  assert.equal(embedded.elements.get('fullscreen-toggle').hidden, true);
});

test('fullscreen control falls back to native video fullscreen when container fullscreen is unsupported (iPhone)', async () => {
  const { elements } = playerHarness();
  const video = elements.get('video');
  const toggle = elements.get('fullscreen-toggle');
  elements.get('video-container').requestFullscreen = undefined;
  video.webkitEnterFullscreen = () => { video.webkitDisplayingFullscreen = true; video.dispatch('webkitbeginfullscreen'); };
  await elements.get('start-playback').dispatch('click');
  assert.equal(toggle.hidden, false);
  assert.equal(toggle.ariaPressed, 'false');
  await toggle.dispatch('click');
  assert.equal(video.webkitDisplayingFullscreen, true);
  assert.equal(toggle.ariaPressed, 'true');
  video.webkitDisplayingFullscreen = false;
  await video.dispatch('webkitendfullscreen');
  assert.equal(toggle.ariaPressed, 'false');
});

test('floating controls honor exact ranges, seek intro end and request next episode with settings', async () => {
  const harness = playerHarness({ timestamps: {
    intro: [{ start_ms: 10000, end_ms: 23000 }, { start_ms: 30000, end_ms: 40000 }],
    credits: [{ start_ms: 80000, end_ms: 90000 }, { start_ms: 95000, end_ms: null }],
  } });
  const { elements, messages, requests } = harness;
  const video = elements.get('video');
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  assert.match(requests.find((url) => url.startsWith('/introdb')), /duration_ms=100000/);
  const intro = elements.get('skip-intro');
  const next = elements.get('next-episode');
  for (const [position, visible] of [[9.999, false], [10, true], [23, false], [30, true], [40, false]]) {
    video.currentTime = position;
    await video.dispatch('timeupdate');
    assert.equal(!intro.hidden, visible);
  }
  video.currentTime = 10;
  await video.dispatch('timeupdate');
  await intro.dispatch('click');
  assert.equal(video.currentTime, 23);
  assert.equal(intro.hidden, true);
  await video.dispatch('seeked');
  assert.equal(messages.at(-1).session.positionSeconds, 23);
  for (const [position, visible] of [[79.999, false], [80, true], [90, false], [95, true]]) {
    video.currentTime = position;
    await video.dispatch('timeupdate');
    assert.equal(!next.hidden, visible);
  }
  await next.dispatch('click');
  assert.equal(messages.at(-1).type, 'popcorn:next');
  assert.equal(messages.at(-1).media.episode, '2');
  assert.equal(messages.at(-1).session.language, 'es');
  assert.equal(messages.at(-1).session.positionSeconds, 95);
});

test('control bar seek buttons and keyboard shortcuts seek ten seconds and toggle playback', async () => {
  const harness = playerHarness();
  const { elements, document } = harness;
  const video = elements.get('video');
  const back = elements.get('seek-back');
  const forward = elements.get('seek-forward');
  assert.equal(controlsShown(elements), false);
  await elements.get('start-playback').dispatch('click');
  assert.equal(controlsShown(elements), true);
  video.currentTime = 50;
  await forward.dispatch('click');
  assert.equal(video.currentTime, 60);
  await back.dispatch('click');
  await back.dispatch('click');
  assert.equal(video.currentTime, 40);
  video.currentTime = 4;
  await back.dispatch('click');
  assert.equal(video.currentTime, 0);
  video.currentTime = 95;
  await forward.dispatch('click');
  assert.equal(video.currentTime, 100);
  video.currentTime = 50;
  await document.dispatch('keydown', { key: 'ArrowLeft', target: {} });
  assert.equal(video.currentTime, 40);
  await document.dispatch('keydown', { key: 'ArrowRight', target: {} });
  assert.equal(video.currentTime, 50);
  await document.dispatch('keydown', { key: 'ArrowRight', target: { tagName: 'SELECT' } });
  await document.dispatch('keydown', { key: 'ArrowRight', target: { tagName: 'INPUT' } });
  assert.equal(video.currentTime, 50);
  let plays = 0;
  let pauses = 0;
  video.play = async () => { plays++; };
  video.pause = () => { pauses++; };
  video.paused = true;
  await document.dispatch('keydown', { key: ' ', target: {} });
  video.paused = false;
  await document.dispatch('keydown', { key: 'k', target: {} });
  await document.dispatch('keydown', { key: ' ', target: { tagName: 'BUTTON' } });
  assert.deepEqual([plays, pauses], [1, 1]);
  const embedded = playerHarness({ embedUrl: 'https://example.com/embed' });
  assert.equal(controlsShown(embedded.elements), false);
});

test('control bar shows elapsed and total time and seeks when the slider is released', async () => {
  const { elements } = playerHarness();
  const video = elements.get('video');
  const seekBar = elements.get('seek-bar');
  await elements.get('start-playback').dispatch('click');
  video.duration = 6520;
  video.currentTime = 11;
  await video.dispatch('timeupdate');
  assert.equal(elements.get('time-display').textContent, '0:11 / 1:48:40');
  assert.equal(seekBar.max, '6520');
  seekBar.value = '600';
  await seekBar.dispatch('input');
  assert.equal(elements.get('time-display').textContent, '10:00 / 1:48:40');
  video.currentTime = 12;
  await video.dispatch('timeupdate');
  assert.equal(seekBar.value, '600', 'Playback progress must not move the slider while scrubbing');
  await seekBar.dispatch('change');
  assert.equal(video.currentTime, 600);
});

test('toolbar next episode is available throughout playback and only for a verified next episode', async () => {
  const { elements, messages } = playerHarness({ query: { nextSeason: '2', nextEpisode: '1' } });
  const next = elements.get('toolbar-next');
  assert.equal(next.hidden, false);
  assert.equal(elements.get('toolbar-next-label').textContent, 'Next season');
  assert.equal(elements.get('next-episode').hidden, true);
  await next.dispatch('click');
  assert.equal(messages.at(-1).type, 'popcorn:next');
  assert.equal(messages.at(-1).media.episode, '2');
  const unavailable = playerHarness({ query: { nextSeason: '', nextEpisode: '' } });
  assert.equal(unavailable.elements.get('toolbar-next').hidden, true);
  await unavailable.elements.get('toolbar-next').dispatch('click');
  assert.equal(unavailable.messages.some((message) => message.type === 'popcorn:next'), false);
  const movie = playerHarness({ mediaType: 'movie' });
  assert.equal(movie.elements.get('toolbar-next').hidden, true);
});

test('keyboard shortcuts cover fullscreen, mute, volume, J/L seeking, number jumps and speed', async () => {
  const { elements, document } = playerHarness();
  const video = elements.get('video');
  const container = elements.get('video-container');
  const press = (key, target = {}) => document.dispatch('keydown', { key, target });
  elements.get('playback-speed').options = ['0.5', '0.75', '1', '1.25', '1.5', '1.75', '2'].map((value) => ({ value }));
  await press('f');
  assert.equal(document.fullscreenElement, null, 'Shortcuts are inactive before playback starts');
  await elements.get('start-playback').dispatch('click');
  assert.equal(document.fullscreenElement, container);
  await press('f');
  assert.equal(document.fullscreenElement, null);
  await press('F');
  assert.equal(document.fullscreenElement, container);
  video.volume = 1;
  await press('m');
  assert.equal(video.muted, true);
  await press('m');
  assert.equal(video.muted, false);
  await press('ArrowDown');
  await press('ArrowDown');
  assert.equal(video.volume, 0.9);
  await press('ArrowUp');
  assert.equal(video.volume, 0.95);
  video.currentTime = 50;
  await press('j');
  assert.equal(video.currentTime, 40);
  await press('l');
  assert.equal(video.currentTime, 50);
  await press('7');
  assert.equal(video.currentTime, 70);
  await press('0');
  assert.equal(video.currentTime, 0);
  video.playbackRate = 1;
  await press('>');
  assert.equal(video.playbackRate, 1.25);
  assert.equal(video.defaultPlaybackRate, 1.25);
  await press('<');
  await press('<');
  assert.equal(video.playbackRate, 0.75);
  await press('m', { tagName: 'INPUT' });
  assert.equal(video.muted, false);
});

test('clicking the video toggles playback, double clicking toggles fullscreen, and speed applies from its panel', async () => {
  const { elements, document } = playerHarness();
  const video = elements.get('video');
  let plays = 0;
  let pauses = 0;
  video.play = async () => { plays++; };
  video.pause = () => { pauses++; };
  video.paused = true;
  await video.dispatch('click');
  assert.deepEqual([plays, pauses], [0, 0], 'The video is inert until the user starts playback');
  await elements.get('start-playback').dispatch('click');
  plays = 0;
  video.paused = false;
  await video.dispatch('click');
  video.paused = true;
  await video.dispatch('click');
  assert.deepEqual([plays, pauses], [1, 1]);
  assert.equal(document.fullscreenElement, elements.get('video-container'));
  await video.dispatch('dblclick');
  assert.equal(document.fullscreenElement, null);
  await elements.get('speed-settings-toggle').dispatch('click');
  assert.equal(elements.get('speed-settings').hidden, false);
  await video.dispatch('click');
  assert.equal(elements.get('speed-settings').hidden, true, 'Clicking the picture closes an open panel instead of toggling playback');
  assert.deepEqual([plays, pauses], [1, 1]);
  const speed = elements.get('playback-speed');
  speed.value = '1.5';
  await speed.dispatch('change');
  assert.equal(video.playbackRate, 1.5);
  assert.equal(elements.get('speed-label').textContent, '1.5×');
});

test('picture-in-picture appears only when supported and toggles the video', async () => {
  const harness = playerHarness();
  const { elements, document } = harness;
  const video = elements.get('video');
  const pip = elements.get('pip-toggle');
  await elements.get('start-playback').dispatch('click');
  assert.equal(pip.hidden, true);
  document.pictureInPictureEnabled = true;
  document.exitPictureInPicture = async () => { document.pictureInPictureElement = null; };
  video.requestPictureInPicture = async () => { document.pictureInPictureElement = video; };
  await video.dispatch('playing');
  await video.dispatch('canplay');
  assert.equal(pip.hidden, false);
  await pip.dispatch('click');
  assert.equal(document.pictureInPictureElement, video);
  assert.equal(pip.ariaPressed, 'true');
  await pip.dispatch('click');
  assert.equal(document.pictureInPictureElement, null);
  assert.equal(pip.ariaPressed, 'false');
  video.webkitSupportsPresentationMode = (mode) => mode !== 'picture-in-picture';
  await video.dispatch('leavepictureinpicture');
  assert.equal(pip.hidden, true);
});

function memoryStorage() {
  const values = new Map();
  return { values, getItem: (key) => (values.has(key) ? values.get(key) : null), setItem: (key, value) => values.set(key, String(value)) };
}

test('skip recap jumps past recaps and the seek bar shows segments, buffered range and remaining time', async () => {
  const { elements } = playerHarness({ timestamps: {
    recap: [{ start_ms: 0, end_ms: 15000 }],
    intro: [{ start_ms: 20000, end_ms: 30000 }],
    credits: [{ start_ms: 90000, end_ms: null }],
  } });
  const video = elements.get('video');
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  video.currentTime = 5;
  await video.dispatch('timeupdate');
  assert.equal(elements.get('skip-recap').hidden, false);
  await elements.get('skip-recap').dispatch('click');
  assert.equal(video.currentTime, 15);
  assert.equal(elements.get('skip-recap').hidden, true);
  assert.match(elements.get('seek-markers').style.background, /^linear-gradient\(to right, .*0%.*15%.*20%.*30%.*90%.*100%/);
  video.buffered = { length: 1, start: () => 0, end: () => 40 };
  await video.dispatch('timeupdate');
  assert.equal(elements.get('seek-buffered').style.width, '40%');
  assert.equal(elements.get('seek-played').style.width, '15%');
  const time = elements.get('time-display');
  assert.equal(time.textContent, '0:15 / 1:40');
  await time.dispatch('click');
  assert.equal(time.textContent, '-1:25 / 1:40');
  assert.equal(time.title, 'Show elapsed time');
});

test('next episode autoplays after a ten second countdown that pauses with playback and can be cancelled', async () => {
  const harness = playerHarness({ timestamps: { credits: [{ start_ms: 80000, end_ms: null }] } });
  const { elements, messages, timers } = harness;
  const video = elements.get('video');
  const tick = () => {
    const [id, timer] = Array.from(timers).find(([, entry]) => entry.delay === 1000) || [];
    assert.ok(timer, 'Expected a pending countdown tick');
    timers.delete(id);
    timer.callback();
  };
  const hasCountdownTick = () => Array.from(timers.values()).some((entry) => entry.delay === 1000);
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  const status = elements.get('autoplay-status');
  assert.equal(status.hidden, true);
  video.currentTime = 80;
  await video.dispatch('timeupdate');
  assert.equal(status.hidden, false);
  assert.equal(elements.get('autoplay-cancel').hidden, false);
  assert.equal(status.textContent, 'Next season in 10 s');
  for (let index = 0; index < 3; index++) tick();
  assert.equal(status.textContent, 'Next season in 7 s');
  video.paused = true;
  await video.dispatch('pause');
  assert.equal(hasCountdownTick(), false);
  video.paused = false;
  await video.dispatch('playing');
  for (let index = 0; index < 6; index++) tick();
  assert.equal(status.textContent, 'Next season in 1 s');
  assert.equal(messages.some((message) => message.type === 'popcorn:next'), false);
  tick();
  assert.equal(messages.at(-1).type, 'popcorn:next');
  assert.equal(status.hidden, true);

  const cancelled = playerHarness({ timestamps: { credits: [{ start_ms: 80000, end_ms: null }] } });
  const cancelledVideo = cancelled.elements.get('video');
  await cancelledVideo.dispatch('loadedmetadata');
  await cancelled.elements.get('start-playback').dispatch('click');
  cancelledVideo.currentTime = 80;
  await cancelledVideo.dispatch('timeupdate');
  await cancelled.elements.get('autoplay-cancel').dispatch('click');
  assert.equal(cancelled.elements.get('autoplay-status').hidden, true);
  assert.equal(Array.from(cancelled.timers.values()).some((entry) => entry.delay === 1000), false);
  cancelledVideo.ended = true;
  await cancelledVideo.dispatch('ended');
  assert.equal(cancelled.messages.some((message) => message.type === 'popcorn:next'), false);
});

test('reaching the end advances immediately when a next episode exists', async () => {
  const { elements, messages } = playerHarness();
  const video = elements.get('video');
  await video.dispatch('ended');
  assert.equal(messages.some((message) => message.type === 'popcorn:next'), false, 'Nothing advances before the user starts playback');
  await elements.get('start-playback').dispatch('click');
  video.currentTime = 100;
  video.ended = true;
  await video.dispatch('ended');
  assert.equal(messages.filter((message) => message.type === 'popcorn:next').length, 1);
  assert.equal(messages.at(-1).session.positionSeconds, 0);
  const movie = playerHarness({ mediaType: 'movie' });
  await movie.elements.get('start-playback').dispatch('click');
  movie.elements.get('video').ended = true;
  await movie.elements.get('video').dispatch('ended');
  assert.equal(movie.messages.some((message) => message.type === 'popcorn:next'), false);
});

test('volume and subtitle appearance persist between sessions while mute does not', async () => {
  const storage = memoryStorage();
  const first = playerHarness({ storage });
  const firstVideo = first.elements.get('video');
  firstVideo.volume = 0.4;
  await firstVideo.dispatch('volumechange');
  firstVideo.muted = true;
  await firstVideo.dispatch('volumechange');
  firstVideo.volume = 0;
  await firstVideo.dispatch('volumechange');
  const overlay = first.elements.get('subtitle-overlay');
  first.elements.get('video-stage').getBoundingClientRect = () => ({ height: 600 });
  const size = first.elements.get('subtitle-size');
  size.value = '150';
  await size.dispatch('change');
  assert.equal(overlay.style.fontSize, '41px', '4.5% of the 600px stage, scaled to 150%');
  first.elements.get('video-stage').getBoundingClientRect = () => ({ width: 400, height: 700 });
  firstVideo.videoWidth = 1920;
  firstVideo.videoHeight = 1080;
  await firstVideo.dispatch('loadedmetadata');
  assert.equal(overlay.style.fontSize, '21px', 'portrait sizes from the 225px letterboxed picture, floored at 14px, scaled to 150%');
  assert.match(first.elements.get('cue-style').textContent, /\.subtitle-line\{background-color:rgba\(0,0,0,0\.8\);\}/);
  const background = first.elements.get('subtitle-background');
  background.value = '0';
  await background.dispatch('change');
  assert.match(first.elements.get('cue-style').textContent, /rgba\(0,0,0,0\);text-shadow:/);
  const position = first.elements.get('subtitle-position');
  position.value = 'raised';
  await position.dispatch('change');
  assert.equal(first.elements.get('subtitle-bottom').style.bottom, '18%');
  assert.deepEqual(Object.fromEntries(storage.values), {
    'popcorn.player.volume': '0.4',
    'popcorn.player.subtitleSize': '150', 'popcorn.player.subtitleBackground': '0', 'popcorn.player.subtitlePosition': 'raised',
  }, 'Muting or dragging the volume to zero keeps the last audible level');

  const second = playerHarness({ storage });
  const secondVideo = second.elements.get('video');
  assert.equal(secondVideo.volume, 0.4);
  assert.equal(second.elements.get('subtitle-size').value, '150');
  assert.match(second.elements.get('cue-style').textContent, /background-color:rgba\(0,0,0,0\);text-shadow/);
  assert.equal(second.elements.get('subtitle-bottom').style.bottom, '18%');
  await second.elements.get('start-playback').dispatch('click');
  assert.equal(secondVideo.muted, false, 'Every session starts unmuted at the remembered volume');
});

test('audio track selector lists stream audio tracks and switches the active one', () => {
  const harness = playerHarness();
  const field = harness.elements.get('audio-track-field');
  const select = harness.elements.get('audio-track');
  vm.runInContext("hls = { audioTracks: [{ name: 'English', lang: 'en' }], audioTrack: 0 }; updateAudioTracks();", harness.context);
  assert.equal(field.hidden, true, 'A single audio track needs no selector');
  vm.runInContext("hls.audioTracks.push({ name: 'Español', lang: 'es' }); updateAudioTracks();", harness.context);
  assert.equal(field.hidden, false);
  assert.deepEqual(select.options.map((option) => option.textContent), ['English (en)', 'Español (es)']);
  select.value = '1';
  select.dispatch('change');
  assert.equal(vm.runInContext('hls.audioTrack', harness.context), 1);
});

test('media session exposes playback, seeking and next-episode actions', async () => {
  const handlers = {};
  const mediaSession = { setActionHandler(action, handler) { handlers[action] = handler; }, setPositionState(state) { this.state = state; } };
  const { elements, messages } = playerHarness({ navigator: { mediaSession } });
  const video = elements.get('video');
  assert.equal(typeof handlers.nexttrack, 'function');
  await elements.get('start-playback').dispatch('click');
  video.currentTime = 50;
  handlers.seekforward({});
  assert.equal(video.currentTime, 60);
  handlers.seekbackward({ seekOffset: 5 });
  assert.equal(video.currentTime, 55);
  handlers.seekto({ seekTime: 20 });
  assert.equal(video.currentTime, 20);
  video.paused = false;
  await video.dispatch('playing');
  assert.equal(mediaSession.playbackState, 'playing');
  assert.deepEqual(JSON.parse(JSON.stringify(mediaSession.state)), { duration: 100, playbackRate: 1, position: 20 });
  handlers.nexttrack();
  assert.equal(messages.at(-1).type, 'popcorn:next');
  const movieHandlers = {};
  playerHarness({ mediaType: 'movie', navigator: { mediaSession: { setActionHandler(action, handler) { movieHandlers[action] = handler; } } } });
  assert.equal(movieHandlers.nexttrack, null);
});

test('seek thumbnails come from a hidden preview video drawn into the hover preview', async () => {
  const harness = playerHarness();
  const { elements, createdElements } = harness;
  const video = elements.get('video');
  const seekWrap = elements.get('seek-wrap');
  const draws = [];
  elements.get('seek-thumbnail').getContext = () => ({ drawImage: (...args) => draws.push(args) });
  seekWrap.getBoundingClientRect = () => ({ left: 0, width: 214 });
  video.currentSrc = 'https://cdn.example/movie.mp4';
  await elements.get('start-playback').dispatch('click');
  await seekWrap.dispatch('pointermove', { clientX: 107 });
  assert.equal(elements.get('seek-preview').hidden, false);
  assert.equal(elements.get('seek-preview-time').textContent, '0:50');
  const preview = createdElements.find((element) => element.tagName === 'VIDEO');
  assert.equal(preview.src, 'https://cdn.example/movie.mp4');
  assert.equal(preview.muted, true);
  assert.equal(preview.currentTime, 50);
  await preview.dispatch('seeked');
  assert.equal(draws.length, 1);
  assert.equal(draws[0][0], preview);
  assert.equal(elements.get('seek-thumbnail').hidden, false);
  await seekWrap.dispatch('pointermove', { clientX: 200 });
  assert.equal(createdElements.filter((element) => element.tagName === 'VIDEO').length, 1, 'The preview video is reused while the source is unchanged');
  await seekWrap.dispatch('pointerleave');
  assert.equal(elements.get('seek-preview').hidden, true);
});

test('touch double taps seek on the sides and toggle fullscreen in the centre while single taps toggle the controls', async () => {
  const { elements, document } = playerHarness();
  const video = elements.get('video');
  const container = elements.get('video-container');
  video.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 200 });
  const tap = async (x) => {
    await video.dispatch('pointerdown', { pointerType: 'touch', clientX: x, clientY: 100 });
    await video.dispatch('pointerup', { pointerType: 'touch', clientX: x, clientY: 100 });
    await video.dispatch('click');
  };
  let plays = 0;
  video.play = async () => { plays++; };
  await elements.get('start-playback').dispatch('click');
  plays = 0;
  video.currentTime = 50;
  await tap(250);
  assert.equal(video.currentTime, 50, 'A single tap does not seek');
  assert.equal(elements.get('control-bar').dataset.inactive, 'true', 'A single tap hides visible controls during playback');
  await tap(250);
  assert.equal(video.currentTime, 60);
  assert.equal(elements.get('gesture-indicator').textContent, '+10 s');
  assert.equal(elements.get('gesture-indicator').dataset.side, 'forward');
  await tap(250);
  assert.equal(video.currentTime, 70, 'Further taps keep seeking');
  await tap(20);
  await tap(20);
  assert.equal(video.currentTime, 60);
  assert.equal(document.fullscreenElement, container);
  await tap(150);
  await tap(150);
  assert.equal(document.fullscreenElement, null);
  await video.dispatch('dblclick');
  assert.equal(document.fullscreenElement, null, 'Touch double taps are not treated as mouse double clicks');
  assert.equal(plays, 0, 'Touch taps never toggle playback');
});

test('touch swipes adjust volume on the right, brightness on the left and seek horizontally', async () => {
  const { elements } = playerHarness();
  const video = elements.get('video');
  video.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 200 });
  const swipe = async (from, to) => {
    await video.dispatch('pointerdown', { pointerType: 'touch', clientX: from[0], clientY: from[1] });
    await video.dispatch('pointermove', { pointerType: 'touch', clientX: to[0], clientY: to[1] });
    await video.dispatch('pointerup', { pointerType: 'touch', clientX: to[0], clientY: to[1] });
  };
  await elements.get('start-playback').dispatch('click');
  video.volume = 0.5;
  await swipe([250, 150], [250, 70]);
  assert.equal(video.volume, 1);
  assert.equal(elements.get('gesture-indicator').textContent, 'Volume 100%');
  await swipe([50, 50], [50, 130]);
  assert.equal(video.style.filter, 'brightness(0.5)');
  assert.equal(elements.get('gesture-indicator').textContent, 'Brightness 50%');
  video.currentTime = 20;
  await swipe([100, 100], [175, 100]);
  assert.equal(video.currentTime, 50);
  await swipe([100, 100], [105, 104]);
  assert.equal(video.currentTime, 50, 'Small movements are taps, not swipes');
});

test('picture fit cycles with Z and persists, and the sleep timer pauses playback', async () => {
  const storage = memoryStorage();
  const harness = playerHarness({ storage });
  const { elements, document, timers } = harness;
  const video = elements.get('video');
  assert.equal(video.style.objectFit, 'contain');
  await elements.get('start-playback').dispatch('click');
  await document.dispatch('keydown', { key: 'z', target: {} });
  assert.equal(video.style.objectFit, 'cover');
  assert.equal(elements.get('gesture-indicator').textContent, 'Fill (crop)');
  const fit = elements.get('picture-fit');
  fit.value = 'fill';
  await fit.dispatch('change');
  assert.equal(video.style.objectFit, 'fill');
  assert.equal(storage.values.get('popcorn.player.pictureFit'), 'fill');
  assert.equal(playerHarness({ storage }).elements.get('video').style.objectFit, 'fill');

  let pauses = 0;
  video.pause = () => { pauses++; };
  const sleep = elements.get('sleep-timer');
  sleep.value = '30';
  await sleep.dispatch('change');
  assert.equal(elements.get('sleep-status').hidden, false);
  assert.match(elements.get('speed-label').textContent, /☾$/);
  const [id, timer] = Array.from(timers).find(([, entry]) => entry.delay === 30 * 60000);
  timers.delete(id);
  timer.callback();
  assert.equal(pauses, 1);
  assert.equal(document.fullscreenElement, null);
  assert.equal(elements.get('status').textContent, 'Sleep timer: playback paused');
  assert.equal(sleep.value, '');
  assert.equal(elements.get('sleep-status').hidden, true);
});

test('an end-of-video sleep timer suppresses next-episode autoplay', async () => {
  const { elements, messages, timers } = playerHarness({ timestamps: { credits: [{ start_ms: 80000, end_ms: null }] } });
  const video = elements.get('video');
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  const sleep = elements.get('sleep-timer');
  sleep.value = 'episode';
  await sleep.dispatch('change');
  video.currentTime = 80;
  await video.dispatch('timeupdate');
  assert.equal(elements.get('next-episode').hidden, false);
  assert.equal(elements.get('autoplay-status').hidden, true);
  assert.equal(Array.from(timers.values()).some((entry) => entry.delay === 1000), false);
  let pauses = 0;
  video.pause = () => { pauses++; };
  video.ended = true;
  await video.dispatch('ended');
  assert.equal(messages.some((message) => message.type === 'popcorn:next'), false);
  assert.equal(pauses, 1);
  assert.equal(elements.get('status').textContent, 'Sleep timer: playback paused');
});

test('subtitle cues rise above the fullscreen control bar while it is visible and drop back when it hides', async () => {
  const harness = playerHarness({ showForm: true });
  const { elements, document } = harness;
  const overlay = elements.get('subtitle-bottom');
  elements.get('control-bar').getBoundingClientRect = () => ({ top: 500, height: 100 });
  await elements.get('start-playback').dispatch('click');
  assert.equal(document.fullscreenElement, elements.get('video-container'));
  assert.equal(overlay.style.bottom, '112px', 'Just above the 100px overlaid bar');
  harness.expireTimers();
  assert.equal(elements.get('control-bar').dataset.inactive, 'true');
  assert.equal(overlay.style.bottom, '6%');
  await elements.get('video-container').dispatch('pointermove');
  assert.equal(overlay.style.bottom, '112px');
  await document.exitFullscreen();
  assert.equal(overlay.style.bottom, '6%', 'Windowed playback keeps the bar below the picture');
});

test('in-app playback overlays the header and control bar on the picture outside fullscreen', async () => {
  assert.match(renderPlayerPage(null, { showForm: false }), /<div id="video-container" class="overlay-chrome" hidden>/);
  assert.match(renderPlayerPage(null), /<div id="video-container" hidden>/);
  const harness = playerHarness();
  const { elements, document } = harness;
  const overlay = elements.get('subtitle-bottom');
  elements.get('control-bar').getBoundingClientRect = () => ({ top: 500, height: 100 });
  await elements.get('start-playback').dispatch('click');
  await document.exitFullscreen();
  assert.equal(overlay.style.bottom, '112px', 'Cues stay above the overlaid bar');
  harness.expireTimers();
  assert.equal(overlay.style.bottom, '6%');
});

test('active cues of showing text tracks are rendered in the subtitle overlay instead of natively', async () => {
  const { elements, context } = playerHarness();
  const video = elements.get('video');
  const overlay = elements.get('subtitle-overlay');
  const cueListeners = [];
  const track = {
    mode: 'showing',
    activeCues: [
      { text: '-[indistinct announcement on PA]\n-[indistinct <i>chattering</i>]' },
      { text: '{\\an8}[businessman] They do look a lot like us.' },
      { text: '{\\pos(10,10)\\blur2}' },
    ],
    addEventListener(event, callback) { if (event === 'cuechange') cueListeners.push(callback); },
  };
  video.textTracks = [track];
  assert.equal(overlay.hidden, true);
  vm.runInContext('syncSubtitleTracks()', context);
  assert.equal(track.mode, 'hidden', 'Native rendering is switched off');
  assert.equal(overlay.hidden, false);
  assert.equal(elements.get('subtitle-bottom').options.length, 1);
  assert.equal(elements.get('subtitle-top').options.length, 1, '{\\an8} moves the cue to the top');
  assert.equal(elements.get('subtitle-middle').options.length, 0, 'Cues with only unsupported effects render nothing');
  track.activeCues = [];
  cueListeners.forEach((listener) => listener());
  assert.equal(overlay.hidden, true);
});

test('subtitle text parsing handles ASS override tags and WebVTT/SRT markup', () => {
  const { context } = playerHarness();
  const parse = (text) => JSON.parse(vm.runInContext(`JSON.stringify(parseSubtitleText(${JSON.stringify(text)}))`, context));
  const text = (parsed) => parsed.segments.map((segment) => segment.text).join('');

  const top = parse('{\\an8}[businessman] They do look a lot like us.');
  assert.deepEqual([top.vertical, top.horizontal, text(top)], ['top', 'center', '[businessman] They do look a lot like us.']);
  for (const [tag, vertical, horizontal] of [
    ['\\an7', 'top', 'left'], ['\\an9', 'top', 'right'], ['\\an4', 'middle', 'left'], ['\\an5', 'middle', 'center'],
    ['\\an6', 'middle', 'right'], ['\\an1', 'bottom', 'left'], ['\\an3', 'bottom', 'right'], ['\\a6', 'top', 'center'], ['\\a10', 'middle', 'center'],
  ]) {
    const parsed = parse(`{${tag}}Text`);
    assert.deepEqual([parsed.vertical, parsed.horizontal], [vertical, horizontal], tag);
  }
  assert.deepEqual([parse('Plain').vertical, parse('Plain').horizontal], ['bottom', 'center']);
  assert.equal(parse('{\\an8}{\\an2}First wins').vertical, 'top');

  const styled = parse('{\\i1}Ital{\\i0} {\\b1\\u1}bold{\\r}{\\s1}gone{\\s0}');
  assert.deepEqual(styled.segments.map(({ text: value, italic, bold, underline, strike }) => [value, italic, bold, underline, strike]), [
    ['Ital', true, false, false, false], [' ', false, false, false, false], ['bold', false, true, true, false], ['gone', false, false, false, true],
  ]);
  assert.equal(parse('{\\c&H00FFFF&}Yellow').segments[0].color, '#FFFF00');
  assert.equal(parse('{\\1c&H00FF0000&}Blue').segments[0].color, '#0000FF');
  assert.equal(parse('{\\b700}Heavy').segments[0].bold, true);
  assert.deepEqual(parse('{\\blur3\\bord2\\shad1\\fad(200,200)\\pos(1,2)\\fnArial\\fs24\\frz45\\3c&HFF0000&\\alpha&H80&}Clean').segments.map((segment) => [segment.text, segment.bold, segment.strike, segment.color]), [['Clean', false, false, '']]);
  assert.equal(text(parse('One\\NTwo\\nThree\\hFour')), 'One\nTwo\nThree\u00a0Four');

  const vtt = parse('<i>It</i> <b>is</b> <font color="#ff0000">red</font> <c.yellow>sun</c> <v Bob>&amp; &lt;3</v><00:00:01.000>');
  assert.deepEqual(vtt.segments.map(({ text: value, italic, bold, color }) => [value, italic, bold, color]), [
    ['It', true, false, ''], [' ', false, false, ''], ['is', false, true, ''], [' ', false, false, ''], ['red', false, false, '#ff0000'],
    [' ', false, false, ''], ['sun', false, false, '#ff0'], [' ', false, false, ''], ['& <3', false, false, ''],
  ]);
});

test('skip preview jumps past previews or to the next episode, and watch credits dismisses the prompt', async () => {
  const harness = playerHarness({ timestamps: { credits: [{ start_ms: 80000, end_ms: null }], preview: [{ start_ms: 10000, end_ms: 20000 }, { start_ms: 95000, end_ms: null }] } });
  const { elements, messages, timers } = harness;
  const video = elements.get('video');
  await video.dispatch('loadedmetadata');
  await elements.get('start-playback').dispatch('click');
  video.currentTime = 12;
  await video.dispatch('timeupdate');
  assert.equal(elements.get('skip-preview').hidden, false);
  await elements.get('skip-preview').dispatch('click');
  assert.equal(video.currentTime, 20);
  assert.equal(elements.get('skip-preview').hidden, true);

  video.currentTime = 85;
  await video.dispatch('timeupdate');
  assert.equal(elements.get('next-episode').hidden, false);
  assert.equal(elements.get('watch-credits').hidden, false);
  assert.equal(elements.get('autoplay-status').hidden, false);
  await elements.get('watch-credits').dispatch('click');
  assert.equal(elements.get('next-episode').hidden, true);
  assert.equal(elements.get('watch-credits').hidden, true);
  assert.equal(elements.get('autoplay-status').hidden, true);
  assert.equal(Array.from(timers.values()).some((entry) => entry.delay === 1000), false);
  video.ended = true;
  await video.dispatch('ended');
  assert.equal(messages.some((message) => message.type === 'popcorn:next'), false, 'Watching the credits also skips the end-of-video advance');
  assert.equal(elements.get('toolbar-next').hidden, false, 'The toolbar Next episode button stays available');

  const ending = playerHarness({ timestamps: { preview: [{ start_ms: 95000, end_ms: null }] } });
  const endingVideo = ending.elements.get('video');
  await endingVideo.dispatch('loadedmetadata');
  await ending.elements.get('start-playback').dispatch('click');
  endingVideo.currentTime = 96;
  await endingVideo.dispatch('timeupdate');
  await ending.elements.get('skip-preview').dispatch('click');
  assert.equal(ending.messages.at(-1).type, 'popcorn:next', 'A preview running to the end skips straight to the next episode');
});

test('comma and period step one frame while paused, using the HLS frame rate when known', async () => {
  const { elements, document, context } = playerHarness();
  const video = elements.get('video');
  let pauses = 0;
  video.pause = () => { pauses++; video.paused = true; };
  await elements.get('start-playback').dispatch('click');
  video.paused = false;
  video.currentTime = 10;
  await document.dispatch('keydown', { key: '.', target: {} });
  assert.equal(pauses, 1, 'Stepping pauses playback first');
  assert.equal(Math.round(video.currentTime * 1000), Math.round((10 + 1 / 24) * 1000));
  await document.dispatch('keydown', { key: ',', target: {} });
  assert.equal(Math.round(video.currentTime * 1000), 10000);
  vm.runInContext('hls = { levels: [{ frameRate: 25 }], currentLevel: 0 };', context);
  await elements.get('frame-forward').dispatch('click');
  assert.equal(Math.round(video.currentTime * 1000), 10040);
  await elements.get('frame-back').dispatch('click');
  assert.equal(Math.round(video.currentTime * 1000), 10000);
});

test('audio delay holds the sound back through a Web Audio delay node built on first use', async () => {
  const { elements, context } = playerHarness();
  vm.runInContext(`window.AudioContext = class {
    constructor() { this.state = 'running'; this.destination = {}; globalThis.audioContextCreated = (globalThis.audioContextCreated || 0) + 1; }
    createDelay(max) { this.delayNode = { max, delayTime: { value: 0 }, connect: () => {} }; globalThis.delayNode = this.delayNode; return this.delayNode; }
    createMediaElementSource(element) { globalThis.audioSource = element; return { connect: () => {} }; }
  };`, context);
  const value = elements.get('audio-delay-value');
  const decrease = elements.get('audio-delay-decrease');
  const increase = elements.get('audio-delay-increase');
  assert.equal(value.textContent, '0 ms');
  assert.equal(decrease.disabled, true);
  assert.equal(vm.runInContext('globalThis.audioContextCreated', context), undefined, 'No audio graph until the viewer asks for a delay');
  await increase.dispatch('click');
  await increase.dispatch('click');
  assert.equal(value.textContent, '+100 ms');
  assert.equal(vm.runInContext('globalThis.delayNode.delayTime.value', context), 0.1);
  assert.equal(vm.runInContext('globalThis.audioSource', context), elements.get('video'));
  await decrease.dispatch('click');
  assert.equal(vm.runInContext('globalThis.delayNode.delayTime.value', context), 0.05);
  assert.equal(vm.runInContext('globalThis.audioContextCreated', context), 1, 'The graph is reused');
  vm.runInContext('setAudioDelay(5000)', context);
  assert.equal(value.textContent, '+2000 ms');
  assert.equal(increase.disabled, true);
});

test('share copies the app link for this moment with t= seconds', async () => {
  const copied = [];
  const shareUrl = 'https://fidoaf.github.io/popcorn_flutter/#/watch/tv/42?season=1&episode=2';
  const { elements } = playerHarness({ query: { shareUrl }, navigator: { clipboard: { writeText: async (text) => { copied.push(text); } } } });
  const video = elements.get('video');
  const share = elements.get('share-moment');
  assert.equal(share.hidden, false);
  await elements.get('start-playback').dispatch('click');
  video.currentTime = 125.7;
  await share.dispatch('click');
  assert.deepEqual(copied, [shareUrl + '&t=125']);
  assert.equal(elements.get('gesture-indicator').textContent, 'Link copied · 2:05');
  assert.equal(playerHarness().elements.get('share-moment').hidden, true, 'No share button without an app link');
});

test('unavailable next episode, unseekable intros and embedded provider controls stay hidden', async () => {
  const harness = playerHarness({
    query: { nextSeason: '', nextEpisode: '' },
    timestamps: { intro: [{ start_ms: 0, end_ms: null }, { start_ms: 0, end_ms: 200000 }], credits: [{ start_ms: 0, end_ms: null }] },
  });
  await harness.elements.get('video').dispatch('loadedmetadata');
  await harness.elements.get('start-playback').dispatch('click');
  assert.equal(harness.elements.get('skip-intro').hidden, true);
  assert.equal(harness.elements.get('next-episode').hidden, true);
  const embedded = playerHarness({ embedUrl: 'https://example.com/embed' });
  await embedded.elements.get('video').dispatch('loadedmetadata');
  assert.equal(embedded.requests.some((url) => url.startsWith('/introdb')), false);
});

test('malformed segments are dropped individually without disabling valid ones', async () => {
  const harness = playerHarness({
    timestamps: { intro: [{ start_ms: 100, end_ms: 50 }, { start_ms: 0, end_ms: 23000 }], credits: [{ start_ms: 0, end_ms: 0 }] },
  });
  const video = harness.elements.get('video');
  await video.dispatch('loadedmetadata');
  await harness.elements.get('start-playback').dispatch('click');
  assert.equal(harness.elements.get('skip-status').textContent, '');
  video.currentTime = 10;
  await video.dispatch('timeupdate');
  assert.equal(harness.elements.get('skip-intro').hidden, false);
});

test('non-array segments surface an error without changing playback', async () => {
  const harness = playerHarness({ timestamps: { intro: 'nope' } });
  await harness.elements.get('video').dispatch('loadedmetadata');
  assert.match(harness.elements.get('skip-status').textContent, /Skip controls unavailable: Invalid IntroDB/);
  assert.equal(harness.elements.get('skip-intro').hidden, true);
  assert.equal(harness.elements.get('video').currentTime, 0);
});

test('IntroDB outages retry in the background and enable controls once the service recovers', async () => {
  const harness = playerHarness({ timestampStatuses: [502, 503], timestamps: { intro: [{ start_ms: 0, end_ms: 23000 }] } });
  const video = harness.elements.get('video');
  const skipStatus = harness.elements.get('skip-status');
  const introRequests = () => harness.requests.filter((url) => url.startsWith('/introdb')).length;
  await video.dispatch('loadedmetadata');
  assert.match(skipStatus.textContent, /temporarily unavailable; retrying/);
  const retry = () => {
    const [id, timer] = Array.from(harness.timers).find(([, { delay }]) => delay >= 15000);
    harness.timers.delete(id);
    return timer.callback();
  };
  await retry();
  assert.equal(introRequests(), 2);
  assert.match(skipStatus.textContent, /retrying/);
  await retry();
  assert.equal(introRequests(), 3);
  assert.equal(skipStatus.textContent, '');
  await harness.elements.get('start-playback').dispatch('click');
  video.currentTime = 10;
  await video.dispatch('timeupdate');
  assert.equal(harness.elements.get('skip-intro').hidden, false);
});

test('IntroDB outages stop retrying with a clear message and ignore retries after a source switch', async () => {
  const exhausted = playerHarness({ timestampStatuses: [500, 500, 500] });
  await exhausted.elements.get('video').dispatch('loadedmetadata');
  for (let i = 0; i < 2; i++) {
    const [id, timer] = Array.from(exhausted.timers).find(([, { delay }]) => delay >= 15000);
    exhausted.timers.delete(id);
    await timer.callback();
  }
  assert.equal(exhausted.elements.get('skip-status').textContent, 'Skip controls unavailable: IntroDB is temporarily unavailable');
  assert.equal(Array.from(exhausted.timers.values()).some(({ delay }) => delay >= 15000), false);

  const switched = playerHarness({ timestampStatuses: [502] });
  await switched.elements.get('video').dispatch('loadedmetadata');
  const [, timer] = Array.from(switched.timers).find(([, { delay }]) => delay >= 15000);
  vm.runInContext('start(selectedMedia)', switched.context);
  await timer.callback();
  assert.equal(switched.requests.filter((url) => url.startsWith('/introdb')).length, 1);
});

test('old source timestamp response cannot re-enable controls after a source switch', async () => {
  const harness = playerHarness({ delayed: true });
  const pending = harness.elements.get('video').dispatch('loadedmetadata');
  vm.runInContext('start(selectedMedia)', harness.context);
  harness.resolve({ intro: [{ start_ms: 0, end_ms: 23000 }], credits: [] });
  await pending;
  await harness.elements.get('start-playback').dispatch('click');
  assert.equal(harness.elements.get('skip-intro').hidden, true);
});

test('release timestamps refresh when stream duration changes without re-fetching minor jitter', async () => {
  const harness = playerHarness();
  const video = harness.elements.get('video');
  await video.dispatch('loadedmetadata');
  video.duration = 100.5;
  await video.dispatch('durationchange');
  assert.equal(harness.requests.filter((url) => url.startsWith('/introdb')).length, 1);
  video.duration = 120;
  await video.dispatch('durationchange');
  const requests = harness.requests.filter((url) => url.startsWith('/introdb'));
  assert.equal(requests.length, 2);
  assert.match(requests[1], /duration_ms=120000/);
});

test('subtitle timing controls adjust half a second at a time and report the current offset', async () => {
  const harness = playerHarness({ query: { resumeSubtitleDelay: '-2' } });
  const { elements, messages } = harness;
  const value = elements.get('subtitle-delay-value');
  const decrease = elements.get('subtitle-delay-decrease');
  const increase = elements.get('subtitle-delay-increase');

  assert.equal(value.textContent, '-2 s');
  await increase.dispatch('click');
  assert.equal(value.textContent, '-1.5 s');
  assert.equal(messages.at(-1).session.subtitleDelaySeconds, -1.5);
  await decrease.dispatch('click');
  await decrease.dispatch('click');
  assert.equal(value.textContent, '-2.5 s');
  assert.equal(messages.at(-1).session.subtitleDelaySeconds, -2.5);
});

test('subtitle timing controls shift active subtitle cues in either direction', async () => {
  const harness = playerHarness();
  const video = harness.elements.get('video');
  const cue = { startTime: 10, endTime: 12 };
  video.textTracks = [{ cues: [cue] }];
  const { elements } = harness;

  await elements.get('subtitle-delay-increase').dispatch('click');
  assert.deepEqual([cue.startTime, cue.endTime], [10.5, 12.5]);
  await elements.get('subtitle-delay-increase').dispatch('click');
  assert.deepEqual([cue.startTime, cue.endTime], [11, 13]);
  await elements.get('subtitle-delay-decrease').dispatch('click');
  assert.deepEqual([cue.startTime, cue.endTime], [10.5, 12.5]);
});

test('subtitle timing controls are disabled for provider-owned players', () => {
  const { elements } = playerHarness({ embedUrl: 'https://example.com/embed' });
  assert.equal(elements.get('subtitle-delay-decrease').disabled, true);
  assert.equal(elements.get('subtitle-delay-increase').disabled, true);
  assert.equal(elements.get('subtitle-delay-note').textContent, 'Subtitle timing is controlled by the provider player.');
});
