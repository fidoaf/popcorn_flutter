function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

const LANGUAGE_NAMES = {
  en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', ja: 'Japanese', ko: 'Korean',
};
const ALL_LANGUAGES = Object.keys(LANGUAGE_NAMES);

function languagesFor(providers, providerId) {
  const languages = providers.find(({ id }) => id === providerId)?.audioLanguages;
  return languages?.length ? languages : ALL_LANGUAGES;
}

function renderPlayerPage(initialMedia, { providers = [], showForm = true, embedUrl = null, session = null } = {}) {
  const selectedType = initialMedia?.type || 'movie';
  const selectedProvider = initialMedia?.providerId || providers[0]?.id || '';
  const providerLanguages = languagesFor(providers, selectedProvider);
  const languageSelectable = providers.find(({ id }) => id === selectedProvider)?.languageSelectable !== false;
  const requestedLanguage = initialMedia?.lang || 'en';
  const selectedLanguage = providerLanguages.includes(requestedLanguage) ? requestedLanguage : providerLanguages[0];
  const languageOptions = providerLanguages.map((code) =>
    `<option value="${code}"${code === selectedLanguage ? ' selected' : ''}>${LANGUAGE_NAMES[code] || code}</option>`,
  ).join('');
  const providerLanguageMap = Object.fromEntries(providers.map(({ id }) => [id, languagesFor(providers, id)]));
  const selectedSubtitles = initialMedia?.sub ?? '1';
  const playbackMedia = initialMedia
    ? { ...initialMedia, providerId: selectedProvider, lang: selectedLanguage, sub: selectedSubtitles }
    : null;
  const initialId = initialMedia?.id || '';
  const initialSeason = initialMedia?.season || '1';
  const initialEpisode = initialMedia?.episode || '1';
  const providerOptions = providers.map(({ id, label }) =>
    `<option value="${escapeHtml(id)}"${id === selectedProvider ? ' selected' : ''}>${escapeHtml(label)}</option>`,
  ).join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>VidSrc Player</title>
  <style>
    html,body{margin:0;height:100%;background:#08090b;color:#f5f5f5;font-family:system-ui,sans-serif}
    main{height:100%;display:flex;flex-direction:column}
    header{padding:16px 20px;border-bottom:1px solid #292b30;display:flex;align-items:center;gap:20px;flex-wrap:wrap}
    h1{font-size:16px;margin:0 12px 0 0;white-space:nowrap}
    form{display:flex;align-items:end;gap:10px;flex-wrap:wrap}
    .field{display:grid;gap:5px;color:#aeb3bd;font-size:11px}
    form input,form select{min-height:34px;box-sizing:border-box;padding:6px 9px;background:#17191e;color:#f5f5f5;border:1px solid #41444c;border-radius:4px;font:inherit;font-size:13px}
    input:focus-visible,form select:focus,button:focus-visible{outline:2px solid #e50914;outline-offset:2px}
    #media-id{width:190px}
    .episode-field[hidden]{display:none}
    form button{min-height:34px;padding:0 14px;background:#e50914;border:0;border-radius:4px;color:white;font-weight:700}
    form button:hover{background:#ff2631}
    #player-header{display:flex;align-items:center;gap:16px;min-height:20px;padding:6px 20px;background:#08090b;color:#aeb3bd;font-size:13px;transition:opacity .2s,visibility .2s}
    /* Leaves room for the host app's floating close button in the top-right corner. */
    #player-header.embedded{padding-right:72px}
    #now-playing{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    /* Fullscreen and in-app (embedded) playback overlay the header and control bar so the picture uses the whole frame. */
    #video-container:fullscreen #player-header,#video-container.overlay-chrome #player-header{position:absolute;z-index:4;top:0;left:0;right:0;padding-top:12px;padding-bottom:28px;background:linear-gradient(#000d,transparent);pointer-events:none}
    #video-container:fullscreen[data-idle="true"] #player-header,#video-container.overlay-chrome[data-idle="true"] #player-header{opacity:0;visibility:hidden}
    #video-container{position:relative;display:flex;flex-direction:column;flex:1;min-height:0;background:#000}
    #video-container:fullscreen{width:100%;height:100%}
    #video-container:fullscreen video{height:100%;object-fit:contain}
    #video-stage{position:relative;display:flex;flex:1;min-height:0}
    #control-bar{display:flex;flex-direction:column;gap:2px;padding:4px 12px 6px;background:#08090b;transition:opacity .2s,visibility .2s}
    #control-bar[hidden]{display:none}
    /* In fullscreen the bar overlays the picture so it can fade without leaving an empty strip. */
    #video-container:fullscreen #control-bar,#video-container.overlay-chrome #control-bar{position:absolute;z-index:4;left:0;right:0;bottom:0;padding-top:28px;background:linear-gradient(transparent,#000d)}
    #control-bar[data-inactive="true"]{opacity:0;visibility:hidden}
    #video-container[data-idle="true"]{cursor:none}
    #control-bar[data-inactive="true"] *{pointer-events:none}
    #seek-wrap{position:relative;height:20px;margin-top:4px;cursor:pointer}
    #seek-wrap[hidden]{display:none}
    /* The track is inset by half the thumb width so the fill lines up with the native range thumb. */
    #seek-track{position:absolute;left:7px;right:7px;top:8px;height:4px;background:#ffffff33;border-radius:2px;overflow:hidden;transition:top .1s,height .1s;pointer-events:none}
    #seek-wrap:hover #seek-track{top:7px;height:6px}
    #seek-buffered,#seek-played{position:absolute;top:0;bottom:0;left:0;width:0}
    #seek-buffered{background:#ffffff66}
    #seek-markers{position:absolute;inset:0}
    #seek-played{background:#e50914}
    #seek-bar{position:absolute;inset:0;width:100%;height:100%;margin:0;-webkit-appearance:none;appearance:none;background:transparent;cursor:pointer}
    #seek-bar::-webkit-slider-runnable-track{height:100%;background:transparent}
    #seek-bar::-moz-range-track{background:transparent}
    #seek-bar::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:3px;border-radius:50%;background:#e50914}
    #seek-bar::-moz-range-thumb{width:14px;height:14px;border:0;border-radius:50%;background:#e50914}
    #seek-preview{position:absolute;bottom:22px;display:flex;flex-direction:column;align-items:center;gap:4px;transform:translateX(-50%);padding:3px;border-radius:6px;background:#000d;color:#fff;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none}
    #seek-preview[hidden],#seek-thumbnail[hidden],#gesture-indicator[hidden]{display:none}
    #seek-thumbnail{display:block;width:160px;height:90px;border-radius:4px;background:#000}
    /* Touch gestures (double-tap seek, swipes) are handled by the player instead of the browser. */
    video{touch-action:none}
    #gesture-indicator{position:absolute;z-index:3;top:50%;left:50%;transform:translate(-50%,-50%);padding:10px 16px;border-radius:24px;background:#000b;color:#fff;font-size:16px;font-weight:700;font-variant-numeric:tabular-nums;pointer-events:none}
    #gesture-indicator[data-side="back"]{left:18%}
    #gesture-indicator[data-side="forward"]{left:82%}
    #subtitle-overlay{position:absolute;inset:0;z-index:2;font-size:24px;line-height:1.3;color:#fff;pointer-events:none}
    #subtitle-overlay[hidden]{display:none}
    /* Regions follow the ASS numeric-keypad alignment (\\an7-9 top, \\an4-6 middle, \\an1-3 bottom). */
    .subtitle-region{position:absolute;left:5%;right:5%;display:flex;flex-direction:column;align-items:center;gap:.15em;text-align:center}
    #subtitle-top{top:6%}
    #subtitle-middle{top:50%;transform:translateY(-50%)}
    #subtitle-bottom{bottom:6%;transition:bottom .2s}
    .subtitle-line{max-width:100%;padding:.05em .4em;border-radius:.15em;white-space:pre-line;overflow-wrap:anywhere;background-color:rgba(0,0,0,.8)}
    .subtitle-line[data-align="left"]{align-self:flex-start;text-align:left}
    .subtitle-line[data-align="right"]{align-self:flex-end;text-align:right}
    .control-row{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
    .control-group{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
    .control-group[hidden]{display:none}
    #settings-toolbar{margin-left:auto}
    #control-bar button{display:inline-flex;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;min-width:40px;min-height:40px;padding:6px 10px;border:1px solid transparent;border-radius:6px;background:none;color:white;text-decoration:none;font-size:14px;white-space:nowrap}
    #control-bar button:hover{background:#ffffff1f}
    #control-bar button[aria-expanded="true"]{border-color:#e50914;background:#ffffff1f}
    #control-bar button[hidden],.control-icon[hidden]{display:none}
    .control-icon{display:inline-flex}#control-bar svg{width:22px;height:22px;fill:currentColor}
    #volume{width:80px;accent-color:#f5f5f5;cursor:pointer}
    #control-bar #time-display{margin-left:2px;padding:6px;color:#f5f5f5;font-size:13px;font-variant-numeric:tabular-nums;white-space:nowrap}
    .toolbar-icon{font-size:18px;line-height:1}
    .badge-icon{font-size:10px;font-weight:800;line-height:1;padding:2px 3px;border:1.5px solid currentColor;border-radius:3px}
    #provider-frame{border:0;width:100%;height:100%;position:absolute;inset:0;background:#000}
    #provider-frame[hidden],.settings-panel[hidden]{display:none}
    .settings-panel{position:absolute;z-index:5;bottom:12px;right:12px;box-sizing:border-box;width:min(340px,calc(100% - 24px));max-height:calc(100% - 24px);overflow:auto;padding:16px;background:#17191ef5;border:1px solid #41444c;border-radius:6px;box-shadow:0 8px 32px #0008}
    .settings-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
    .settings-heading h2{font-size:16px;margin:0}
    .settings-close{width:36px;height:36px;font-size:24px;text-decoration:none}
    .settings-panel label{display:grid;gap:6px;margin:12px 0 0;font-size:12px;color:#aeb3bd}
    .settings-panel select{width:100%;min-height:36px;padding:6px 8px;background:#08090b;color:#f5f5f5;border:1px solid #41444c;border-radius:4px}
    .settings-panel select:disabled{opacity:.65}
    .settings-panel select:focus-visible{outline:2px solid #e50914;outline-offset:2px}
    .settings-note{font-size:12px;line-height:1.5;color:#aeb3bd;margin-bottom:0}
    .subtitle-delay{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;color:#aeb3bd;font-size:12px}
    .subtitle-delay-controls{display:flex;align-items:center;gap:8px}
    .subtitle-delay-controls button{min-width:44px;min-height:36px;padding:6px;background:#08090b;border:1px solid #41444c;border-radius:4px;text-decoration:none}
    .subtitle-delay-controls button:disabled{opacity:.5;cursor:not-allowed}
    #subtitle-delay-value{min-width:48px;text-align:center;color:#f5f5f5}
    #video-container[hidden],#video-loading[hidden]{display:none}
    video{width:100%;flex:1;min-height:0;background:#000}
    #start-playback{position:absolute;z-index:2;left:50%;top:50%;transform:translate(-50%,-50%);display:grid;place-items:center;width:76px;height:76px;padding:0;border:1px solid #ffffff80;border-radius:50%;background:#e50914;color:#fff;cursor:pointer;box-shadow:0 4px 24px #0008;transition:background-color .15s,transform .15s}
    #start-playback:hover{background:#ff2631;transform:translate(-50%,-50%) scale(1.06)}
    #start-playback:focus-visible{outline:3px solid white;outline-offset:4px}
    .play-icon{width:0;height:0;margin-left:6px;border-top:14px solid transparent;border-bottom:14px solid transparent;border-left:22px solid currentColor}
    .visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
    #start-playback[hidden]{display:none}
    #skip-actions{position:absolute;z-index:3;left:20px;right:20px;bottom:24px;display:flex;gap:12px;flex-wrap:wrap;justify-content:flex-end;pointer-events:none}
    #video-container:fullscreen #skip-actions,#video-container.overlay-chrome #skip-actions{bottom:110px}
    #video-container:fullscreen .settings-panel,#video-container.overlay-chrome .settings-panel{bottom:100px}
    #skip-actions button{min-height:44px;padding:10px 18px;border:1px solid #ffffff80;border-radius:6px;background:#17191ee8;color:white;text-decoration:none;font-weight:700;box-shadow:0 4px 16px #0008;pointer-events:auto}
    #skip-actions button:hover{background:#41444c}
    #skip-actions button[hidden],#autoplay-status[hidden]{display:none}
    #autoplay-status{align-self:center;padding:8px 12px;border-radius:6px;background:#000c;color:#f5f5f5;font-size:14px;pointer-events:auto}
    .settings-row{display:grid;grid-template-columns:1fr 1fr;gap:0 10px}
    #audio-track-field[hidden],#subtitle-style-fields[hidden],#audio-delay-field[hidden],#audio-delay-note[hidden],#playback-tools[hidden],#moment-tools[hidden]{display:none}
    #video-loading{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
    #video-loading::after{content:'';width:44px;height:44px;border:4px solid #ffffff40;border-top-color:#fff;border-radius:50%;animation:video-loading-spin .8s linear infinite}
    @keyframes video-loading-spin{to{transform:rotate(360deg)}}
    #status-area{display:flex;align-items:center;justify-content:flex-end;gap:10px;flex:0 1 auto;min-width:0;margin-left:auto;color:#aeb3bd;font-size:12px}
    #retry{min-height:28px;padding:2px 10px;border:1px solid #ffffff80;border-radius:6px;text-decoration:none;white-space:nowrap;pointer-events:auto}
    #retry:hover{background:#ffffff1f}
    #retry[hidden]{display:none}
    #status,#skip-status{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #source-field[hidden]{display:none}
    button{background:none;border:0;color:#f5f5f5;text-decoration:underline;cursor:pointer;font:inherit}
    label{display:flex;align-items:center;gap:8px;margin-left:auto}
    @media(max-width:1279px){.toolbar-label,.settings-label{display:none}}
    @media(max-width:599px){#volume{display:none}}
    @media(max-width:640px){header{align-items:flex-start;flex-direction:column;gap:12px}form{width:100%}#media-id{width:min(190px,42vw)}.episode-field input{width:70px}#player-header{padding-top:14px}video{min-height:45vh}}
  </style>
  <style id="cue-style"></style>
</head>
<body>
  <main>
    ${showForm ? `
    <header>
      <h1>VidSrc Player</h1>
      <form id="media-form">
        <label class="field" for="media-provider">Provider<select id="media-provider">${providerOptions}</select></label>
        <label class="field" for="media-type">Type<select id="media-type"><option value="movie"${selectedType === 'movie' ? ' selected' : ''}>Movie</option><option value="tv"${selectedType === 'tv' ? ' selected' : ''}>TV show</option></select></label>
        <label class="field" for="audio-language">Audio language<select id="audio-language">${languageOptions}</select></label>
        <label class="field" for="subtitle-preference">Subtitles<select id="subtitle-preference"><option value="1"${selectedSubtitles === '1' ? ' selected' : ''}>On</option><option value="0"${selectedSubtitles === '0' ? ' selected' : ''}>Off</option></select></label>
        <label class="field" for="media-id"><span id="media-id-label">Media / provider ID</span><input id="media-id" name="id" required pattern="(?:tt[0-9]+|[0-9]+)" placeholder="IMDb, TMDB, or provider-specific ID" value="${escapeHtml(initialId)}"></label>
        <label class="field episode-field" for="season"${selectedType === 'tv' ? '' : ' hidden'}>Season<input id="season" type="number" min="1" step="1" value="${escapeHtml(initialSeason)}"></label>
        <label class="field episode-field" for="episode"${selectedType === 'tv' ? '' : ' hidden'}>Episode<input id="episode" type="number" min="1" step="1" value="${escapeHtml(initialEpisode)}"></label>
        <button type="submit">Play</button>
      </form>
    </header>` : ''}
    <div id="video-container"${showForm ? '' : ' class="overlay-chrome"'} hidden>
      <div id="player-header"${showForm ? '' : ' class="embedded"'}><div id="now-playing" hidden></div><div id="status-area"><span id="status" role="status"></span><span id="skip-status" role="status"></span><button id="retry" type="button" hidden>Retry</button></div></div>
      <div id="video-stage">
      <video id="video" playsinline hidden></video>
      <div id="subtitle-overlay" aria-live="off" hidden><div id="subtitle-top" class="subtitle-region"></div><div id="subtitle-middle" class="subtitle-region"></div><div id="subtitle-bottom" class="subtitle-region"></div></div>
      <iframe id="provider-frame" title="Provider player" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" hidden></iframe>
      <button id="start-playback" type="button" title="Play" aria-label="Play" hidden><span class="play-icon" aria-hidden="true"></span><span class="visually-hidden">Play</span></button>
      <div id="video-loading" role="status" aria-label="Loading video" hidden></div>
      <div id="gesture-indicator" aria-live="polite" hidden></div>
      <div id="skip-actions"><button id="skip-recap" type="button" hidden>Skip recap</button><button id="skip-intro" type="button" hidden>Skip intro</button><button id="skip-preview" type="button" hidden>Skip preview</button><span id="autoplay-status" role="status" hidden></span><button id="autoplay-cancel" type="button" hidden>Cancel</button><button id="watch-credits" type="button" hidden>Watch credits</button><button id="next-episode" type="button" hidden>Next episode</button></div>
      <section id="source-settings" class="settings-panel" role="dialog" aria-label="Provider and source" hidden>
        <div class="settings-heading"><h2>Provider &amp; source</h2><button id="source-settings-close" class="settings-close" type="button" title="Close" aria-label="Close provider and source settings">&times;</button></div>
        <label for="provider">Provider<select id="provider" disabled>${providerOptions}</select></label><label id="source-field" for="source">Source<select id="source" disabled><option value="">Auto</option></select></label>
        <p id="provider-note" class="settings-note" hidden>Source and quality are managed in the provider player.</p>
      </section>
      <section id="language-settings" class="settings-panel" role="dialog" aria-label="Language and subtitles" hidden>
        <div class="settings-heading"><h2>Language &amp; subtitles</h2><button id="language-settings-close" class="settings-close" type="button" title="Close" aria-label="Close language and subtitle settings">&times;</button></div>
        <label for="playback-language"${languageSelectable ? '' : ' hidden'}>Language<select id="playback-language"${providerLanguages.length < 2 ? ' disabled' : ''}>${languageOptions}</select></label><label for="subtitles">Subtitles<select id="subtitles" disabled><option value="">Off</option></select></label><label id="audio-track-field" for="audio-track" hidden>Audio track<select id="audio-track"></select></label>
        <div id="subtitle-style-fields"><div class="settings-row"><label for="subtitle-size">Subtitle size<select id="subtitle-size"><option value="75">Small</option><option value="100" selected>Normal</option><option value="150">Large</option><option value="200">Extra large</option></select></label><label for="subtitle-background">Background<select id="subtitle-background"><option value="0">None</option><option value="0.5">Translucent</option><option value="0.8" selected>Dark</option><option value="1">Opaque</option></select></label></div>
        <label for="subtitle-position">Subtitle position<select id="subtitle-position"><option value="bottom" selected>Bottom</option><option value="raised">Raised</option></select></label></div>
        <div class="subtitle-delay"><span>Subtitle timing</span><div class="subtitle-delay-controls"><button id="subtitle-delay-decrease" type="button" aria-label="Decrease subtitle timing by half a second">-0.5 s</button><output id="subtitle-delay-value" aria-live="polite">0 s</output><button id="subtitle-delay-increase" type="button" aria-label="Increase subtitle timing by half a second">+0.5 s</button></div></div>
        <p id="subtitle-delay-note" class="settings-note" hidden></p>
        <div id="audio-delay-field" class="subtitle-delay"><span>Audio delay</span><div class="subtitle-delay-controls"><button id="audio-delay-decrease" type="button" aria-label="Decrease audio delay by 50 milliseconds">-50 ms</button><output id="audio-delay-value" aria-live="polite">0 ms</output><button id="audio-delay-increase" type="button" aria-label="Increase audio delay by 50 milliseconds">+50 ms</button></div></div>
        <p id="audio-delay-note" class="settings-note">Use when the sound plays ahead of the picture. Browsers can only hold the sound back, not bring it forward.</p>
        <p id="language-note" class="settings-note" hidden>Language and subtitle preferences depend on provider support.</p>
      </section>
      <section id="quality-settings" class="settings-panel" role="dialog" aria-label="Quality" hidden>
        <div class="settings-heading"><h2>Quality</h2><button id="quality-settings-close" class="settings-close" type="button" title="Close" aria-label="Close quality settings">&times;</button></div>
        <label for="quality">Quality<select id="quality" disabled><option value="-1">Auto</option></select></label>
        <label for="picture-fit">Picture<select id="picture-fit"><option value="contain" selected>Fit</option><option value="cover">Fill (crop)</option><option value="fill">Stretch</option></select></label>
      </section>
      <section id="speed-settings" class="settings-panel" role="dialog" aria-label="Playback speed and sleep timer" hidden>
        <div class="settings-heading"><h2>Playback</h2><button id="speed-settings-close" class="settings-close" type="button" title="Close" aria-label="Close playback settings">&times;</button></div>
        <label for="playback-speed">Speed<select id="playback-speed"><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>Normal</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="1.75">1.75×</option><option value="2">2×</option></select></label>
        <label for="sleep-timer">Sleep timer<select id="sleep-timer"><option value="" selected>Off</option><option value="episode">End of this video</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">60 minutes</option><option value="90">90 minutes</option></select></label>
        <p id="sleep-status" class="settings-note" hidden></p>
        <div id="playback-tools" class="subtitle-delay"><span>Frame</span><div class="subtitle-delay-controls"><button id="frame-back" type="button" title="Previous frame (,)" aria-label="Previous frame">&#9664; Frame</button><button id="frame-forward" type="button" title="Next frame (.)" aria-label="Next frame">Frame &#9654;</button></div></div>
        <div id="moment-tools" class="subtitle-delay"><span>This moment</span><div class="subtitle-delay-controls"><button id="screenshot-button" type="button" title="Save a screenshot of the current frame">Screenshot</button><button id="share-moment" type="button" title="Copy a link that opens the video at this moment" hidden>Share</button></div></div>
      </section>
      </div>
      <div id="control-bar" data-inactive="false" hidden>
        <div id="seek-wrap" hidden><div id="seek-track"><div id="seek-buffered"></div><div id="seek-markers"></div><div id="seek-played"></div></div><input id="seek-bar" type="range" min="0" max="0" step="any" value="0" aria-label="Seek"><div id="seek-preview" aria-hidden="true" hidden><canvas id="seek-thumbnail" width="160" height="90" hidden></canvas><span id="seek-preview-time">0:00</span></div></div>
        <div class="control-row">
          <div id="playback-controls" class="control-group" hidden>
            <button id="play-pause" type="button" title="Pause (Space)" aria-label="Pause"><span id="play-icon" class="control-icon" aria-hidden="true" hidden><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span><span id="pause-icon" class="control-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg></span></button>
            <button id="seek-back" type="button" title="Back 10 seconds (Left arrow)" aria-label="Back 10 seconds"><span class="toolbar-icon" aria-hidden="true">&#8634;</span><span>10</span></button>
            <button id="seek-forward" type="button" title="Forward 10 seconds (Right arrow)" aria-label="Forward 10 seconds"><span>10</span><span class="toolbar-icon" aria-hidden="true">&#8635;</span></button>
            <button id="mute-toggle" type="button" title="Mute" aria-label="Mute"><span id="volume-on-icon" class="control-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z"/></svg></span><span id="volume-off-icon" class="control-icon" aria-hidden="true" hidden><svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm12.6.4 1.4-1.4 2.5 2.6L22 8l1.4 1.4-2.5 2.6 2.5 2.6L22 16l-2.5-2.6L17 16l-1.4-1.4 2.5-2.6z"/></svg></span></button>
            <input id="volume" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume">
            <button id="time-display" type="button" title="Show remaining time" aria-label="Elapsed time; activate to show remaining time">0:00 / 0:00</button>
          </div>
          <div id="settings-toolbar" class="control-group" hidden>
            <button id="toolbar-next" type="button" title="Next episode" aria-label="Next episode" hidden><span class="toolbar-icon" aria-hidden="true">&#9197;&#65038;</span><span id="toolbar-next-label" class="toolbar-label">Next episode</span></button>
            <button id="source-settings-toggle" type="button" title="Provider &amp; source" aria-label="Provider and source" aria-controls="source-settings" aria-expanded="false"><span class="toolbar-icon" aria-hidden="true">&#8644;</span><span class="settings-label">Provider &amp; source</span></button>
            <button id="language-settings-toggle" type="button" title="Language &amp; subtitles" aria-label="Language and subtitles" aria-controls="language-settings" aria-expanded="false"><span class="badge-icon" aria-hidden="true">CC</span><span class="settings-label">Language &amp; subtitles</span></button>
            <button id="quality-settings-toggle" type="button" title="Quality" aria-label="Quality" aria-controls="quality-settings" aria-expanded="false"><span class="badge-icon" aria-hidden="true">HD</span><span class="settings-label">Quality</span></button>
            <button id="speed-settings-toggle" type="button" title="Playback speed" aria-label="Playback speed" aria-controls="speed-settings" aria-expanded="false" hidden><span id="speed-label">1×</span></button>
            <button id="cast-toggle" type="button" title="Cast to a device" aria-label="Cast to a device" hidden><span class="control-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M21 3H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.97 0 9 4.03 9 9h2c0-6.08-4.93-11-11-11z"/></svg></span></button>
            <button id="pip-toggle" type="button" title="Picture-in-picture" aria-label="Picture-in-picture" aria-pressed="false" hidden><span class="control-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M19 11h-8v6h8v-6zm4 8V5c0-1.1-.9-2-2-2H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z"/></svg></span></button>
            <button id="fullscreen-toggle" type="button" title="Fullscreen (F)" aria-label="Enter fullscreen" aria-pressed="false" hidden><span id="fullscreen-enter-icon" class="control-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg></span><span id="fullscreen-exit-icon" class="control-icon" aria-hidden="true" hidden><svg viewBox="0 0 24 24"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg></span></button>
          </div>
        </div>
      </div>
    </div>
  </main>
  <script src="https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js"></script>
  <script>
    const video = document.getElementById('video');
    const videoContainer = document.getElementById('video-container');
    const fullscreenToggle = document.getElementById('fullscreen-toggle');
    const startPlaybackButton = document.getElementById('start-playback');
    const videoLoading = document.getElementById('video-loading');
    const skipIntro = document.getElementById('skip-intro');
    const nextEpisode = document.getElementById('next-episode');
    const skipStatus = document.getElementById('skip-status');
    const status = document.getElementById('status');
    const retry = document.getElementById('retry');
    const quality = document.getElementById('quality');
    const subtitles = document.getElementById('subtitles');
    const providerSelect = document.getElementById('provider');
    const playbackLanguage = document.getElementById('playback-language');
    const sourceField = document.getElementById('source-field');
    const sourceSelect = document.getElementById('source');
    const form = document.getElementById('media-form');
    const providerInput = document.getElementById('media-provider');
    const typeInput = document.getElementById('media-type');
    const languageInput = document.getElementById('audio-language');
    const LANGUAGE_NAMES = ${JSON.stringify(LANGUAGE_NAMES)};
    const PROVIDER_LANGUAGES = ${JSON.stringify(providerLanguageMap).replace(/</g, '\\u003c')};
    const NON_SELECTABLE = ${JSON.stringify(providers.filter((p) => p.languageSelectable === false).map((p) => p.id)).replace(/</g, '\\u003c')};
    const subtitlePreferenceInput = document.getElementById('subtitle-preference');
    const idInput = document.getElementById('media-id');
    const idLabel = document.getElementById('media-id-label');
    const seasonInput = document.getElementById('season');
    const episodeInput = document.getElementById('episode');
    const episodeFields = document.querySelectorAll('.episode-field');
    const nowPlaying = document.getElementById('now-playing');
    const providerFrame = document.getElementById('provider-frame');
    const controlBar = document.getElementById('control-bar');
    const settingsToolbar = document.getElementById('settings-toolbar');
    const playbackControls = document.getElementById('playback-controls');
    const seekBar = document.getElementById('seek-bar');
    const playPause = document.getElementById('play-pause');
    const playIcon = document.getElementById('play-icon');
    const pauseIcon = document.getElementById('pause-icon');
    const muteToggle = document.getElementById('mute-toggle');
    const volumeOnIcon = document.getElementById('volume-on-icon');
    const volumeOffIcon = document.getElementById('volume-off-icon');
    const volumeSlider = document.getElementById('volume');
    const timeDisplay = document.getElementById('time-display');
    const seekBack = document.getElementById('seek-back');
    const seekForward = document.getElementById('seek-forward');
    const toolbarNext = document.getElementById('toolbar-next');
    const toolbarNextLabel = document.getElementById('toolbar-next-label');
    const settingsPanels = ['source', 'language', 'quality', 'speed'].map((name) => ({
      toggle: document.getElementById(name + '-settings-toggle'),
      panel: document.getElementById(name + '-settings'),
      close: document.getElementById(name + '-settings-close'),
    }));
    const [, , qualitySettings, speedSettings] = settingsPanels;
    const playbackSpeed = document.getElementById('playback-speed');
    const speedLabel = document.getElementById('speed-label');
    const pipToggle = document.getElementById('pip-toggle');
    const castToggle = document.getElementById('cast-toggle');
    const seekWrap = document.getElementById('seek-wrap');
    const seekBuffered = document.getElementById('seek-buffered');
    const seekPlayed = document.getElementById('seek-played');
    const seekMarkers = document.getElementById('seek-markers');
    const seekPreview = document.getElementById('seek-preview');
    const skipRecap = document.getElementById('skip-recap');
    const autoplayStatus = document.getElementById('autoplay-status');
    const autoplayCancel = document.getElementById('autoplay-cancel');
    const audioTrackField = document.getElementById('audio-track-field');
    const audioTrackSelect = document.getElementById('audio-track');
    const subtitleSize = document.getElementById('subtitle-size');
    const subtitleBackground = document.getElementById('subtitle-background');
    const subtitlePosition = document.getElementById('subtitle-position');
    const cueStyle = document.getElementById('cue-style');
    const subtitleOverlay = document.getElementById('subtitle-overlay');
    const skipPreview = document.getElementById('skip-preview');
    const watchCredits = document.getElementById('watch-credits');
    const audioDelayField = document.getElementById('audio-delay-field');
    const audioDelayNote = document.getElementById('audio-delay-note');
    const audioDelayValue = document.getElementById('audio-delay-value');
    const audioDelayDecrease = document.getElementById('audio-delay-decrease');
    const audioDelayIncrease = document.getElementById('audio-delay-increase');
    const playbackTools = document.getElementById('playback-tools');
    const momentTools = document.getElementById('moment-tools');
    const frameBack = document.getElementById('frame-back');
    const frameForward = document.getElementById('frame-forward');
    const screenshotButton = document.getElementById('screenshot-button');
    const shareMoment = document.getElementById('share-moment');
    const subtitleRegions = { top: document.getElementById('subtitle-top'), middle: document.getElementById('subtitle-middle'), bottom: document.getElementById('subtitle-bottom') };
    const videoStage = document.getElementById('video-stage');
    const seekPreviewTime = document.getElementById('seek-preview-time');
    const seekThumbnail = document.getElementById('seek-thumbnail');
    const gestureIndicator = document.getElementById('gesture-indicator');
    const pictureFit = document.getElementById('picture-fit');
    const sleepTimerSelect = document.getElementById('sleep-timer');
    const sleepStatus = document.getElementById('sleep-status');
    // Viewer preferences (volume, subtitle look, time format) persist per browser; storage may be unavailable.
    const preferenceStore = (() => { try { return window.localStorage || null; } catch (_) { return null; } })();
    function readPreference(key) {
      try { return preferenceStore?.getItem('popcorn.player.' + key) ?? null; } catch (_) { return null; }
    }
    function writePreference(key, value) {
      try { preferenceStore?.setItem('popcorn.player.' + key, String(value)); } catch (_) { /* storage full or blocked */ }
    }
    function setStyle(element, property, value) {
      if (element?.style) element.style[property] = value;
    }
    const providerNote = document.getElementById('provider-note');
    const languageNote = document.getElementById('language-note');
    const subtitleDelayDecrease = document.getElementById('subtitle-delay-decrease');
    const subtitleDelayIncrease = document.getElementById('subtitle-delay-increase');
    const subtitleDelayValue = document.getElementById('subtitle-delay-value');
    const subtitleDelayNote = document.getElementById('subtitle-delay-note');
    const embedUrl = ${JSON.stringify(embedUrl).replace(/</g, '\\u003c')};
    const overlayChrome = ${showForm ? 'false' : 'true'};
    const initialMedia = ${JSON.stringify(playbackMedia)};
    const playbackSession = ${JSON.stringify(session).replace(/</g, '\\u003c')};
    const resumeQuery = new URLSearchParams(window.location.search);
    const requestedSubtitleDelay = Number(resumeQuery.get('resumeSubtitleDelay') || 0);
    let subtitleDelaySeconds = Number.isFinite(requestedSubtitleDelay) ? requestedSubtitleDelay : 0;
    function authenticatedUrl(path) {
      return playbackSession ? path + (path.includes('?') ? '&' : '?') + 'session=' + encodeURIComponent(playbackSession) : path;
    }
    let openSettings = null;
    function showSettings(entry, open) {
      for (const other of settingsPanels) {
        if (other === entry || other.panel.hidden) continue;
        other.panel.hidden = true;
        other.toggle.ariaExpanded = 'false';
      }
      entry.panel.hidden = !open;
      entry.toggle.ariaExpanded = String(open);
      openSettings = open ? entry : null;
      if (open) entry.close.focus?.();
      else entry.toggle.focus?.();
      showFullscreenControl();
    }
    for (const entry of settingsPanels) {
      entry.toggle.addEventListener('click', () => showSettings(entry, entry.panel.hidden));
      entry.close.addEventListener('click', () => showSettings(entry, false));
    }
    const subtitleTracksWithDelay = new WeakSet();
    function updateSubtitleDelayDisplay() {
      const delay = Math.round(subtitleDelaySeconds * 100) / 100;
      subtitleDelayValue.textContent = (delay > 0 ? '+' : '') + delay + ' s';
    }
    function shiftSubtitleCueTimes(track, seconds) {
      if (!track.cues) return;
      for (const cue of track.cues) {
        const start = Math.max(0, cue.startTime + seconds);
        const end = Math.max(start, cue.endTime + seconds);
        if (seconds >= 0) {
          cue.endTime = end;
          cue.startTime = start;
        } else {
          cue.startTime = start;
          cue.endTime = end;
        }
      }
    }
    function shiftSubtitleCues(track, seconds) {
      if (!track || subtitleTracksWithDelay.has(track) || !track.cues) return;
      shiftSubtitleCueTimes(track, seconds);
      subtitleTracksWithDelay.add(track);
    }
    function adjustSubtitleDelay(seconds) {
      subtitleDelaySeconds += seconds;
      updateSubtitleDelayDisplay();
      if (video.textTracks) {
        for (const track of video.textTracks) {
          if (subtitleTracksWithDelay.has(track)) {
            shiftSubtitleCueTimes(track, seconds);
          } else {
            shiftSubtitleCues(track, subtitleDelaySeconds);
          }
        }
      }
      reportSession('subtitle-delay');
    }
    updateSubtitleDelayDisplay();
    subtitleDelayDecrease.addEventListener('click', () => adjustSubtitleDelay(-0.5));
    subtitleDelayIncrease.addEventListener('click', () => adjustSubtitleDelay(0.5));
    if (embedUrl) {
      subtitleDelayDecrease.disabled = true;
      subtitleDelayIncrease.disabled = true;
      subtitleDelayNote.textContent = 'Subtitle timing is controlled by the provider player.';
      subtitleDelayNote.hidden = false;
    }
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && openSettings) {
        showSettings(openSettings, false);
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey || openSettings) return;
      // Leave keys to form controls (including the seek and volume sliders) and focused buttons.
      const target = event.target;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target?.tagName) || target?.isContentEditable) return;
      if (playbackControls.hidden) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const action = {
        ' ': togglePlayback,
        k: togglePlayback,
        f: toggleFullscreen,
        m: toggleMute,
        z: cyclePictureFit,
        ArrowUp: () => changeVolume(0.05),
        ArrowDown: () => changeVolume(-0.05),
        ArrowLeft: () => seekBy(-SEEK_STEP_SECONDS),
        j: () => seekBy(-SEEK_STEP_SECONDS),
        ArrowRight: () => seekBy(SEEK_STEP_SECONDS),
        l: () => seekBy(SEEK_STEP_SECONDS),
        '<': () => stepPlaybackSpeed(-1),
        '>': () => stepPlaybackSpeed(1),
        ',': () => stepFrame(-1),
        '.': () => stepFrame(1),
      }[key] || (/^[0-9]$/.test(key) ? () => seekToFraction(Number(key) / 10) : null);
      if (!action || (key === ' ' && target?.tagName === 'BUTTON')) return;
      event.preventDefault?.();
      action();
      showFullscreenControl();
    });
    function seekToFraction(fraction) {
      if (!canSeek() || !Number.isFinite(video.duration) || video.duration <= 0) return;
      video.currentTime = video.duration * fraction;
      updateSkipActions();
    }
    function setPlaybackSpeed(rate) {
      video.defaultPlaybackRate = rate;
      video.playbackRate = rate;
      updatePlaybackSpeed();
    }
    function updatePlaybackSpeed() {
      const rate = Number(video.playbackRate) || 1;
      const sleeping = sleepAtEnd || sleepDeadline > 0;
      playbackSpeed.value = String(rate);
      speedLabel.textContent = rate + '×' + (sleeping ? ' ☾' : '');
      speedSettings.toggle.title = 'Playback speed: ' + (rate === 1 ? 'Normal' : rate + '×') + (sleeping ? ' · sleep timer on' : '');
    }
    function stepPlaybackSpeed(direction) {
      const rates = Array.from(playbackSpeed.options, (option) => Number(option.value));
      const current = rates.indexOf(Number(video.playbackRate) || 1);
      const next = rates[Math.min(rates.length - 1, Math.max(0, (current === -1 ? rates.indexOf(1) : current) + direction))];
      if (next != null) setPlaybackSpeed(next);
    }
    playbackSpeed.addEventListener('change', () => setPlaybackSpeed(Number(playbackSpeed.value)));
    video.addEventListener('ratechange', updatePlaybackSpeed);
    let hls;
    let activeManifestUrl = '';
    let subtitleTrack;
    let selectedMedia;
    let requestGeneration = 0;
    let mediaRecoveryAttempted = false;
    const requestedPosition = Number(resumeQuery.get('resume') || 0);
    let resumePosition = Number.isFinite(requestedPosition) ? Math.max(0, requestedPosition) : 0;
    let preferredSource = resumeQuery.get('resumeSource') || '';
    let preferredSubtitles = resumeQuery.get('resumeSubtitles');
    let activeSource = '';
    let activeSubtitles = preferredSubtitles;
    let restoringPosition = false;
    let hasUserStartedPlayback = false;
    let fullscreenHideTimer;
    let lastProgressAt = 0;
    let skipTimestamps = { intro: [], recap: [], credits: [], preview: [] };
    let timestampGeneration = 0;
    let timestampMedia = null;
    let timestampDuration = 0;
    let introEnd = null;
    const nextSeason = resumeQuery.get('nextSeason');
    const nextNumber = resumeQuery.get('nextEpisode');
    function parseSegments(values) {
      if (values == null) return [];
      if (!Array.isArray(values)) throw new Error('Invalid IntroDB segments');
      // IntroDB returns placeholder/degenerate segments (e.g. start_ms == end_ms == 0);
      // drop them individually so one bad entry doesn't disable every skip control.
      return values.flatMap((segment) => {
        const start = segment?.start_ms;
        const end = segment?.end_ms;
        if ((start != null && (!Number.isFinite(start) || start < 0)) ||
            (end != null && (!Number.isFinite(end) || end < 0)) ||
            (start == null && end == null) || (end != null && end <= (start ?? 0))) {
          return [];
        }
        return [{ start: (start ?? 0) / 1000, end: end == null ? null : end / 1000 }];
      });
    }
    const SEEK_STEP_SECONDS = 10;
    function canSeek() {
      return !embedUrl && !video.hidden && hasUserStartedPlayback && Number.isFinite(video.currentTime);
    }
    function seekBy(seconds) {
      if (!canSeek()) return;
      const end = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
      video.currentTime = Math.min(end, Math.max(0, video.currentTime + seconds));
      updateSkipActions();
      showFullscreenControl();
    }
    seekBack.addEventListener('click', () => seekBy(-SEEK_STEP_SECONDS));
    seekForward.addEventListener('click', () => seekBy(SEEK_STEP_SECONDS));
    function formatTime(seconds) {
      const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor(total / 60) % 60;
      const secs = String(total % 60).padStart(2, '0');
      return hours ? hours + ':' + String(minutes).padStart(2, '0') + ':' + secs : minutes + ':' + secs;
    }
    let scrubbing = false;
    let showRemainingTime = readPreference('remainingTime') === '1';
    function videoDuration() {
      return Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    }
    function percentOf(seconds, duration) {
      return duration ? Math.min(100, Math.max(0, seconds / duration * 100)) : 0;
    }
    function updateTimeDisplay(position) {
      if (position === undefined) {
        if (scrubbing) return;
        position = video.currentTime;
      }
      const duration = videoDuration();
      const elapsed = Number.isFinite(position) ? position : 0;
      timeDisplay.textContent = (showRemainingTime && duration ? '-' + formatTime(duration - elapsed) : formatTime(elapsed)) + ' / ' + formatTime(duration);
      setStyle(seekPlayed, 'width', percentOf(elapsed, duration) + '%');
      updateBuffered();
      if (scrubbing) return;
      seekBar.max = String(duration);
      seekBar.value = String(elapsed);
    }
    function updateTimeToggleLabel() {
      timeDisplay.title = showRemainingTime ? 'Show elapsed time' : 'Show remaining time';
      timeDisplay.ariaLabel = (showRemainingTime ? 'Remaining time' : 'Elapsed time') + '; activate to ' + timeDisplay.title.toLowerCase();
    }
    timeDisplay.addEventListener('click', () => {
      showRemainingTime = !showRemainingTime;
      writePreference('remainingTime', showRemainingTime ? '1' : '0');
      updateTimeToggleLabel();
      updateTimeDisplay();
    });
    updateTimeToggleLabel();
    function updateBuffered() {
      const duration = videoDuration();
      const ranges = video.buffered;
      let end = 0;
      if (duration && ranges?.length) {
        for (let index = 0; index < ranges.length; index++) {
          if (ranges.start(index) <= video.currentTime + 0.5 && ranges.end(index) >= video.currentTime) end = ranges.end(index);
        }
      }
      setStyle(seekBuffered, 'width', percentOf(end, duration) + '%');
    }
    video.addEventListener('progress', updateBuffered);
    function updateSeekMarkers() {
      const duration = videoDuration();
      const segments = duration ? [...skipTimestamps.recap, ...skipTimestamps.intro, ...skipTimestamps.credits, ...skipTimestamps.preview] : [];
      const stops = segments
        .filter((segment) => segment.start < duration)
        .sort((a, b) => a.start - b.start)
        .map((segment) => {
          const from = percentOf(segment.start, duration);
          const to = percentOf(segment.end ?? duration, duration);
          return 'transparent ' + from + '%, #f5c518b3 ' + from + '%, #f5c518b3 ' + to + '%, transparent ' + to + '%';
        });
      setStyle(seekMarkers, 'background', stops.length ? 'linear-gradient(to right, ' + stops.join(', ') + ')' : 'none');
    }
    // Seek thumbnails come from a hidden, muted copy of the stream at its lowest
    // quality: it seeks to the hovered time and the decoded frame is drawn to a canvas.
    let previewVideo = null;
    let previewHls = null;
    let previewSource = '';
    let previewTarget = null;
    let previewSeeking = false;
    function currentPreviewSource() {
      return hls ? activeManifestUrl : (video.currentSrc || '');
    }
    function destroyThumbnailPreview() {
      previewHls?.destroy();
      previewHls = null;
      if (previewVideo) {
        previewVideo.removeAttribute('src');
        previewVideo.load?.();
      }
      previewVideo = null;
      previewSource = '';
      previewSeeking = false;
      seekThumbnail.hidden = true;
    }
    function ensureThumbnailPreview() {
      const source = currentPreviewSource();
      if (!source || embedUrl || typeof document.createElement !== 'function') return null;
      if (previewVideo && previewSource === source) return previewVideo;
      destroyThumbnailPreview();
      const element = document.createElement('video');
      element.muted = true;
      element.preload = 'auto';
      element.playsInline = true;
      element.addEventListener('seeked', drawThumbnail);
      element.addEventListener('loadeddata', () => requestThumbnail(previewTarget));
      if (hls && window.Hls && Hls.isSupported()) {
        previewHls = new Hls({ startLevel: 0, maxBufferLength: 2, maxMaxBufferLength: 4, capLevelToPlayerSize: false });
        previewHls.on(Hls.Events.MANIFEST_PARSED, () => {
          const levels = previewHls.levels.map((level, index) => ({ height: level.height || Infinity, index }));
          const lowest = levels.sort((a, b) => a.height - b.height)[0];
          if (lowest) previewHls.currentLevel = lowest.index;
        });
        previewHls.loadSource(source);
        previewHls.attachMedia(element);
      } else {
        element.src = source;
      }
      previewVideo = element;
      previewSource = source;
      return element;
    }
    function requestThumbnail(seconds) {
      previewTarget = seconds;
      const element = ensureThumbnailPreview();
      if (!element || seconds == null || previewSeeking || element.readyState < 1) return;
      previewSeeking = true;
      element.currentTime = seconds;
    }
    function drawThumbnail() {
      previewSeeking = false;
      const element = previewVideo;
      if (!element) return;
      try {
        seekThumbnail.getContext('2d').drawImage(element, 0, 0, seekThumbnail.width, seekThumbnail.height);
        seekThumbnail.hidden = false;
      } catch (_) {
        seekThumbnail.hidden = true;
      }
      // The pointer may have moved on while this frame was decoding.
      if (previewTarget != null && Math.abs(previewTarget - element.currentTime) > 1) requestThumbnail(previewTarget);
    }
    seekWrap.addEventListener('pointermove', (event) => {
      const duration = videoDuration();
      const rect = seekWrap.getBoundingClientRect?.();
      if (!duration || !rect?.width) return;
      // Matches the 7px inset of the track (half the thumb width).
      const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left - 7) / (rect.width - 14)));
      seekPreviewTime.textContent = formatTime(fraction * duration);
      // Half the preview width (160px thumbnail plus padding) keeps it inside the bar.
      setStyle(seekPreview, 'left', Math.min(rect.width - 83, Math.max(83, 7 + fraction * (rect.width - 14))) + 'px');
      seekPreview.hidden = false;
      requestThumbnail(fraction * duration);
    });
    seekWrap.addEventListener('pointerleave', () => {
      seekPreview.hidden = true;
      previewTarget = null;
    });
    seekBar.addEventListener('input', () => {
      scrubbing = true;
      updateTimeDisplay(Number(seekBar.value));
      showFullscreenControl();
    });
    seekBar.addEventListener('change', () => {
      scrubbing = false;
      if (canSeek()) video.currentTime = Number(seekBar.value);
      updateTimeDisplay();
      updateSkipActions();
    });
    function updatePlayPause() {
      const paused = video.paused || video.ended;
      playIcon.hidden = !paused;
      pauseIcon.hidden = paused;
      playPause.ariaLabel = paused ? 'Play' : 'Pause';
      playPause.title = playPause.ariaLabel + ' (Space)';
    }
    for (const event of ['play', 'playing', 'pause', 'ended', 'emptied']) video.addEventListener(event, updatePlayPause);
    function togglePlayback() {
      if (video.paused || video.ended) {
        Promise.resolve(video.play()).catch((error) => { status.textContent = 'Could not start playback: ' + error.message; });
      } else {
        video.pause();
      }
      showFullscreenControl();
    }
    playPause.addEventListener('click', togglePlayback);
    // Only the last audible volume is remembered; every video starts unmuted at that level.
    const savedVolume = Number(readPreference('volume'));
    if (readPreference('volume') != null && Number.isFinite(savedVolume) && savedVolume > 0) video.volume = Math.min(1, savedVolume);
    function updateVolume() {
      const muted = video.muted || video.volume === 0;
      volumeOnIcon.hidden = muted;
      volumeOffIcon.hidden = !muted;
      muteToggle.ariaLabel = muted ? 'Unmute' : 'Mute';
      muteToggle.title = muteToggle.ariaLabel;
      volumeSlider.value = String(muted ? 0 : video.volume ?? 1);
    }
    video.addEventListener('volumechange', () => {
      if (Number.isFinite(video.volume) && video.volume > 0) writePreference('volume', video.volume);
      updateVolume();
    });
    function toggleMute() {
      video.muted = !video.muted;
      if (!video.muted && video.volume === 0) video.volume = 1;
      updateVolume();
    }
    function changeVolume(delta) {
      const volume = Math.round(Math.min(1, Math.max(0, (video.muted ? 0 : video.volume ?? 1) + delta)) * 100) / 100;
      video.volume = volume;
      video.muted = volume === 0;
      updateVolume();
    }
    muteToggle.addEventListener('click', toggleMute);
    volumeSlider.addEventListener('input', () => {
      video.volume = Number(volumeSlider.value);
      video.muted = video.volume === 0;
      updateVolume();
    });
    updatePlayPause();
    updateVolume();
    // Subtitles are rendered in our own overlay instead of natively: browsers position
    // native cues at the very bottom of the video box (under the fullscreen control bar,
    // and Chrome ignores lineAlign for multi-line cues). Text tracks stay in "hidden" mode,
    // which keeps cue timing and cuechange events, and the active cues are drawn here.
    const SUBTITLE_FONT_RATIO = 0.045;
    const SUBTITLE_MIN_FONT_PX = 14;
    const overlayTracks = new WeakSet();
    function adoptTrack(track) {
      if (!track || overlayTracks.has(track)) return;
      overlayTracks.add(track);
      track.addEventListener?.('cuechange', renderSubtitles);
    }
    function syncSubtitleTracks() {
      for (const track of video.textTracks || []) {
        if (track.mode !== 'showing') continue;
        adoptTrack(track);
        track.mode = 'hidden';
      }
      renderSubtitles();
    }
    video.textTracks?.addEventListener?.('addtrack', syncSubtitleTracks);
    video.textTracks?.addEventListener?.('change', syncSubtitleTracks);
    function subtitleLine(parsed) {
      const line = document.createElement('div');
      line.className = 'subtitle-line';
      if (parsed.horizontal !== 'center') line.dataset.align = parsed.horizontal;
      for (const segment of parsed.segments) {
        const span = document.createElement('span');
        span.textContent = segment.text;
        if (segment.italic) setStyle(span, 'fontStyle', 'italic');
        if (segment.bold) setStyle(span, 'fontWeight', '700');
        const decoration = [segment.underline && 'underline', segment.strike && 'line-through'].filter(Boolean).join(' ');
        if (decoration) setStyle(span, 'textDecoration', decoration);
        if (segment.color) setStyle(span, 'color', segment.color);
        line.appendChild(span);
      }
      return line;
    }
    // Subtitle text may mix WebVTT/SRT tags (<i>, <font color>, <c.yellow>) with ASS/SSA override
    // blocks such as {\\an8} or {\\i1}. Supported: \\an / legacy \\a positions (numeric keypad grid),
    // \\i \\b \\u \\s, \\c / \\1c colours, \\r resets and the \\N, \\n, \\h escapes. Effects the overlay
    // cannot reproduce (\\pos, \\move, \\frz, \\fad, \\blur, fonts, borders...) are dropped instead of shown.
    const SUBTITLE_CLASS_COLORS = { white: '#fff', lime: '#0f0', cyan: '#0ff', red: '#f00', yellow: '#ff0', magenta: '#f0f', blue: '#00f', black: '#000' };
    const SSA_LEGACY_ALIGNMENT = { 1: 1, 2: 2, 3: 3, 5: 7, 6: 8, 7: 9, 9: 4, 10: 5, 11: 6 };
    const SUBTITLE_STYLE_FLAGS = { i: 'italic', b: 'bold', u: 'underline', s: 'strike' };
    function assColor(value) {
      const match = /^&H([0-9a-f]{1,8})&?$/i.exec(value);
      if (!match) return null;
      // ASS colours are &HBBGGRR& (optionally with a leading alpha byte).
      const bgr = match[1].padStart(6, '0').slice(-6);
      return '#' + bgr.slice(4, 6) + bgr.slice(2, 4) + bgr.slice(0, 2);
    }
    function decodeSubtitleEntities(text) {
      const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\\u00a0', lrm: '\\u200e', rlm: '\\u200f' };
      return text.replace(/&(amp|lt|gt|quot|apos|nbsp|lrm|rlm);/g, (_, name) => entities[name]);
    }
    function parseSubtitleText(text) {
      const plain = { italic: false, bold: false, underline: false, strike: false, color: '' };
      let style = { ...plain };
      let alignment = null;
      const segments = [];
      const push = (value) => { if (value) segments.push({ ...style, text: value }); };
      for (const token of String(text ?? '').split(/(\\{[^}]*\\}|<\\/?[a-zA-Z][^>]*>|<\\d[^>]*>|\\\\[Nnh])/)) {
        if (!token) continue;
        if (token[0] === '{') {
          for (const [, tag, value] of token.matchAll(/\\\\(an|a|r|i|b|u|s|1?c)([^\\\\}]*)/g)) {
            if (tag === 'an') {
              if (/^[1-9]$/.test(value)) alignment ??= Number(value);
            } else if (tag === 'a') {
              if (SSA_LEGACY_ALIGNMENT[value]) alignment ??= SSA_LEGACY_ALIGNMENT[value];
            } else if (tag === 'r') {
              style = { ...plain };
            } else if (tag.endsWith('c')) {
              const color = assColor(value);
              if (color || value === '') style.color = color || '';
            } else if (/^\\d*$/.test(value)) {
              // \\b700-style weights count as bold; \\blur, \\bord, \\shad... carry letters and are ignored.
              style[SUBTITLE_STYLE_FLAGS[tag]] = value !== '' && value !== '0';
            }
          }
        } else if (token[0] === '<') {
          const tag = /^<(\\/?)([a-zA-Z]+)(?:\\.([a-zA-Z]+))?([^>]*)>$/.exec(token);
          if (!tag) continue;
          const closing = tag[1] === '/';
          const name = tag[2].toLowerCase();
          if (SUBTITLE_STYLE_FLAGS[name]) style[SUBTITLE_STYLE_FLAGS[name]] = !closing;
          else if (name === 'font') style.color = closing ? '' : (/color\\s*=\\s*["']?(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)/.exec(tag[4])?.[1] || style.color);
          else if (name === 'c') style.color = closing ? '' : (SUBTITLE_CLASS_COLORS[(tag[3] || '').toLowerCase()] || style.color);
        } else if (token.length === 2 && token[0] === '\\\\') {
          push(token[1] === 'h' ? '\\u00a0' : '\\n');
        } else {
          push(decodeSubtitleEntities(token));
        }
      }
      const position = alignment ?? 2;
      return {
        vertical: position >= 7 ? 'top' : position >= 4 ? 'middle' : 'bottom',
        horizontal: position % 3 === 1 ? 'left' : position % 3 === 0 ? 'right' : 'center',
        segments,
      };
    }
    function renderSubtitles() {
      const lines = { top: [], middle: [], bottom: [] };
      let count = 0;
      for (const track of video.textTracks || []) {
        if (!overlayTracks.has(track) || track.mode !== 'hidden') continue;
        for (const cue of track.activeCues || []) {
          const parsed = parseSubtitleText(cue.text);
          if (!parsed.segments.some((segment) => segment.text.trim())) continue;
          lines[parsed.vertical].push(subtitleLine(parsed));
          count++;
        }
      }
      for (const [region, element] of Object.entries(subtitleRegions)) element.replaceChildren(...lines[region]);
      subtitleOverlay.hidden = count === 0;
    }
    // While the overlaid (fullscreen or in-app) control bar is visible, subtitles sit just above it;
    // otherwise they follow the Bottom/Raised preference.
    function updateSubtitlePlacement() {
      const overBar = (overlayChrome || document.fullscreenElement === videoContainer) && !controlBar.hidden && controlBar.dataset.inactive !== 'true';
      const barHeight = overBar ? controlBar.getBoundingClientRect?.().height || 0 : 0;
      setStyle(subtitleRegions.bottom, 'bottom', overBar && barHeight ? Math.round(barHeight + 12) + 'px' : subtitlePosition.value === 'raised' ? '18%' : '6%');
    }
    // Size from the letterboxed picture height rather than the stage, which is much taller than the picture in portrait.
    function updateSubtitleSize() {
      const rect = videoStage.getBoundingClientRect?.();
      const height = rect?.height;
      if (!height) return;
      const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
      const pictureHeight = rect.width ? Math.min(height, rect.width / aspect) : height;
      const base = Math.max(pictureHeight * SUBTITLE_FONT_RATIO, SUBTITLE_MIN_FONT_PX);
      setStyle(subtitleOverlay, 'fontSize', Math.round(base * (Number(subtitleSize.value) || 100) / 100) + 'px');
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { updateSubtitleSize(); updateSubtitlePlacement(); }).observe(videoStage);
    else window.addEventListener('resize', () => { updateSubtitleSize(); updateSubtitlePlacement(); });
    video.addEventListener('loadedmetadata', updateSubtitleSize);
    function applySubtitleStyle() {
      const background = Number(subtitleBackground.value);
      const opacity = Number.isFinite(background) ? background : 0.8;
      cueStyle.textContent = '#subtitle-overlay .subtitle-line{background-color:rgba(0,0,0,' + opacity + ');' +
        (opacity < 0.5 ? 'text-shadow:0 0 4px #000,0 0 2px #000,0 1px 2px #000;' : '') + '}';
      updateSubtitleSize();
      updateSubtitlePlacement();
    }
    for (const [select, key, fallback] of [[subtitleSize, 'subtitleSize', '100'], [subtitleBackground, 'subtitleBackground', '0.8'], [subtitlePosition, 'subtitlePosition', 'bottom']]) {
      const saved = readPreference(key);
      select.value = saved ?? fallback;
      if (!select.value) select.value = fallback;
      select.addEventListener('change', () => {
        writePreference(key, select.value);
        applySubtitleStyle();
      });
    }
    applySubtitleStyle();
    const pictureFits = ['contain', 'cover', 'fill'];
    const pictureFitLabels = { contain: 'Fit', cover: 'Fill (crop)', fill: 'Stretch' };
    function setPictureFit(fit, { persist = true } = {}) {
      const value = pictureFits.includes(fit) ? fit : 'contain';
      pictureFit.value = value;
      setStyle(video, 'objectFit', value);
      if (persist) writePreference('pictureFit', value);
    }
    pictureFit.addEventListener('change', () => setPictureFit(pictureFit.value));
    setPictureFit(readPreference('pictureFit') || 'contain', { persist: false });
    let gestureHideTimer = null;
    function showGesture(text, side = '') {
      gestureIndicator.textContent = text;
      gestureIndicator.dataset.side = side;
      gestureIndicator.hidden = false;
      clearTimeout(gestureHideTimer);
      gestureHideTimer = setTimeout(() => { gestureIndicator.hidden = true; }, 700);
    }
    function cyclePictureFit() {
      setPictureFit(pictureFits[(pictureFits.indexOf(pictureFit.value) + 1) % pictureFits.length]);
      showGesture(pictureFitLabels[pictureFit.value]);
    }
    // Sleep timer: a wall-clock countdown (it keeps running while paused) or a stop at the end of the video.
    let sleepTimer = null;
    let sleepDeadline = 0;
    let sleepAtEnd = false;
    function setSleepTimer(value) {
      clearTimeout(sleepTimer);
      sleepTimer = null;
      sleepDeadline = 0;
      sleepAtEnd = value === 'episode';
      const minutes = Number(value);
      if (minutes > 0) {
        sleepDeadline = Date.now() + minutes * 60000;
        sleepTimer = setTimeout(sleepNow, minutes * 60000);
      }
      sleepTimerSelect.value = sleepAtEnd || minutes > 0 ? value : '';
      if (sleepAtEnd) stopAutoplay();
      updateSleepStatus();
    }
    function sleepNow() {
      setSleepTimer('');
      video.pause();
      if (document.fullscreenElement === videoContainer) Promise.resolve(document.exitFullscreen?.()).catch(() => {});
      status.textContent = 'Sleep timer: playback paused';
    }
    function updateSleepStatus() {
      const active = sleepAtEnd || sleepDeadline > 0;
      sleepStatus.hidden = !active;
      if (sleepAtEnd) sleepStatus.textContent = 'Playback pauses when this video ends; next-episode autoplay is off.';
      else if (sleepDeadline) sleepStatus.textContent = 'Playback pauses at ' + new Date(sleepDeadline).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.';
      updatePlaybackSpeed();
    }
    sleepTimerSelect.addEventListener('change', () => setSleepTimer(sleepTimerSelect.value));
    // Touch gestures: double-tap the left/right third to seek, the centre to toggle fullscreen;
    // swipe vertically on the right for volume or on the left for brightness, horizontally to seek.
    const DOUBLE_TAP_MS = 300;
    const SWIPE_THRESHOLD = 16;
    const SWIPE_SEEK_SECONDS = 120;
    let lastPointerType = 'mouse';
    let touchGesture = null;
    let lastTap = { time: 0, zone: '' };
    let brightness = 1;
    function setBrightness(value) {
      brightness = Math.round(Math.min(1.5, Math.max(0.3, value)) * 100) / 100;
      setStyle(video, 'filter', brightness === 1 ? '' : 'brightness(' + brightness + ')');
    }
    function tapZone(x, rect) {
      const offset = x - rect.left;
      return offset < rect.width / 3 ? 'back' : offset > rect.width * 2 / 3 ? 'forward' : 'center';
    }
    video.addEventListener('pointerdown', (event) => {
      lastPointerType = event.pointerType || 'mouse';
      if (lastPointerType !== 'touch' || playbackControls.hidden) return;
      const rect = video.getBoundingClientRect?.();
      if (!rect?.width) return;
      touchGesture = { x: event.clientX, y: event.clientY, rect, kind: '', volume: video.muted ? 0 : video.volume ?? 1, brightness, position: video.currentTime, target: null };
    });
    video.addEventListener('pointermove', (event) => {
      const gesture = touchGesture;
      if (!gesture || event.pointerType !== 'touch') return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (!gesture.kind) {
        if (Math.hypot(dx, dy) < SWIPE_THRESHOLD) return;
        gesture.kind = Math.abs(dx) > Math.abs(dy) ? 'seek' : gesture.x - gesture.rect.left > gesture.rect.width / 2 ? 'volume' : 'brightness';
      }
      if (gesture.kind === 'volume') {
        const volume = Math.round(Math.min(1, Math.max(0, gesture.volume - dy / (gesture.rect.height * 0.8))) * 100) / 100;
        video.volume = volume;
        video.muted = volume === 0;
        updateVolume();
        showGesture('Volume ' + Math.round(volume * 100) + '%');
      } else if (gesture.kind === 'brightness') {
        setBrightness(gesture.brightness - dy / (gesture.rect.height * 0.8));
        showGesture('Brightness ' + Math.round(brightness * 100) + '%');
      } else if (canSeek()) {
        const end = videoDuration() || Infinity;
        gesture.target = Math.min(end, Math.max(0, gesture.position + dx / gesture.rect.width * SWIPE_SEEK_SECONDS));
        const delta = Math.round(gesture.target - gesture.position);
        showGesture(formatTime(gesture.target) + ' (' + (delta >= 0 ? '+' : '−') + Math.abs(delta) + ' s)');
      }
    });
    video.addEventListener('pointerup', (event) => {
      const gesture = touchGesture;
      touchGesture = null;
      if (!gesture || event.pointerType !== 'touch') return;
      if (gesture.kind === 'seek' && gesture.target != null && canSeek()) {
        video.currentTime = gesture.target;
        updateSkipActions();
        return;
      }
      if (gesture.kind) return;
      const now = Date.now();
      const zone = tapZone(event.clientX, gesture.rect);
      const repeated = now - lastTap.time < DOUBLE_TAP_MS && zone === lastTap.zone;
      lastTap = { time: now, zone };
      if (!repeated) {
        // A single tap toggles the controls, like mobile players.
        if (controlBar.dataset.inactive === 'true' || !canAutoHideControls()) showFullscreenControl();
        else setToolbarInactive(true);
        return;
      }
      if (zone === 'center') {
        toggleFullscreen();
        return;
      }
      // Further taps keep seeking, like YouTube.
      seekBy(zone === 'back' ? -SEEK_STEP_SECONDS : SEEK_STEP_SECONDS);
      showGesture((zone === 'back' ? '−' : '+') + SEEK_STEP_SECONDS + ' s', zone);
    });
    video.addEventListener('pointercancel', () => { touchGesture = null; });
    // Frame-by-frame stepping (YouTube's , and . while paused). HLS levels report their frame rate;
    // other sources fall back to 24 fps, the common film rate.
    function frameDuration() {
      const rate = Number(hls?.levels?.[hls.currentLevel]?.frameRate);
      return 1 / (Number.isFinite(rate) && rate > 0 ? rate : 24);
    }
    function stepFrame(direction) {
      if (!canSeek()) return;
      if (!video.paused) video.pause();
      const end = videoDuration() || Infinity;
      video.currentTime = Math.min(end, Math.max(0, video.currentTime + direction * frameDuration()));
      updateSkipActions();
    }
    frameBack.addEventListener('click', () => stepFrame(-1));
    frameForward.addEventListener('click', () => stepFrame(1));
    // Audio delay routes the video's sound through a Web Audio DelayNode, built on first use
    // (it needs a user gesture). Browsers can only hold audio back, so the range is 0 to +2 s.
    const AUDIO_DELAY_STEP_MS = 50;
    const AUDIO_DELAY_MAX_MS = 2000;
    let audioDelayMs = 0;
    let audioGraph = null;
    function ensureAudioGraph() {
      if (audioGraph) return audioGraph;
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (typeof AudioContextClass !== 'function') return null;
      const context = new AudioContextClass();
      const delay = context.createDelay(AUDIO_DELAY_MAX_MS / 1000 + 1);
      context.createMediaElementSource(video).connect(delay);
      delay.connect(context.destination);
      audioGraph = { context, delay };
      return audioGraph;
    }
    function setAudioDelay(milliseconds) {
      audioDelayMs = Math.min(AUDIO_DELAY_MAX_MS, Math.max(0, Math.round(milliseconds / AUDIO_DELAY_STEP_MS) * AUDIO_DELAY_STEP_MS));
      audioDelayValue.textContent = (audioDelayMs > 0 ? '+' : '') + audioDelayMs + ' ms';
      audioDelayDecrease.disabled = audioDelayMs <= 0;
      audioDelayIncrease.disabled = audioDelayMs >= AUDIO_DELAY_MAX_MS;
      if (audioDelayMs === 0 && !audioGraph) return;
      try {
        const graph = ensureAudioGraph();
        if (!graph) {
          status.textContent = 'Audio delay is not supported in this browser';
          return;
        }
        if (graph.context.state === 'suspended') Promise.resolve(graph.context.resume()).catch(() => {});
        graph.delay.delayTime.value = audioDelayMs / 1000;
      } catch (error) {
        status.textContent = 'Could not adjust audio delay: ' + error.message;
      }
    }
    audioDelayDecrease.addEventListener('click', () => setAudioDelay(audioDelayMs - AUDIO_DELAY_STEP_MS));
    audioDelayIncrease.addEventListener('click', () => setAudioDelay(audioDelayMs + AUDIO_DELAY_STEP_MS));
    setAudioDelay(0);
    // Screenshot: the current frame drawn to a canvas and downloaded as a PNG named after the title and time.
    function momentFileName(extension) {
      const label = nowPlayingLabel(selectedMedia || { type: 'movie', id: '' }).replace(/[^a-z0-9]+/gi, ' ').trim().replace(/ /g, '_');
      return (label || 'popcorn') + '_' + formatTime(video.currentTime).replace(/:/g, '-') + '.' + extension;
    }
    async function takeScreenshot() {
      if (playbackControls.hidden || !video.videoWidth) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('empty image'))), 'image/png'));
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = momentFileName('png');
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        showGesture('Screenshot saved');
      } catch (error) {
        // Cross-origin sources without CORS cannot be read back from a canvas.
        status.textContent = 'Could not take a screenshot: ' + error.message;
      }
    }
    screenshotButton.addEventListener('click', takeScreenshot);
    // Share: the app supplies its public watch link; the current time is appended as t= seconds.
    const shareUrl = resumeQuery.get('shareUrl') || '';
    function momentLink() {
      const seconds = Math.floor(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      return seconds > 0 ? shareUrl + (shareUrl.includes('?') ? '&' : '?') + 't=' + seconds : shareUrl;
    }
    async function copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // Embedded frames may lack clipboard permission; fall back to a temporary text area.
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        setStyle(area, 'position', 'fixed');
        setStyle(area, 'opacity', '0');
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand?.('copy') === true;
        area.remove();
        return copied;
      }
    }
    shareMoment.addEventListener('click', async () => {
      if (!shareUrl) return;
      const link = momentLink();
      if (await copyText(link)) showGesture('Link copied · ' + formatTime(video.currentTime));
      else status.textContent = 'Copy this link: ' + link;
    });
    shareMoment.hidden = !shareUrl;
    function hasNextEpisode() {
      return selectedMedia?.type === 'tv' && /^[1-9][0-9]*$/.test(nextSeason || '') && /^[1-9][0-9]*$/.test(nextNumber || '') &&
        selectedMedia.id === initialMedia?.id && selectedMedia.season === initialMedia?.season && selectedMedia.episode === initialMedia?.episode;
    }
    const AUTOPLAY_SECONDS = 10;
    let recapEnd = null;
    let previewSegment = null;
    let creditsDismissed = false;
    let autoplayRemaining = null;
    let autoplayTimer = null;
    let autoplayCancelled = false;
    let markerKey = '';
    function updateSkipActions() {
      const position = video.currentTime;
      const ready = hasUserStartedPlayback && !video.hidden && Number.isFinite(position) && !resumePosition;
      const contains = (segment) => position >= segment.start && (segment.end == null || position < segment.end);
      const skippable = (segment) => segment.end != null && segment.end <= video.duration && contains(segment);
      const intro = ready && skipTimestamps.intro.find(skippable);
      introEnd = intro ? intro.end : null;
      skipIntro.hidden = introEnd == null;
      const recap = ready && skipTimestamps.recap.find(skippable);
      recapEnd = recap ? recap.end : null;
      skipRecap.hidden = recapEnd == null;
      // Previews may run to the end of the video (end == null), so any containing segment counts.
      previewSegment = (ready && skipTimestamps.preview.find(contains)) || null;
      skipPreview.hidden = !previewSegment;
      const hasNext = hasNextEpisode();
      const nearEnd = skipTimestamps.credits.length === 0 && Number.isFinite(video.duration) && video.duration > 0 &&
        position >= 0 && position <= video.duration && video.duration - position <= 20;
      const nextLabel = hasNext && Number(nextSeason) > Number(selectedMedia.season) ? 'Next season' : 'Next episode';
      nextEpisode.textContent = nextLabel;
      nextEpisode.hidden = creditsDismissed || !(ready && hasNext && (skipTimestamps.credits.some(contains) || nearEnd));
      watchCredits.hidden = nextEpisode.hidden;
      toolbarNextLabel.textContent = nextLabel;
      toolbarNext.title = nextLabel;
      toolbarNext.ariaLabel = nextLabel;
      toolbarNext.hidden = !hasNext;
      // The countdown runs while the next-episode prompt is shown; seeking back out of the credits resets it.
      if (!nextEpisode.hidden && !autoplayCancelled && !sleepAtEnd) {
        if (autoplayRemaining == null) autoplayRemaining = AUTOPLAY_SECONDS;
      } else if (!video.ended) {
        autoplayRemaining = null;
      }
      renderAutoplay(nextLabel);
      scheduleAutoplayTick();
      const key = JSON.stringify([videoDuration(), skipTimestamps]);
      if (key !== markerKey) {
        markerKey = key;
        updateSeekMarkers();
      }
    }
    function renderAutoplay(label = nextEpisode.textContent) {
      autoplayStatus.hidden = autoplayRemaining == null;
      autoplayCancel.hidden = autoplayStatus.hidden;
      if (autoplayRemaining != null) autoplayStatus.textContent = label + ' in ' + autoplayRemaining + ' s';
    }
    function scheduleAutoplayTick() {
      if (autoplayRemaining == null || autoplayTimer || video.paused) return;
      autoplayTimer = setTimeout(() => {
        autoplayTimer = null;
        if (autoplayRemaining == null || video.paused) return;
        autoplayRemaining -= 1;
        if (autoplayRemaining <= 0) {
          autoAdvance();
          return;
        }
        renderAutoplay();
        scheduleAutoplayTick();
      }, 1000);
    }
    function stopAutoplay() {
      clearTimeout(autoplayTimer);
      autoplayTimer = null;
      autoplayRemaining = null;
      renderAutoplay();
    }
    function autoAdvance() {
      if (autoplayCancelled || !hasUserStartedPlayback || !hasNextEpisode()) return;
      // Only advance once; the Flutter host replaces this page when it handles the request.
      autoplayCancelled = true;
      stopAutoplay();
      requestNextEpisode();
    }
    autoplayCancel.addEventListener('click', () => {
      autoplayCancelled = true;
      stopAutoplay();
    });
    video.addEventListener('ended', () => {
      if (sleepAtEnd) sleepNow();
      else if (!embedUrl) autoAdvance();
    });
    video.addEventListener('pause', () => {
      clearTimeout(autoplayTimer);
      autoplayTimer = null;
    });
    async function loadSkipTimestamps() {
      if (!selectedMedia || video.hidden || !Number.isFinite(video.duration) || video.duration <= 0) return;
      const duration = Math.round(video.duration * 1000);
      if (timestampMedia === selectedMedia && Math.abs(timestampDuration - duration) < 1000) return;
      const media = selectedMedia;
      timestampMedia = media;
      timestampDuration = duration;
      const generation = ++timestampGeneration;
      skipTimestamps = { intro: [], recap: [], credits: [], preview: [] };
      skipStatus.textContent = '';
      updateSkipActions();
      await fetchSkipTimestamps(media, duration, generation, 0);
    }
    // IntroDB outages (5xx/429) are usually short-lived, so retry them in the background.
    const skipTimestampRetryDelays = [15000, 60000];
    async function fetchSkipTimestamps(media, duration, generation, attempt) {
      try {
        const query = new URLSearchParams(mediaQuery(media));
        query.set('duration_ms', String(duration));
        const response = await fetch('/introdb?' + query);
        if (!response.ok) {
          const error = new Error('IntroDB request failed (' + response.status + ')');
          error.transient = response.status >= 500 || response.status === 429;
          throw error;
        }
        const data = await response.json();
        const timestamps = { intro: parseSegments(data.intro), recap: parseSegments(data.recap), credits: parseSegments(data.credits), preview: parseSegments(data.preview) };
        if (generation !== timestampGeneration || selectedMedia !== media) return;
        skipTimestamps = timestamps;
        skipStatus.textContent = '';
        updateSkipActions();
      } catch (error) {
        if (generation !== timestampGeneration) return;
        if (!error.transient) {
          skipStatus.textContent = 'Skip controls unavailable: ' + error.message;
          return;
        }
        if (attempt >= skipTimestampRetryDelays.length) {
          skipStatus.textContent = 'Skip controls unavailable: IntroDB is temporarily unavailable';
          return;
        }
        skipStatus.textContent = 'Skip controls temporarily unavailable; retrying...';
        setTimeout(() => {
          if (generation !== timestampGeneration || selectedMedia !== media) return;
          return fetchSkipTimestamps(media, duration, generation, attempt + 1);
        }, skipTimestampRetryDelays[attempt]);
      }
    }
    for (const event of ['loadedmetadata', 'durationchange']) video.addEventListener(event, loadSkipTimestamps);
    for (const event of ['timeupdate', 'durationchange', 'loadedmetadata', 'seeked', 'emptied']) video.addEventListener(event, () => updateTimeDisplay());
    for (const event of ['timeupdate', 'seeked', 'playing', 'ended']) video.addEventListener(event, updateSkipActions);
    skipIntro.addEventListener('click', () => {
      updateSkipActions();
      if (introEnd == null) return;
      video.currentTime = introEnd;
      updateSkipActions();
    });
    skipRecap.addEventListener('click', () => {
      updateSkipActions();
      if (recapEnd == null) return;
      video.currentTime = recapEnd;
      updateSkipActions();
    });
    skipPreview.addEventListener('click', () => {
      updateSkipActions();
      const segment = previewSegment;
      if (!segment) return;
      // A preview that runs to the end means the episode is over: go straight to the next one.
      if (segment.end == null && hasNextEpisode() && !sleepAtEnd) {
        requestNextEpisode();
        return;
      }
      video.currentTime = Math.min(segment.end ?? videoDuration(), videoDuration() || Infinity);
      updateSkipActions();
    });
    // Netflix-style "Watch credits": dismiss the next-episode prompt and its autoplay for this video.
    watchCredits.addEventListener('click', () => {
      creditsDismissed = true;
      autoplayCancelled = true;
      stopAutoplay();
      updateSkipActions();
    });
    nextEpisode.addEventListener('click', () => {
      updateSkipActions();
      if (nextEpisode.hidden) return;
      requestNextEpisode();
    });
    toolbarNext.addEventListener('click', () => {
      if (hasNextEpisode()) requestNextEpisode();
    });
    function requestNextEpisode() {
      const message = { type: 'popcorn:next', media: { type: selectedMedia.type, id: selectedMedia.id, season: selectedMedia.season, episode: selectedMedia.episode }, session: sessionSnapshot() };
      const parentOrigin = resumeQuery.get('parentOrigin');
      if (window.parent !== window && parentOrigin) {
        window.parent.postMessage(message, parentOrigin);
      } else if (window.flutter_inappwebview) {
        window.flutter_inappwebview.callHandler('popcornPlayback', message);
      } else {
        const query = new URLSearchParams(mediaQuery({ ...selectedMedia, season: nextSeason, episode: nextNumber }));
        if (activeSubtitles != null) query.set('resumeSubtitles', activeSubtitles);
        if (preferredSource) query.set('resumeSource', preferredSource);
        query.set('resumeSubtitleDelay', String(subtitleDelaySeconds));
        window.location.replace('/player?' + query);
      }
    }
    function sessionSnapshot(overrides = {}) {
      return {
        provider: selectedMedia.providerId,
        source: activeSource,
        language: selectedMedia.lang,
        subtitles: activeSubtitles,
        subtitleDelaySeconds,
        positionSeconds: video.ended ? 0 : resumePosition || (Number.isFinite(video.currentTime) ? video.currentTime : 0),
        durationSeconds: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
        ...overrides,
      };
    }
    function reportSession(event, overrides = {}) {
      if (!selectedMedia || restoringPosition) return;
      const message = { type: 'popcorn:playback', event, media: { type: selectedMedia.type, id: selectedMedia.id, season: selectedMedia.season, episode: selectedMedia.episode }, session: sessionSnapshot(overrides) };
      const parentOrigin = resumeQuery.get('parentOrigin');
      if (window.parent !== window && parentOrigin) window.parent.postMessage(message, parentOrigin);
      window.flutter_inappwebview?.callHandler('popcornPlayback', message);
    }
    function restorePosition() {
      if (!resumePosition || !Number.isFinite(video.duration) || video.duration <= 0) return;
      const target = Math.min(resumePosition, Math.max(0, video.duration - 0.1));
      restoringPosition = true;
      video.currentTime = target;
      resumePosition = 0;
    }
    video.addEventListener('loadedmetadata', restorePosition);
    video.addEventListener('durationchange', restorePosition);
    video.addEventListener('seeked', () => {
      restoringPosition = false;
      reportSession('seeked');
    });
    video.addEventListener('timeupdate', () => {
      if (resumePosition || Date.now() - lastProgressAt < 5000) return;
      lastProgressAt = Date.now();
      reportSession('progress');
    });
    video.addEventListener('pause', () => reportSession('pause'));
    video.addEventListener('ended', () => reportSession('ended', { positionSeconds: 0 }));
    window.addEventListener('pagehide', () => reportSession('pagehide'));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') reportSession('hidden');
    });
    window.addEventListener('flutterInAppWebViewPlatformReady', () => reportSession('ready'));
    function resumeNavigation(media) {
      const query = new URLSearchParams(mediaQuery(media));
      const session = sessionSnapshot();
      if (session.positionSeconds > 0) query.set('resume', session.positionSeconds);
      if (preferredSource) query.set('resumeSource', preferredSource);
      if (activeSubtitles != null) query.set('resumeSubtitles', activeSubtitles);
      query.set('resumeSubtitleDelay', String(subtitleDelaySeconds));
      const parentOrigin = resumeQuery.get('parentOrigin');
      if (parentOrigin) query.set('parentOrigin', parentOrigin);
      for (const key of ['title', 'year', 'nextSeason', 'nextEpisode', 'shareUrl']) {
        const value = resumeQuery.get(key);
        if (value) query.set(key, value);
      }
      return '/player?' + query;
    }
    function nowPlayingLabel(media) {
      const pad = (value) => String(value).padStart(2, '0');
      const title = (resumeQuery.get('title') || '').trim();
      const year = (resumeQuery.get('year') || '').trim();
      const name = title ? title + (/^[0-9]{4}$/.test(year) ? ' ' + year : '') : (media.type === 'movie' ? 'Movie ' : 'TV ') + media.id;
      return name + (media.type === 'tv' ? ' · S' + pad(media.season) + ' E' + pad(media.episode) : '');
    }
    function mediaQuery(media) {
      const query = new URLSearchParams({
        provider: media.providerId,
        type: media.type,
        id: media.id,
        lang: media.lang,
        sub: media.sub,
      });
      if (media.type === 'tv') {
        query.set('season', media.season);
        query.set('episode', media.episode);
      }
      if (playbackSession) query.set('session', playbackSession);
      return query.toString();
    }
    let playbackStarting = false;
    function setVideoLoading(loading) {
      videoLoading.hidden = !loading;
      const controlsReady = !video.hidden && retry.hidden && hasUserStartedPlayback;
      playbackControls.hidden = !controlsReady;
      seekWrap.hidden = !controlsReady;
      speedSettings.toggle.hidden = !controlsReady;
      updatePictureInPicture();
      updateCastToggle();
      startPlaybackButton.hidden = loading || video.hidden || !retry.hidden || hasUserStartedPlayback || playbackStarting;
    }
    function fail(message) {
      retry.hidden = false;
      setVideoLoading(false);
      status.textContent = message;
    }
    function clearSubtitleOptions() {
      if (subtitleTrack) { subtitleTrack.remove(); subtitleTrack = null; }
      subtitles.replaceChildren(new Option('Off', ''));
      subtitles.disabled = true;
      renderSubtitles();
    }
    function updateFullscreenControl() {
      const fullscreen = document.fullscreenElement === videoContainer || video.webkitDisplayingFullscreen === true;
      fullscreenToggle.hidden = !!embedUrl || !hasUserStartedPlayback || !fullscreenSupported();
      document.getElementById('fullscreen-enter-icon').hidden = fullscreen;
      document.getElementById('fullscreen-exit-icon').hidden = !fullscreen;
      fullscreenToggle.title = fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
      fullscreenToggle.ariaLabel = fullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
      fullscreenToggle.ariaPressed = String(fullscreen);
      showFullscreenControl();
      updateSubtitlePlacement();
      updateSkipActions();
    }
    // Report activity to the host app so it can hide its overlays in sync.
    let lastControlsReport = 0;
    let lastReportedPlaying = null;
    function reportControlsActivity(force) {
      // A provider embed's playback state is opaque (cross-origin), so treat it as
      // playing once shown to let the host auto-hide its overlays when idle.
      const playing = embedUrl ? !providerFrame.hidden : !video.hidden && !video.paused && !video.ended;
      const now = Date.now();
      if (!force && playing === lastReportedPlaying && now - lastControlsReport < 500) return;
      lastControlsReport = now;
      lastReportedPlaying = playing;
      const message = { type: 'popcorn:controls', playing };
      const parentOrigin = resumeQuery.get('parentOrigin');
      if (window.parent !== window && parentOrigin) window.parent.postMessage(message, parentOrigin);
      window.flutter_inappwebview?.callHandler('popcornPlayback', message);
    }
    let fullscreenPointerFocus = false;
    let lastReportedVisible = null;
    // Tells the host exactly when this toolbar shows/hides so its overlays stay in sync.
    function reportControlsVisibility(visible) {
      if (visible === lastReportedVisible) return;
      lastReportedVisible = visible;
      const playing = embedUrl ? !providerFrame.hidden : !video.hidden && !video.paused && !video.ended;
      const message = { type: 'popcorn:controls', playing, visible };
      const parentOrigin = resumeQuery.get('parentOrigin');
      if (window.parent !== window && parentOrigin) window.parent.postMessage(message, parentOrigin);
      window.flutter_inappwebview?.callHandler('popcornPlayback', message);
    }
    function setToolbarInactive(inactive) {
      reportControlsVisibility(!inactive);
      fullscreenToggle.dataset.inactive = String(inactive);
      controlBar.dataset.inactive = String(inactive);
      videoContainer.dataset.idle = String(inactive);
      updateSubtitlePlacement();
    }
    function toolbarHasFocus() {
      const active = document.activeElement;
      return !!active && (active === fullscreenToggle || controlBar.contains?.(active) === true);
    }
    function canAutoHideControls() {
      // Provider embeds are cross-origin: assume playing so their toolbar can idle out.
      const playing = embedUrl ? !providerFrame.hidden : !video.paused && !video.ended;
      return !playbackControls.hidden && playing && !openSettings;
    }
    function showFullscreenControl(event) {
      if (event?.type === 'focusout' && fullscreenToggle.dataset.inactive === 'true') return;
      if (event?.type === 'pointerdown') fullscreenPointerFocus = true;
      if (event?.type === 'keydown') fullscreenPointerFocus = false;
      reportControlsActivity(event?.type === 'playing' || event?.type === 'pause' || event?.type === 'ended');
      clearTimeout(fullscreenHideTimer);
      setToolbarInactive(false);
      if (!canAutoHideControls()) return;
      fullscreenHideTimer = setTimeout(() => {
        if (canAutoHideControls() && (!toolbarHasFocus() || fullscreenPointerFocus)) setToolbarInactive(true);
      }, 3000);
    }
    for (const event of ['pointermove', 'pointerdown', 'keydown', 'focusin', 'focusout']) {
      videoContainer.addEventListener(event, showFullscreenControl);
    }
    // Any pointer activity anywhere in the frame also wakes the controls, even when it
    // targets elements outside the container or a handler stops its propagation.
    const wakeControls = () => {
      if (controlBar.dataset.inactive === 'true') showFullscreenControl();
      else reportControlsActivity(false);
    };
    for (const event of ['pointermove', 'mousemove', 'wheel', 'touchstart']) {
      document.addEventListener(event, wakeControls, { capture: true, passive: true });
    }
    for (const event of ['playing', 'pause', 'ended']) video.addEventListener(event, showFullscreenControl);
    // Pointer moves inside a cross-origin provider frame are invisible; entering,
    // leaving or clicking into it (window blur) are the only signals available.
    for (const event of ['mouseenter', 'mouseleave']) providerFrame.addEventListener(event, () => showFullscreenControl());
    window.addEventListener('blur', () => {
      if (document.activeElement === providerFrame) showFullscreenControl();
    });
    window.addEventListener('pagehide', () => clearTimeout(fullscreenHideTimer));
    window.addEventListener('flutterInAppWebViewPlatformReady', () => reportControlsActivity(true));
    document.addEventListener('fullscreenchange', updateFullscreenControl);
    // iPhone Safari has no element fullscreen; it can only show the video in its native fullscreen player.
    for (const event of ['webkitbeginfullscreen', 'webkitendfullscreen']) video.addEventListener(event, updateFullscreenControl);
    function fullscreenSupported() {
      return typeof videoContainer.requestFullscreen === 'function' || typeof video.webkitEnterFullscreen === 'function';
    }
    async function toggleFullscreen() {
      if (fullscreenToggle.hidden) return;
      try {
        if (document.fullscreenElement === videoContainer) {
          await document.exitFullscreen();
        } else if (typeof videoContainer.requestFullscreen === 'function') {
          await videoContainer.requestFullscreen();
        } else if (video.webkitDisplayingFullscreen) {
          video.webkitExitFullscreen();
        } else {
          video.webkitEnterFullscreen();
        }
        updateFullscreenControl();
      } catch (error) {
        status.textContent = 'Could not change fullscreen: ' + error.message;
      }
    }
    fullscreenToggle.addEventListener('click', toggleFullscreen);
    video.addEventListener('click', () => {
      // Touch taps are handled by the gesture code (controls toggle and double-tap seeking).
      if (lastPointerType === 'touch') return;
      if (openSettings) {
        showSettings(openSettings, false);
        return;
      }
      if (!playbackControls.hidden) togglePlayback();
    });
    // A double click also toggles playback twice through 'click', leaving the play state unchanged.
    video.addEventListener('dblclick', () => {
      if (lastPointerType !== 'touch' && !playbackControls.hidden) toggleFullscreen();
    });
    function updatePictureInPicture() {
      // WebKit exposes the standard API even when PiP is unavailable (e.g. an iOS WKWebView without the audio background mode).
      const webkitUnsupported = typeof video.webkitSupportsPresentationMode === 'function' && !video.webkitSupportsPresentationMode('picture-in-picture');
      pipToggle.hidden = playbackControls.hidden || !document.pictureInPictureEnabled || typeof video.requestPictureInPicture !== 'function' || webkitUnsupported;
      const active = !!document.pictureInPictureElement;
      pipToggle.ariaPressed = String(active);
      pipToggle.ariaLabel = active ? 'Exit picture-in-picture' : 'Picture-in-picture';
      pipToggle.title = pipToggle.ariaLabel;
    }
    pipToggle.addEventListener('click', async () => {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await video.requestPictureInPicture();
      } catch (error) {
        status.textContent = 'Could not change picture-in-picture: ' + error.message;
      }
      updatePictureInPicture();
    });
    for (const event of ['enterpictureinpicture', 'leavepictureinpicture']) video.addEventListener(event, updatePictureInPicture);
    const mediaSession = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    function updateMediaSession() {
      if (!mediaSession || !selectedMedia || embedUrl) return;
      try {
        if (typeof MediaMetadata === 'function') mediaSession.metadata = new MediaMetadata({ title: nowPlayingLabel(selectedMedia), artist: 'Popcorn' });
      } catch (_) { /* metadata is cosmetic */ }
      const handlers = {
        play: () => { if (!playbackControls.hidden) Promise.resolve(video.play()).catch(() => {}); },
        pause: () => video.pause(),
        seekbackward: (details) => seekBy(-(details?.seekOffset || SEEK_STEP_SECONDS)),
        seekforward: (details) => seekBy(details?.seekOffset || SEEK_STEP_SECONDS),
        seekto: (details) => {
          if (canSeek() && Number.isFinite(details?.seekTime)) video.currentTime = details.seekTime;
        },
        nexttrack: hasNextEpisode() ? () => requestNextEpisode() : null,
      };
      for (const [action, handler] of Object.entries(handlers)) {
        try { mediaSession.setActionHandler(action, handler); } catch (_) { /* unsupported action */ }
      }
    }
    function updateMediaPositionState() {
      if (!mediaSession || embedUrl) return;
      mediaSession.playbackState = video.paused ? 'paused' : 'playing';
      const duration = videoDuration();
      if (!duration || typeof mediaSession.setPositionState !== 'function') return;
      try {
        mediaSession.setPositionState({ duration, playbackRate: video.playbackRate || 1, position: Math.min(duration, Math.max(0, video.currentTime || 0)) });
      } catch (_) { /* invalid transient state while loading */ }
    }
    for (const event of ['playing', 'pause', 'seeked', 'ratechange', 'durationchange']) video.addEventListener(event, updateMediaPositionState);
    // Remote Playback (Chromecast via Chrome, AirPlay via Safari) only works for sources the browser can hand off;
    // the button is shown only while the browser reports an available device for the current source.
    let castAvailable = false;
    function updateCastToggle() {
      castToggle.hidden = !castAvailable || playbackControls.hidden;
    }
    if (video.remote && typeof video.remote.watchAvailability === 'function') {
      Promise.resolve(video.remote.watchAvailability((available) => {
        castAvailable = available;
        updateCastToggle();
      })).catch(() => {
        castAvailable = false;
        updateCastToggle();
      });
    } else if (typeof window.WebKitPlaybackTargetAvailabilityEvent !== 'undefined') {
      video.addEventListener('webkitplaybacktargetavailabilitychanged', (event) => {
        castAvailable = event.availability === 'available';
        updateCastToggle();
      });
    }
    castToggle.addEventListener('click', async () => {
      try {
        if (video.remote?.prompt) await video.remote.prompt();
        else video.webkitShowPlaybackTargetPicker?.();
      } catch (error) {
        if (error?.name !== 'AbortError' && error?.name !== 'NotAllowedError') status.textContent = 'Could not cast: ' + error.message;
      }
    });
    startPlaybackButton.addEventListener('click', async () => {
      playbackStarting = true;
      startPlaybackButton.disabled = true;
      video.muted = false;
      setVideoLoading(true);
      try {
        const fullscreen = videoContainer.requestFullscreen?.();
        const playback = video.play();
        const [fullscreenResult, playbackResult] = await Promise.allSettled([Promise.resolve(fullscreen), playback]);
        if (playbackResult.status === 'rejected') throw playbackResult.reason;
        hasUserStartedPlayback = true;
        playbackStarting = false;
        setVideoLoading(video.readyState < 3 || video.seeking);
        updateFullscreenControl();
        updateSkipActions();
        startPlaybackButton.hidden = true;
        status.textContent = fullscreenResult.status === 'rejected' ? 'Playing with sound; fullscreen is unavailable in this view.' : '';
      } catch (error) {
        playbackStarting = false;
        startPlaybackButton.disabled = false;
        setVideoLoading(false);
        status.textContent = 'Could not start playback: ' + error.message;
      }
    });
    const transientStatuses = new Set(['Ready to play', 'Connecting to stream...', 'Recovering playback...']);
    // Progress messages only matter before playback; once the user has started they would just clutter the bar.
    function showReadyStatus() {
      status.textContent = hasUserStartedPlayback ? '' : 'Ready to play';
    }
    video.addEventListener('playing', () => {
      if (transientStatuses.has(status.textContent)) status.textContent = '';
    });
    function start(media, sourceId = sourceSelect.value) {
      ++timestampGeneration;
      timestampMedia = null;
      skipStatus.textContent = '';
      skipTimestamps = { intro: [], recap: [], credits: [], preview: [] };
      updateSkipActions();
      const generation = ++requestGeneration;
      mediaRecoveryAttempted = false;
      retry.hidden = true;
      setVideoLoading(true);
      status.textContent = 'Connecting to stream...';
      quality.replaceChildren(new Option('Auto', '-1'));
      quality.disabled = true;
      quality.title = 'Automatic quality selection';
      audioTrackField.hidden = true;
      audioTrackSelect.replaceChildren();
      const manifestQuery = new URLSearchParams(mediaQuery(media));
      if (sourceId) manifestQuery.set('source', sourceId);
      activeManifestUrl = '/manifest?' + manifestQuery;
      destroyThumbnailPreview();
      try {
        if (window.Hls && Hls.isSupported()) {
          if (hls) hls.destroy();
          hls = new Hls();
          hls.loadSource('/manifest?' + manifestQuery);
          hls.attachMedia(video);
          const updateQualityLevels = () => {
            if (generation !== requestGeneration) return;
            const levels = hls.levels.map((level, index) => ({ level, index }))
              .sort((a, b) => (b.level.height || 0) - (a.level.height || 0));
            quality.replaceChildren(new Option('Auto', '-1'));
            for (const { level, index } of levels) {
              const resolution = level.height ? level.height + 'p' : 'Level ' + (index + 1);
              const bitrate = level.bitrate ? ' · ' + (level.bitrate / 1000000).toFixed(1) + ' Mbps' : '';
              quality.add(new Option(resolution + bitrate, String(index)));
            }
            quality.disabled = levels.length === 0;
            quality.title = levels.length ? 'Choose video quality' : 'No quality levels reported';
          };
          hls.on(Hls.Events.LEVELS_UPDATED, updateQualityLevels);
          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
            if (generation === requestGeneration) updateAudioTracks();
          });
          hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, () => {
            if (generation === requestGeneration) audioTrackSelect.value = String(hls.audioTrack);
          });
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            updateQualityLevels();
            showReadyStatus();
          });
          hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
            if (generation !== requestGeneration || Number(quality.value) !== -1) return;
            const level = hls.levels[data.level];
            quality.options[0].textContent = level?.height ? 'Auto (' + level.height + 'p)' : 'Auto';
          });
          hls.on(Hls.Events.ERROR, (_, data) => {
            if (generation !== requestGeneration || !data.fatal) return;
            if (data.details === Hls.ErrorDetails.MEDIA_SOURCE_REQUIRES_RESET && !mediaRecoveryAttempted) {
              mediaRecoveryAttempted = true;
              status.textContent = 'Recovering playback...';
              hls.recoverMediaError();
              return;
            }
            fail('Playback error: ' + data.details);
          });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = '/manifest?' + manifestQuery;
          quality.disabled = true;
          quality.title = 'Automatic quality selection is handled by the browser';
          video.addEventListener('loadedmetadata', () => {
            if (generation === requestGeneration) showReadyStatus();
          }, { once: true });
        } else {
          throw new Error('This browser does not support HLS playback');
        }
        video.addEventListener('loadeddata', () => {
          if (generation === requestGeneration) {
            showReadyStatus();
          }
        }, { once: true });
      } catch (error) {
        fail('Unable to load stream: ' + error.message);
      }
    }
    async function loadSources(media, generation) {
      sourceField.hidden = true;
      sourceSelect.disabled = true;
      sourceSelect.replaceChildren(new Option('Auto', ''));
      try {
        const response = await fetch('/sources?' + mediaQuery(media));
        if (!response.ok) throw new Error('Source list request failed');
        const sources = await response.json();
        if (generation !== requestGeneration || !sources.length) return;
        for (const source of sources) {
          const option = new Option(source.label + (source.language ? ' (' + source.language + ')' : ''), source.id);
          option.dataset.source = JSON.stringify([source.label, source.language || '']);
          sourceSelect.add(option);
        }
        sourceField.hidden = false;
        sourceSelect.disabled = false;
        if (preferredSource) {
          const option = Array.from(sourceSelect.options).find((option) => option.dataset.source === preferredSource);
          if (option) {
            sourceSelect.value = option.value;
            sourceSelect.dispatchEvent(new Event('change'));
          } else {
            preferredSource = '';
            activeSource = '';
            reportSession('source');
          }
        }
      } catch (_) {
        sourceField.hidden = true;
      }
    }
    quality.addEventListener('change', () => {
      if (!hls) return;
      const level = Number(quality.value);
      hls.currentLevel = level;
      if (level === -1) quality.options[0].textContent = 'Auto';
    });
    function updateAudioTracks() {
      const tracks = hls?.audioTracks || [];
      audioTrackSelect.replaceChildren(...tracks.map((track, index) => {
        const name = track.name || track.lang || 'Track ' + (index + 1);
        return new Option(track.lang && track.name && track.lang !== track.name ? name + ' (' + track.lang + ')' : name, String(index));
      }));
      audioTrackSelect.value = String(hls?.audioTrack ?? 0);
      audioTrackField.hidden = tracks.length < 2;
    }
    audioTrackSelect.addEventListener('change', () => {
      if (hls) hls.audioTrack = Number(audioTrackSelect.value);
    });
    video.addEventListener('error', () => fail('Video playback failed: ' + (video.error?.message || 'unsupported media')));
    for (const event of ['loadstart', 'waiting', 'seeking']) {
      video.addEventListener(event, () => {
        if (!retry.hidden || video.hidden) return;
        setVideoLoading(true);
      });
    }
    for (const event of ['loadeddata', 'canplay', 'seeked', 'playing']) {
      video.addEventListener(event, () => {
        if (retry.hidden && !video.hidden && !video.seeking && video.readyState >= 3) setVideoLoading(false);
      });
    }
    video.addEventListener('ended', () => { setVideoLoading(false); });
    async function loadSubtitles(media, generation) {
      try {
        const response = await fetch('/subtitles?' + mediaQuery(media));
        if (!response.ok) throw new Error('Subtitle list request failed');
        const tracks = await response.json();
        if (generation !== requestGeneration) return;
        for (const track of tracks) {
          const option = document.createElement('option');
          option.value = track.id;
          option.dataset.subtitle = JSON.stringify([track.label, track.language || '']);
          option.dataset.language = track.language || 'en';
          option.textContent = track.language && track.language !== track.label
            ? track.label + ' (' + track.language + ')'
            : track.label;
          subtitles.appendChild(option);
        }
        subtitles.disabled = false;
        if (!tracks.length) subtitles.title = 'No subtitles available';
        const restored = preferredSubtitles && Array.from(subtitles.options).find((option) => option.dataset.subtitle === preferredSubtitles);
        if (restored) {
          subtitles.value = restored.value;
          subtitles.dispatchEvent(new Event('change'));
        } else if (preferredSubtitles === '') {
          subtitles.value = '';
          subtitles.dispatchEvent(new Event('change'));
        } else if (media.sub === '1' && tracks.length) {
          const languageNames = { en: 'english', es: 'spanish', fr: 'french', de: 'german', it: 'italian', pt: 'portuguese', ja: 'japanese', ko: 'korean' };
          const preferredLanguage = languageNames[media.lang];
          const preferred = tracks.find((track) =>
            [track.language, track.label].some((value) => String(value || '').toLowerCase() === preferredLanguage),
          ) || tracks[0];
          subtitles.value = preferred.id;
          subtitles.dispatchEvent(new Event('change'));
        } else {
          activeSubtitles = '';
          reportSession('subtitles');
        }
      } catch (error) {
        subtitles.title = error.message;
      }
    }
    subtitles.addEventListener('change', () => {
      if (embedUrl) {
        selectedMedia = { ...selectedMedia, sub: subtitles.value };
        activeSubtitles = subtitles.value === '0' ? '' : null;
        preferredSubtitles = activeSubtitles;
        reportSession('subtitles');
        window.location.assign(resumeNavigation(selectedMedia));
        return;
      }
      activeSubtitles = subtitles.value ? subtitles.selectedOptions[0].dataset.subtitle : '';
      if (selectedMedia) selectedMedia.sub = subtitles.value ? '1' : '0';
      preferredSubtitles = activeSubtitles;
      reportSession('subtitles');
      if (subtitleTrack) { subtitleTrack.remove(); subtitleTrack = null; }
      renderSubtitles();
      if (!subtitles.value) return;
      subtitleTrack = document.createElement('track');
      subtitleTrack.kind = 'subtitles';
      subtitleTrack.label = subtitles.selectedOptions[0].textContent;
      subtitleTrack.srclang = subtitles.selectedOptions[0].dataset.language || 'en';
      subtitleTrack.src = authenticatedUrl('/subtitle/' + encodeURIComponent(subtitles.value));
      subtitleTrack.default = true;
      video.appendChild(subtitleTrack);
      const selectedTrack = subtitleTrack;
      const showSubtitles = () => {
        if (!selectedTrack.track) return;
        adoptTrack(selectedTrack.track);
        selectedTrack.track.mode = 'hidden';
        shiftSubtitleCues(selectedTrack.track, subtitleDelaySeconds);
        renderSubtitles();
      };
      selectedTrack.addEventListener('load', showSubtitles);
      showSubtitles();
    });
    retry.addEventListener('click', () => {
      if (!selectedMedia) return;
      if (embedUrl) {
        providerFrame.src = embedUrl;
        retry.hidden = true;
        status.textContent = '';
        return;
      }
      resumePosition = resumePosition || video.currentTime || 0;
      if (hls) { hls.destroy(); hls = null; }
      video.removeAttribute('src');
      video.load();
      start(selectedMedia, sourceSelect.value);
    });
    function playMedia(media) {
      ++timestampGeneration;
      timestampMedia = null;
      skipTimestamps = { intro: [], recap: [], credits: [], preview: [] };
      skipIntro.hidden = true;
      skipRecap.hidden = true;
      skipPreview.hidden = true;
      watchCredits.hidden = true;
      creditsDismissed = false;
      nextEpisode.hidden = true;
      autoplayCancelled = false;
      stopAutoplay();
      if (selectedMedia && (selectedMedia.id !== media.id || selectedMedia.type !== media.type || selectedMedia.season !== media.season || selectedMedia.episode !== media.episode)) {
        resumePosition = 0;
        preferredSource = '';
        preferredSubtitles = null;
      }
      selectedMedia = media;
      hasUserStartedPlayback = false;
      playbackStarting = false;
      fullscreenToggle.hidden = true;
      showFullscreenControl();
      startPlaybackButton.hidden = true;
      startPlaybackButton.disabled = false;
      video.controls = false;
      video.muted = false;
      providerSelect.value = media.providerId;
      playbackLanguage.value = media.lang;
      if (!playbackLanguage.value && playbackLanguage.options.length) playbackLanguage.selectedIndex = 0;
      providerSelect.disabled = false;
      nowPlaying.textContent = nowPlayingLabel(media);
      nowPlaying.hidden = false;
      videoContainer.hidden = false;
      controlBar.hidden = false;
      settingsToolbar.hidden = false;
      qualitySettings.toggle.hidden = !!embedUrl;
      providerFrame.hidden = !embedUrl;
      providerNote.hidden = !embedUrl;
      languageNote.hidden = !embedUrl;
      document.getElementById('subtitle-style-fields').hidden = !!embedUrl;
      audioDelayField.hidden = !!embedUrl;
      audioDelayNote.hidden = !!embedUrl;
      updateMediaSession();
      if (embedUrl) {
        video.hidden = true;
        videoLoading.hidden = true;
        providerFrame.src = embedUrl;
        reportControlsActivity(true);
        sourceField.hidden = false;
        sourceSelect.replaceChildren(new Option('Provider default', ''));
        sourceSelect.disabled = true;
        sourceSelect.title = 'Use the provider player to change sources';
        quality.title = 'Quality is managed by the provider player';
        subtitles.replaceChildren(new Option('On', '1'), new Option('Off', '0'));
        subtitles.value = media.sub;
        subtitles.disabled = false;
        status.textContent = '';
        updateSkipActions();
        reportSession('ready');
        return;
      }
      video.hidden = false;
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (hls) { hls.destroy(); hls = null; }
      clearSubtitleOptions();
      start(media);
      const generation = requestGeneration;
      loadSources(media, generation).then(() => {
        if (selectedMedia === media) loadSubtitles(media, requestGeneration);
      });
      reportSession('ready');
    }
    providerSelect.addEventListener('change', () => {
      if (!selectedMedia) return;
      reportSession('provider', { provider: providerSelect.value, source: '' });
      preferredSource = '';
      selectedMedia = { ...selectedMedia, providerId: providerSelect.value };
      activeSource = '';
      window.location.assign(resumeNavigation(selectedMedia));
    });
    playbackLanguage.addEventListener('change', () => {
      if (!selectedMedia) return;
      selectedMedia = { ...selectedMedia, lang: playbackLanguage.value };
      reportSession('language');
      window.location.assign(resumeNavigation(selectedMedia));
    });
    sourceSelect.addEventListener('change', () => {
      if (!selectedMedia) return;
      resumePosition = resumePosition || video.currentTime || 0;
      activeSource = sourceSelect.value ? sourceSelect.selectedOptions[0].dataset.source : '';
      preferredSource = activeSource;
      reportSession('source');
      if (hls) { hls.destroy(); hls = null; }
      video.pause();
      video.removeAttribute('src');
      video.load();
      start(selectedMedia, sourceSelect.value);
    });
    if (form) {
      providerInput.addEventListener('change', () => {
        const isOnlyPelis = providerInput.value === 'onlypelis';
        idLabel.textContent = isOnlyPelis ? 'TMDB ID' : 'Media / provider ID';
        idInput.placeholder = isOnlyPelis ? 'Numeric TMDB ID' : 'IMDb, TMDB, or provider-specific ID';
        const available = PROVIDER_LANGUAGES[providerInput.value] || Object.keys(LANGUAGE_NAMES);
        const previous = languageInput.value;
        languageInput.replaceChildren(...available.map((code) => new Option(LANGUAGE_NAMES[code] || code, code)));
        languageInput.value = available.includes(previous) ? previous : available[0];
        languageInput.closest('label').hidden = NON_SELECTABLE.includes(providerInput.value);
      });
      typeInput.addEventListener('change', () => {
        const isTv = typeInput.value === 'tv';
        for (const field of episodeFields) field.hidden = !isTv;
        seasonInput.required = isTv;
        episodeInput.required = isTv;
      });
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        const media = {
          providerId: providerInput.value,
          type: typeInput.value,
          id: idInput.value.trim(),
          lang: languageInput.value,
          sub: subtitlePreferenceInput.value,
        };
        if (media.type === 'tv') {
          media.season = seasonInput.value;
          media.episode = episodeInput.value;
        }
        if (media.providerId !== 'vidsrcbuzz') {
          window.location.assign('/player?' + mediaQuery(media));
          return;
        }
        playMedia(media);
      });
      providerInput.dispatchEvent(new Event('change'));
      typeInput.dispatchEvent(new Event('change'));
    }
    if (initialMedia) playMedia(initialMedia);
  </script>
</body>
</html>`;
}

module.exports = { renderPlayerPage };