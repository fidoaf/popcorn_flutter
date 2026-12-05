const test = require('node:test');
const assert = require('node:assert/strict');
const { OnlyPelisProvider, parseHlsUrl, parseSubtitleTracks } = require('../src/player/onlyPelisProvider');
const { createProviderRegistry } = require('../src/player/providerFactory');

test('resolves the HLS source from the OnlyPelis player response', async () => {
  const calls = [];
  const streamUrl = 'https://spark.9bg.net/path-token/manifest-token/video.m3u8';
  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    calls.push({ url, options });
    if (url.hostname === 'www.themoviedb.org') {
      return new Response('<meta property="og:title" content="El hombre que desafió al rey">');
    }
    if (url.hostname === 'onlypelis.com' && url.pathname === '/' && url.searchParams.get('s')) {
      return new Response('<a href="/pelicula/el-hombre-que-desafio-al-rey/">Ver detalles</a>');
    }
    if (url.pathname === '/pelicula/el-hombre-que-desafio-al-rey/') {
      return new Response('<body class="single postid-13942"><h1>El hombre que desafió al rey (2026)</h1></body>');
    }
    if (url.pathname === '/wp-admin/admin-ajax.php') {
      return Response.json({ embed_url: 'https://paulinito.com/player/player-key/' });
    }
    if (url.pathname === '/player/player-key/') {
      return new Response(`<script>var config = { sources: [{ "file": "${streamUrl}", "label": "HD", "type": "application/x-mpegURL" }] };</script>`);
    }
    throw new Error(`Unexpected request: ${url.href}`);
  };

  const provider = new OnlyPelisProvider({ fetchImpl });
  const result = await provider.extract({ type: 'movie', id: '977942', lang: 'en' });

  assert.deepEqual(result, { url: streamUrl, type: 'hls' });
  const tmdbRequests = calls.filter(({ url }) => url.hostname === 'www.themoviedb.org');
  const tmdbRequest = tmdbRequests[0];
  assert.equal(tmdbRequest.url.pathname, '/movie/977942');
  assert.deepEqual(tmdbRequests.map(({ url }) => url.searchParams.get('language')), ['es-MX', 'es-ES', 'en-US']);
  assert.equal(tmdbRequest.options.headers['User-Agent'], undefined);
  assert.equal(calls.find(({ url }) => url.hostname === 'onlypelis.com' && url.searchParams.has('s')).url.searchParams.get('s'), 'El hombre que desafió al rey');
  const playerRequest = calls.find(({ url }) => url.pathname === '/wp-admin/admin-ajax.php');
  assert.equal(playerRequest.options.method, 'POST');
  assert.equal(playerRequest.options.body.toString(), 'action=doo_player_ajax&post=13942&nume=1&type=movie');
});

test('matches OnlyPelis pages by the Latin-American title when the Spain title differs', async () => {
  const titles = { 'es-MX': 'Batman: El caballero de la noche', 'es-ES': 'El caballero oscuro', 'en-US': 'The Dark Knight' };
  const searches = [];
  const fetchImpl = async (input) => {
    const url = new URL(input);
    if (url.hostname === 'www.themoviedb.org') {
      return new Response(`<meta property="og:title" content="${titles[url.searchParams.get('language')]}">`);
    }
    if (url.hostname === 'onlypelis.com' && url.pathname === '/' && url.searchParams.get('s')) {
      searches.push(url.searchParams.get('s'));
      return new Response('<a href="/pelicula/batman-el-caballero-de-la-noche/">Ver</a>');
    }
    if (url.pathname === '/pelicula/batman-el-caballero-de-la-noche/') {
      return new Response('<body class="single postid-501"><h1>Batman: El caballero de la noche (2008)</h1></body>');
    }
    if (url.pathname === '/wp-admin/admin-ajax.php') return Response.json({ embed_url: 'https://paulinito.com/player/dk/' });
    if (url.pathname === '/player/dk/') {
      return new Response('<script>var c = { sources: [{ "file": "https://aqua.9bg.net/a/b/video.m3u8" }] };</script>');
    }
    throw new Error(`Unexpected request: ${url.href}`);
  };

  const result = await new OnlyPelisProvider({ fetchImpl }).extract({ type: 'movie', id: '155' });

  assert.equal(result.url, 'https://aqua.9bg.net/a/b/video.m3u8');
  assert.equal(searches[0], 'Batman: El caballero de la noche');
});

test('falls back to the next localized title when the first has no match', async () => {
  const titles = { 'es-MX': 'Titulo mexicano', 'es-ES': 'Titulo de Espana', 'en-US': 'English title' };
  const fetchImpl = async (input) => {
    const url = new URL(input);
    if (url.hostname === 'www.themoviedb.org') {
      return new Response(`<meta property="og:title" content="${titles[url.searchParams.get('language')]}">`);
    }
    if (url.hostname === 'onlypelis.com' && url.pathname === '/' && url.searchParams.get('s')) {
      return url.searchParams.get('s') === 'Titulo de Espana'
        ? new Response('<a href="/pelicula/titulo-de-espana/">Ver</a>')
        : new Response('<p>Sin resultados</p>');
    }
    if (url.pathname === '/pelicula/titulo-de-espana/') {
      return new Response('<body class="single postid-77"><h1>Titulo de España</h1></body>');
    }
    if (url.pathname === '/wp-admin/admin-ajax.php') return Response.json({ embed_url: 'https://paulinito.com/player/es/' });
    if (url.pathname === '/player/es/') return new Response('<script>var c = { sources: [{ "file": "https://aqua.9bg.net/x/video.m3u8" }] };</script>');
    throw new Error(`Unexpected request: ${url.href}`);
  };

  const result = await new OnlyPelisProvider({ fetchImpl }).extract({ type: 'movie', id: '1' });

  assert.equal(result.url, 'https://aqua.9bg.net/x/video.m3u8');
});

test('resolves TV episodes using the episode post ID and tv player type', async () => {
  const calls = [];
  const streamUrl = 'https://amber.9bg.net/episode-token/manifest-token/video.m3u8';
  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    calls.push({ url, options });
    if (url.hostname === 'www.themoviedb.org') return new Response('<meta property="og:title" content="Lucky">');
    if (url.hostname === 'onlypelis.com' && url.pathname === '/' && url.searchParams.get('s')) {
      return new Response('<a href="/serie/lucky/">Ver detalles de Lucky</a>');
    }
    if (url.pathname === '/serie/lucky/') {
      return new Response('<body class="single postid-12000"><h1>Lucky (2024)</h1><a href="/episodios/lucky-1x1/">Aang</a></body>');
    }
    if (url.pathname === '/episodios/lucky-1x1/') {
      return new Response('<body class="single postid-12183"><h1>Lucky: 1x1</h1></body>');
    }
    if (url.pathname === '/wp-admin/admin-ajax.php') {
      return Response.json({ embed_url: 'https://paulinito.com/player/episode-key/' });
    }
    if (url.pathname === '/player/episode-key/') {
      return new Response(`<script>var config = { sources: [{ "file": "${streamUrl}" }] };</script>`);
    }
    throw new Error(`Unexpected request: ${url.href}`);
  };

  const provider = new OnlyPelisProvider({ fetchImpl });
  const result = await provider.extract({ type: 'tv', id: '1234', season: '1', episode: '1', lang: 'en' });

  assert.deepEqual(result, { url: streamUrl, type: 'hls' });
  assert.equal(calls.find(({ url }) => url.pathname === '/episodios/lucky-1x1/').url.pathname, '/episodios/lucky-1x1/');
  assert.equal(calls.find(({ url }) => url.pathname === '/wp-admin/admin-ajax.php').options.body.toString(), 'action=doo_player_ajax&post=12183&nume=1&type=tv');
});

test('lists caption tracks, ignores thumbnails, and serves SRT as WebVTT', async () => {
  const calls = [];
  const subtitleUrl = 'https://amber.9bg.net/subtitle-token/subtitles.srt';
  const playerHtml = `<script>var config = { tracks: [{ "file": "${subtitleUrl}", "label": "Español", "kind": "captions", "language": "es" }, { "file": "https://amber.9bg.net/thumbs.vtt", "kind": "thumbnails" }] };</script>`;
  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    calls.push({ url, options });
    if (url.hostname === 'www.themoviedb.org') return new Response('<meta property="og:title" content="Lucky">');
    if (url.hostname === 'onlypelis.com' && url.pathname === '/' && url.searchParams.get('s')) return new Response('<a href="/serie/lucky/">Lucky</a>');
    if (url.pathname === '/serie/lucky/') return new Response('<body class="postid-12000"><h1>Lucky (2024)</h1><a href="/episodios/lucky-1x1/">Aang</a></body>');
    if (url.pathname === '/episodios/lucky-1x1/') return new Response('<body class="postid-12183"><h1>Lucky: 1x1</h1></body>');
    if (url.pathname === '/wp-admin/admin-ajax.php') return Response.json({ embed_url: 'https://paulinito.com/player/player-key/' });
    if (url.pathname === '/player/player-key/') return new Response(playerHtml);
    if (url.href === subtitleUrl) {
      return new Response('1\n00:00:01,000 --> 00:00:02,000\nHola\n', { headers: { 'Content-Type': 'application/x-subrip' } });
    }
    throw new Error(`Unexpected request: ${url.href}`);
  };
  const provider = new OnlyPelisProvider({ fetchImpl });
  const media = { type: 'tv', id: '1234', season: '1', episode: '1', lang: 'en' };

  const subtitles = await provider.listSubtitles(media);
  assert.deepEqual(subtitles, [{ ref: subtitleUrl, label: 'Español', lang: 'es' }]);
  const response = await provider.fetchSubtitle(subtitles[0].ref);
  assert.match(await response.text(), /^WEBVTT\n\n00:00:01\.000 --> 00:00:02\.000\nHola/);
  assert.equal(response.headers.get('content-type'), 'text/vtt; charset=utf-8');
  assert.equal(calls.at(-1).options.headers.Referer, 'https://paulinito.com/');
});

test('rejects unsupported media IDs, player hosts, and stream hosts', async () => {
  const provider = new OnlyPelisProvider({
    fetchImpl: async (input) => {
      const url = new URL(input);
      if (url.hostname === 'www.themoviedb.org') return new Response('<meta property="og:title" content="Movie title">');
      if (url.hostname === 'onlypelis.com' && url.pathname === '/') return new Response('<a href="/pelicula/movie-title/">Movie title</a>');
      if (url.pathname === '/pelicula/movie-title/') return new Response('<body class="postid-44"><h1>Movie title</h1></body>');
      if (url.pathname === '/wp-admin/admin-ajax.php') return Response.json({ embed_url: 'https://evil.example/player/key/' });
      throw new Error(`Unexpected request: ${url.href}`);
    },
  });
  await assert.rejects(provider.extract({ type: 'movie', id: 'tt12345' }), /numeric TMDB ID/);
  await assert.rejects(provider.extract({ type: 'episode', id: '13946' }), /supports movies and TV episodes only/);
  await assert.rejects(provider.extract({ type: 'movie', id: '13946' }), /unsupported player URL/);
  assert.throws(() => parseHlsUrl('<script>var config = { "sources": [{ "file": "https://evil.example/video.m3u8" }] };</script>'), /unsupported HLS URL/);
  assert.deepEqual(parseSubtitleTracks('<script>var config = { tracks: [{ "file": "https://evil.example/sub.srt", "kind": "captions" }] };</script>'), []);
});

test('registers OnlyPelis as a dedicated provider', () => {
  const providers = createProviderRegistry({
    providerConfig: { providers: [{ name: 'OnlyPelis' }] },
    fetchImpl: async () => { throw new Error('Not expected'); },
  });
  assert.equal(providers.get('onlypelis').label, 'OnlyPelis');
});