# popcorn_flutter
Watch movies and TV series on the go!

## Admin Web Push Notifications

The admin console (`lib/main_admin.dart`, deployed under `/admin/`) has a
**Push notifications** tab for broadcasting a title, message, and optional app
URL to all opted-in web/PWA browsers. Sending requires Google sign-in and the
trusted Supabase `app_metadata.role = "admin"` role. The existing Notes tab is
unchanged; its table and Realtime configuration are still required to use it.

Before using notifications:

1. Generate a VAPID key pair locally, for example with
   `npx web-push generate-vapid-keys`. Keep the private key secret.
2. Set Edge Function secrets using the Supabase CLI or dashboard:
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` contact),
   and `PUSH_APP_URL` (the HTTPS production app URL, including its base path
   and trailing slash, e.g. `https://fidoaf.github.io/popcorn_flutter/`).
   Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
3. Deploy with `supabase functions deploy send-push --no-verify-jwt`.
   The checked-in function configuration disables the gateway JWT check because
   the function itself verifies the bearer token with `auth.getUser` and checks
   the trusted admin role. It does **not** allow anonymous sends.
4. Grant the role to the intended admin in the SQL editor, preserving other
   metadata (replace the email):

   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
     || '{"role":"admin"}'::jsonb
   where email = 'admin@example.com';
   ```

   Sign out and back in after changing roles. Do not put this role in
   user-editable `user_metadata`. Add the deployed `/admin/` callback URL to
   Supabase Auth's allowed redirect URLs and enable Email authentication and
   Google OAuth.
6. Add **only the public key** as `push.vapidPublicKey=...` in
   `assets/config/app.env`, then rebuild/deploy the production and admin web apps
   using `build_web_all.ps1`. Never put a service-role key or VAPID private key in
   Flutter assets.

Signed-in users opt in/out with the notifications bell on the web home page.
HTTPS (or localhost for development), browser permission, and Web Push support
are required. On iPhone/iPad, install the PWA to the home screen first
(iOS/iPadOS 16.4+). Permission is never requested automatically. Unsupported
browsers and native apps do not display the bell.

The dedicated `push_service_worker.js` uses a `push/` scope under each web
build's base path; it is preserved by startup cache cleanup and receives pushes
without an open app tab. Clicks open an app URL on the same origin and inside
the configured app path. Leaving the optional URL blank opens the app; relative
URLs such as `#/home` are resolved against `PUSH_APP_URL`.

Results distinguish push-service acceptance, failed sends, expired
subscriptions (automatically deleted on HTTP 404/410), and no subscribers.
Acceptance does not guarantee that an offline/disabled device displays the
message. Subscriptions remain active after sign-out; sign in and use the bell
to disable them, or revoke permission in browser settings. Broadcasts are public
announcements, not private/account-specific messages. Notification
payloads are limited to 100 title characters, 1000 message characters, and
3072 UTF-8 bytes including the URL. Broadcasts run synchronously with bounded
concurrency; for large audiences, add a background delivery queue before
exceeding your Edge Function execution limits. A failed/timeout broadcast can
already have sent some messages, so inspect function logs before retrying.

Focused checks:

```powershell
flutter test test/push_notification_panel_test.dart
node --test tool/web_push.test.cjs supabase/functions/send-push/validation_test.ts
deno check --node-modules-dir=none --no-lock supabase/functions/send-push/index.ts
```

## Local App and Player

### Per-user Windows installer (no administrator access)

Native Google sign-in (Windows, Android and macOS) opens the system browser and
returns through `com.comacasaencaplloc.popcorn-flutter://login-callback/`
(hyphen, since underscores are not valid in URI schemes). Add that exact URL
to Supabase **Authentication > URL Configuration > Redirect URLs**. Both
Windows installers register the scheme, and the runner forwards callbacks to
the existing app instance, where Supabase exchanges the code and updates the
session. Install an updated package to apply protocol registration; rebuilding
or hot-reloading alone does not register a development executable.

Debug Windows builds (for example the **Popcorn Windows + Local Server** launch
configuration) register the same scheme under
`HKEY_CURRENT_USER\Software\Classes\com.comacasaencaplloc.popcorn-flutter`
for the running debug executable on startup. Reinstall or repair the installed
app afterwards to point the scheme back at the installed executable. Release or
profile builds run outside an installer still need that key registered manually
with an empty `URL Protocol` string and a `shell\open\command` default value of
`"C:\path\to\popcorn_flutter.exe" "%1"`.
Do not log callback URLs, which can contain authentication credentials.
If both MSIX and Inno copies are installed, Windows may route the protocol to
the other copy; use one installation for authentication testing.

GitHub Actions provides two independent, manually triggered workflows:

- **Package Windows app** builds MSIX/App Installer and deploys its downloads
  through GitHub Pages (including its automatic-update feed).
- **Package Windows app (Inno Setup)** builds the per-user EXE and uploads the
  `popcorn-windows-inno-installer` artifact. It publishes the versioned EXE and
  SHA-256 checksum to the app's `v<version>` GitHub Release.
- The MSIX workflow publishes the versioned MSIX, signing certificate, and
  checksums to that same release, while GitHub Pages continues to host the
  App Installer feed for automatic updates. The release assets also provide
  direct downloads. Re-running either workflow replaces its matching assets.
  Inno updates remain manual. Both workflows require release-write permission
  for their `GITHUB_TOKEN`.

The [Windows downloads page](https://fidoaf.github.io/popcorn_flutter/windows-downloads.html)
links to both installers and explains their different trust/update behavior.
Deploy Pages after adding this page, and run each packaging workflow at least
once to populate its downloads. Inno publication does not deploy Pages or
overwrite the MSIX installer/feed; normal Pages deployments preserve the
existing MSIX files. Both installers are listed under the same versioned
release on GitHub.

The Inno Setup installer installs to `%LOCALAPPDATA%\Programs\Popcorn`, creates a
current-user Start menu shortcut, offers an optional desktop shortcut, and
registers a current-user uninstaller. It includes the local server, Chromium,
and app-local Visual C++ runtime DLLs; no certificate import or elevation is
required. Hosted playback remains the default. Windows SmartScreen may warn
because this test installer is not signed by a trusted publisher.

To build it, install Inno Setup 6 and the Visual Studio C++ build tools, prepare
the server bundle, and run:

```powershell
.\tool\bundle_windows_server.ps1
.\tool\build_windows_installer.ps1
```

If the server bundle is already prepared, omit the first command. The installer
is written to `build\installer\Popcorn-<version>-Windows-x64-Setup.exe`.
The version comes from the release executable. Pass `-SkipBuild` to package an
existing release, `-CompilerPath` for a custom `ISCC.exe` location, or
`-VcRuntimeDirectory` for the Visual Studio x64 `Microsoft.VC143.CRT` directory.
Close Popcorn before upgrading or uninstalling. Uninstall removes installed
files and shortcuts but preserves application preferences. This installer is
separate from the MSIX package; uninstall either copy explicitly if both are
installed.

In VS Code, the **Build Windows Inno Setup installer (local)** and **Build
Windows MSIX (local)** launch configurations build either package. They prepare
the server bundle when it is missing. The MSIX
(`build\installer\Popcorn-<version>-Windows-x64.msix`, built by
`.\tool\build_windows_msix.ps1`) is signed with the msix package test
certificate, exported as `build\installer\Popcorn-test-certificate.cer`. Import
it into **Local Machine > Trusted People** before installing the MSIX.

### Optional bundled Windows server

Windows **Account settings > Use local player server** is off by default.
Enable it and restart the app to use the bundled server at `127.0.0.1:3000`.
Disable it and restart to return to the configured hosted server. The choice
applies to playback providers, Live TV, radio, and watch-provider lookups;
authentication, TMDB, and other internet services still require connectivity.

An explicit `--dart-define=PLAYER_SERVER_URL=...` takes precedence over the saved
local-mode setting. The **Popcorn Windows + Local Server** debug configuration
uses the separately launched Node server and `PLAYER_SERVER_TOKEN`, without
starting the bundled server or using its persisted token.

Local mode first checks server health and its authenticated provider catalogue.
It reuses a compatible server accepting this installation's randomly generated,
persisted token; otherwise it starts bundled Node.js without requiring a system
Node installation. The server binds only to loopback. A different or unauthorized
service on port 3000 is reported, not stopped or replaced. Local startup/runtime
errors offer **Disable local mode and use hosted server** instead of silently
switching backends. The application closes only its own server; the server also
shuts down when its parent's stdin pipe closes.

The Windows packaging workflow bundles Node.js, server production dependencies,
and Chromium for Puppeteer providers. This increases the installer size.
Runtime licenses/notices are retained in the bundle. To prepare a local build:

```powershell
.\tool\bundle_windows_server.ps1
flutter build windows --target lib\main_windows.dart
```

Run the bundler before building (including debug builds using local mode).
It stages files in `build\windows-server`; CMake installs them next to the app
under `local_server`, which MSIX includes. The bundler requires Windows x64
Node.js/npm and network access at build time, verifies the official Node archive
against its published SHA-256, and installs the Chromium version selected by the
locked Puppeteer dependency. It refuses to overwrite a nonempty staging folder;
explicitly remove that generated folder before preparing a fresh bundle.
The packaged app needs neither system Node.js nor system Chrome.

Focused checks:

```powershell
flutter test test\windows_local_server_test.dart test\local_server_settings_test.dart test\media_source_provider_test.dart
node --test server\test\managedServer.test.js
```

The bundled-process test runs only when the staged bundle exists.

Closing a video player restores the application out of playback fullscreen,
including when navigating Back to details. Native WebView and media-kit players
wait for pending fullscreen requests before restoring the window; the web iframe
player exits browser fullscreen when it is removed. Inline playback does not
change the window state when closed.

On Windows, the native video controls and the Cast & info, Back, and Close
overlays hide together after three seconds of inactivity during playback.
Mouse movement, a pointer press, or keyboard input reveals them again; pausing
keeps them visible.

Across platforms, the media-kit and hosted HTML players show a loading indicator
without Play/Pause buttons while loading or buffering, restoring playback
controls once ready. Third-party embedded players manage their own controls.

### GitHub Pages environment configuration

The Pages workflow replaces the built web configuration with the GitHub Actions
`ENV_FILE` secret before publishing. Set that secret to the **complete multiline
contents** of your local `assets/config/app.env`, not just a newly added setting.
In particular, retain `supabase.url`, `supabase.publishableKey`, and
`tmdb.accessToken` when adding `playerServer.token` or `push.vapidPublicKey`.
Only client-safe credentials belong in this file: never include a Supabase
service-role key or a VAPID private key.

Optional `TEST_ENV_FILE` and `ADMIN_ENV_FILE` secrets replace the entire
configuration for their respective builds; when unset, they use `ENV_FILE`.
The workflow rejects missing/empty Supabase settings before uploading the site.
If the published app reports missing Supabase configuration, correct the
appropriate secret in GitHub **Settings > Secrets and variables > Actions**,
then rerun **Deploy static content to Pages**. Changing the secret alone does
not update the existing deployment. No Flutter rebuild is needed when only
these runtime configuration values change.

In VS Code select **Popcorn Web + Local Server** in **Run and
Debug** and press **F5** to launch both processes. This uses the local-only
development token `dev-token` on both sides, with the server on port 3000 and
the web app on port 8080. The app's compile-time token overrides any token in
its environment file. Stopping the compound session stops both processes.
Do not use this development token for a deployed server.

Alternatively, from the project root, start the player server in one terminal:

```powershell
npm --prefix server start
```

Run the Flutter web app in another terminal:

```powershell
flutter run -d chrome -t lib/main_web.dart --web-port 8080 --dart-define=PLAYER_SERVER_URL=http://localhost:3001
```

The app is available at http://localhost:8080 and embeds the local player server.
The launch option overrides hosted `/player` providers and the server used for
Live TV and watch-provider lookups; omitting it keeps the production
configuration unchanged. Restart the app when changing the
option. History still uses the configured Supabase database, so sign in to
test resume persistence.

For an Android emulator, use `http://10.0.2.2:3001` as the player URL. For a
physical device, use your PC's LAN IP and allow access to port 3001 through the
firewall. Native mobile platforms may also require development-only HTTP
cleartext permissions. For web testing, use a local HTTP app rather than
embedding an HTTP player from a deployed HTTPS app.

## Player Server Authorization

### Fly.io deployment

The Fly configuration and Dockerfile are in `server/`; deploy from that
directory so the Docker build context includes the server's `package-lock.json`:

1. Install and authenticate the Fly CLI, then change `app` in `server/fly.toml`
   to an available, globally unique Fly app name if `popcorn-flutter-player` is
   already taken.
2. From the repository root, run:

   ```powershell
   Push-Location server
   fly apps create popcorn-flutter-player
   fly secrets set API_TOKENS="replace-with-a-long-random-token"
   fly deploy
   Pop-Location
   ```

   Use the same app name in `fly apps create` and `server/fly.toml`. Keep the
   token secret; the health endpoint is public, while protected API routes
   require this token.
3. The server will be available at `https://<app-name>.fly.dev`. Point app
   builds at it with
   `--dart-define=PLAYER_SERVER_URL=https://<app-name>.fly.dev`, and update the
   hosted player provider in `assets/config/media_source_providers.json` to the
   same hostname before rebuilding if `/player` playback should use Fly.

The Fly service uses the existing Chromium-enabled image, a 1 GB shared-CPU
machine, HTTPS, and the `/health` check. Machines may stop when idle and start
on the next request.

### Render deployment

In the Render service's **Environment** settings, set `API_TOKENS` to one or
more comma-separated bearer tokens, then redeploy. Multiple tokens allow a
new app token to be deployed before removing the old one. `AUTH_TOKEN` is also
accepted as a single-token fallback. The Render blueprint prompts for
`API_TOKENS`, `ADMIN_TOKENS` (optional), `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; do not put real tokens in source control. Use long random values
(for example, `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`).

Set `playerServer.token=<matching-token>` in the app's environment configuration
(the existing `ENV_FILE`, `TEST_ENV_FILE`, or `ADMIN_ENV_FILE` GitHub secret
for the corresponding deployment). Keep local environment files out of source
control. Alternatively, build or run with
`--dart-define=PLAYER_SERVER_TOKEN=<matching-token>`; a non-empty build-time
value overrides the environment-file value. This applies to all Flutter
targets, including the existing web build scripts and Windows packaging.
Restart the app after changing its environment file; rebuild native packages
to distribute an updated file or compile-time value.

Use `--dart-define=PLAYER_SERVER_URL=https://your-service.onrender.com` when
overriding the configured player host. Restart/rebuild after changing a
compile-time value.

**Admin-only settings:** `/settings` (GET and PUT) accepts only administrators:
the signed-in user's Supabase access token is sent as the bearer token and the
server verifies it with Supabase Auth, requiring the trusted
`app_metadata.role = "admin"` role (see *Admin Web Push Notifications*). Set
`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as **server** environment
variables (on Fly.io, `fly secrets set SUPABASE_URL=... SUPABASE_PUBLISHABLE_KEY=...`).
Playback tokens receive `403`, and the endpoint is unavailable to everyone when
neither Supabase verification nor `ADMIN_TOKENS` is configured.

**Never put an administrative credential in `ENV_FILE`, `TEST_ENV_FILE`,
`ADMIN_ENV_FILE`, `--dart-define` values or any other client build input.** The
Pages workflow publishes those files as public web assets, so anyone could read
it. `ADMIN_TOKENS` (comma-separated, server-side only) remains for non-browser
callers such as `curl`; use values different from `API_TOKENS`. The bundled
Windows server generates a per-install token in memory and uses it for both
roles. The obsolete `playerServer.adminToken` and `PLAYER_SERVER_ADMIN_TOKEN`
settings are ignored; remove them from your secrets and rotate any
`ADMIN_TOKENS` value that was previously published.

Radio stations appear below Live TV at the bottom of the home page. The
authenticated `GET /radio` endpoint fetches up to 60 popular, working stations
from [Radio Browser](https://api.radio-browser.info/) and caches them for an hour.
The server discovers and randomizes API mirrors using Radio Browser's DNS SRV
records and retries other mirrors on upstream errors. No API key is needed;
the app uses its existing player-server bearer token.
The radio header has a searchable country selector with flags and localized
names (English, Spanish, Catalan), initially set to "All countries". Selecting
a country requests `/radio?country=ES`, filtering Radio Browser before its
60-station limit. Country choices come from Radio Browser's full country-code
directory, not just the initial stations. Clearing restores all countries.
Home search includes a **Radio stations** chip. Station names are searched
case-insensitively via `/radio?q=...`, forwarded to Radio Browser's name search
before the 60-result limit. Typing is debounced; results open the radio player.
Radio search has independent state from the home row's country selection and
includes clear, empty, error and retry states.
Country lists and per-country/search results are cached for an hour (up to 32 result
sets); radio and Live TV country selections are independent.
Station cards show the station logo (or a radio placeholder), name and country.
Opening a card navigates to `/radio/{stationUuid}`, with play/pause and volume
controls powered by media-kit. Playback stops when leaving this page.
Deep links resolve station metadata independently of the home row.
On Play, `GET /radio/play?station={stationUuid}` resolves the stream and reports
the listening click using Radio Browser's `/json/url` endpoint; browsing does
not report clicks. Pausing and resuming does not report another click.
Loading, empty, error and retry states are localized in English, Spanish and
Catalan. Streams play directly: browser codec, mixed-content, CORS and regional
restrictions can still prevent individual stations from playing.

Live TV uses `GET /live-tv` on this same player server. The server fetches and
caches the iptv-org catalogue for six hours, and the app sends the configured
player-server bearer token with catalogue requests. Channel logos come from
iptv-org's `logos.json` URL field, matched to the stream's channel and feed
(falling back to a channel-wide logo). Within each match, current logos are
preferred, then horizontal and white variants for the dark cards. The app
renders SVG and raster logo URLs.
When iptv-org labels the selected stream as `Geo-blocked`, channel cards show
a localized geographic-restriction warning and details explain that playback
may be unavailable in your location. This is upstream metadata, not a check
of your location; playback remains available to try. Missing labels do not
guarantee worldwide availability.
Details also show the selected feed's published broadcast area from
`feeds.json`, resolving countries, regions, subdivisions, and cities using
iptv-org metadata. Country names follow the app language; other place names
use their published names (unrecognized area codes are shown as-is).
Broadcast areas are not treated as streaming allowlists. For geo-blocked streams,
details show "May be restricted to [channel country]" using a localized country
name, explicitly marked as inferred rather than verified. If the channel has
no country, details state that exact geographic restrictions are not provided.
No area is inferred from the channel's country or a different feed.
The channel card opens `/live-tv/{channelId}` for details; its separate Play
button opens `/live-tv/{channelId}/watch` directly. The Live TV header's country
selector shows country flags and names in the app's language (English,
Spanish, or Catalan) and supports case-insensitive searching
by country name or two-letter code. Typing only filters the menu; choosing an
entry applies the channel filter. It starts with no country selected
("All countries"); selecting a country filters the server's full cached
catalogue before the 60-channel row limit. Choosing "All countries" clears the
filter. Available countries come from channels with streams, not just the
initial row.
Home search also offers a **Live TV** choice chip alongside Movies and TV
Series. Channel names and IDs are searched case-insensitively across the full
catalogue via `/live-tv?q=...`, before the 60-result limit. Search uses its own
state, independent of the home row's country selection. Channel results retain
separate Details and Play actions.
Details include an EPG at the bottom, loaded via the authenticated `/live-tv/epg?channel={channelId}`
endpoint. EPG data comes from [IPTV-EPG Guides](https://iptv-epg.org/guides).
The server discovers the site's published country-specific XMLTV links and
selects the channel's country guide, cached for 15 minutes. It matches an exact
channel/feed XMLTV ID first, then a channel ID, then a unique display name
(ignoring the guide's country prefix). Ambiguous name matches are not merged.
The country guide directory is cached for six hours.
Country guides are parsed incrementally, retaining up to 100 current/upcoming
programmes per XMLTV channel rather than caching the entire XML document.
Programme times use the viewer's local timezone. Channels without a published
guide or current listings show an explicit unavailable message; source failures
show a retry action.
Restart the Node server
after updating its code. If `/live-tv` returns 401, ensure the app's
`playerServer.token` or `PLAYER_SERVER_TOKEN` matches a token in the server's
`API_TOKENS`; no authentication exemption is required.

The app sends `Authorization: Bearer <token>` to `/watch-providers` and to
`/session`. The latter returns a random playback credential used in URLs
because browser iframes and native HLS requests cannot consistently attach
custom headers. Player navigation, manifests, segments, encryption keys,
and subtitles retain that session; the configured bearer token is not put
in their URLs or forwarded to upstream providers. Sessions expire after
30 minutes without a server request and are lost on server restart. Reopen
playback to obtain a new session after expiry or redeployment. Treat session
URLs as credentials as well.

All server routes require authorization except `/health`, `/favicon.ico`,
and CORS preflight (`OPTIONS`). Missing/invalid credentials return HTTP 401.
Without `API_TOKENS` or `AUTH_TOKEN`, authorization remains disabled for local
development. Deploy the updated server and app together when enabling it.

**Client tokens are not secrets:** users can extract tokens from distributed
native apps and web builds. This is a shared server access gate, not per-user
authentication. Use HTTPS in production and never reuse an administrative or
third-party API credential for this token.

## Cross-device Resume

Watch history stores the playback position, provider, source, audio language,
and subtitle selection in Supabase for the active profile. Sign in with the
same account and select the same profile on another device to resume. The app
reloads cloud history when opening playback. Changes to settings and completed
seeks are saved immediately; normal progress is saved every five seconds and
on pause. Completed videos resume from the beginning.

Deploy both the Flutter app and the player server. The existing profile-scoped RLS policies and unique key on
`(profile_id, media_type, media_id)` are required. No Realtime publication is
needed. History writes update one title rather than replacing the entire list.

Playback settings use individual columns: `playback_provider`, `playback_source`,
`audio_language`, `subtitle_selection`, `subtitle_delay_seconds`, and `position_seconds`. Position is a
nonnegative, finite number of seconds. A null subtitle selection means no saved
choice; an empty string means subtitles are off. Older app versions that write
removed columns must be upgraded as well.

The signed subtitle offset is saved with the language and subtitle selection for each profile and title, including
half-second adjustments. Positive values delay subtitles; negative values
advance them. Existing entries default to zero. Both the native and hosted
players restore the offset on resume and carry it forward with language
preferences when moving to another episode.

History stores only ownership, media identity, episode, playback settings,
position, completion, and timestamp. Display metadata is loaded from the catalog and cached in memory by media type
and ID. If the catalog is unavailable, entries still retain their resume state
and display their media ID until a later lookup succeeds.

### Finished titles

A movie, or the latest released episode of a series, counts as watched once it
ends, reaches its end credits, or passes 90% of its runtime. The app then sets
`completed_at` on the history row. Completed titles leave the home **Continue
Watching** row but stay in the history list, marked **Watched**; that list also
offers **Mark as watched** for titles finished elsewhere. On the details page a
completed title shows **Watch again**, which restarts a series at S1 · E1. When a
completed series airs a newer episode (e.g. a returning series' next season),
it returns to Continue Watching and the button shows **New episodes**, starting
at the first unwatched one. Starting any other playback clears `completed_at`.

This requires a nullable column on the existing table:

```sql
alter table public.watch_history add column if not exists completed_at timestamptz;
```

The server player replaces the browser's native video controls with its own
control bar below the video: a seek slider, play/pause, **10 seconds back /
forward**, mute and volume, elapsed / total time, and on the right **Next
episode**, the playback settings buttons **Provider & source**, **Language &
subtitles** (including subtitle timing), **Quality** and **Playback speed**
(0.5×–2×, kept across source switches), plus **Picture-in-picture** (where the
browser supports it) and **Fullscreen**. Clicking the picture plays/pauses (or
closes an open settings panel) and double-clicking toggles fullscreen.
Opening one settings panel closes the others. Below 1280 px wide the labelled
buttons collapse to icons, and below 600 px the volume slider is hidden.

The seek bar shows the buffered range, highlights known recap, intro and credits
segments from IntroDB, and previews the target time on hover together with a
**thumbnail** of that moment (decoded from a hidden, muted, lowest-quality copy
of the stream that is only loaded once the viewer hovers the seek bar). The
**Quality** panel also offers a **Picture** setting (Fit, Fill/crop to remove
black bars, Stretch; remembered, `Z` cycles it) and the **Playback** panel adds
a **Sleep timer** (end of this video, which also turns off next-episode autoplay,
or 15–90 minutes of wall-clock time); the speed button shows ☾ while it is set.
On touch screens a tap toggles the controls, double-tapping the left or right
third seeks 10 seconds back or forward (repeated taps keep seeking), double-tapping
the centre toggles fullscreen, and swiping vertically on the right or left
half adjusts volume or brightness while a horizontal swipe scrubs (up to two
minutes across the full width). Clicking the time
display switches between elapsed and remaining time. The **Language & subtitles**
panel also offers an **Audio track** selector when the stream has several audio
tracks, and subtitle **size**, **background** and **position** (Raised lifts them
higher). The hosted player draws subtitles in its own overlay (text tracks stay in
the browser's hidden mode and only supply cue timing), because native cues are
pinned to the bottom of the video box, under the overlaid fullscreen control bar.
The overlay understands WebVTT/SRT markup (`<i>`, `<b>`, `<u>`, `<s>`,
`<font color>`, `<c.yellow>`) and the common ASS/SSA override tags that converted
subtitles carry: positions on the numeric-keypad grid (`{\an1}`–`{\an9}` and legacy
`{\a…}`, e.g. `{\an8}` for top centre), `\i`, `\b`, `\u`, `\s`, `\c`/`\1c` colours,
`\r`, and the `\N`, `\n`, `\h` escapes. Effects it cannot reproduce (`\pos`,
`\move`, `\frz`, `\fad`, `\blur`, fonts, borders, alpha) are removed rather than
shown as text. media_kit converts the same tags in downloaded or uploaded
subtitles to WebVTT italics/bold/underline and line breaks and strips the rest.
In fullscreen the subtitles sit just above the control bar while it is visible
and return to the bottom when it hides; media_kit does the same whenever its
overlaid controls are shown. The last audible volume, subtitle appearance and the
time format are remembered in the browser's local storage; mute is not, so muting
(or dragging the volume to zero) keeps the previous level and every video starts
with sound at it. The player
publishes title, play/pause, seek and next-episode actions to the Media Session
API (media keys, OS media overlays and lock screens). A **Cast** button appears
when the browser's Remote Playback API (Chromecast in Chrome, AirPlay in Safari)
reports an available device for the current source; Chrome cannot cast
hls.js/Media Source streams, so most HLS sources won't offer it there.

Keyboard shortcuts (active once playback has started; ignored while a form control
or slider has focus or a settings panel is open):

| Key | Action |
| --- | --- |
| Space / K | Play / pause |
| Left / J, Right / L | Back / forward 10 seconds |
| Up / Down | Volume up / down 5% |
| M | Mute / unmute |
| F | Fullscreen |
| 0–9 | Jump to 0–90% of the video |
| Z | Cycle picture fit (Fit / Fill / Stretch) |
| , / . | Previous / next frame (pauses playback) |
| Shift + , / Shift + . (`<` / `>`) | Slower / faster playback |

The **Playback** panel also has **frame back / forward** buttons, a **Screenshot**
button that saves the current frame as a PNG named after the title and time
(cross-origin sources that don't allow CORS cannot be captured), and, when the app
supplies a public link, **Share this moment**, which copies a
`https://fidoaf.github.io/popcorn_flutter/#/watch/...&t=<seconds>` link; opening it
starts playback at that time (the `t=` value overrides the saved resume position).
The **Language & subtitles** panel offers **Audio sync** in 50 ms steps up to
2 seconds. The browser can only hold the sound back (Web Audio delay), so use it
when the voice comes before the picture; it is hidden for embedded providers.

Playback controls stay usable while buffering
and are hidden until the user starts playback or after a fatal error. Status
messages (connecting, errors and **Retry**) appear inline in the bar rather than
in a separate row, and progress messages such as "Ready to play" clear once
playback has started. Redirect-only providers stay embedded inside this shell
so the provider selector remains available; their bar shows only the settings buttons, and the Quality button is hidden. Their language and subtitle
preferences are forwarded through the configured embed URL; actual support
depends on the provider. Source and quality selection remain inside the
external player when it does not expose a track API. Sites that block framing
cannot be embedded by this shell.

The hosted player and native player support session capture. Sources and
subtitles are matched against fresh catalogs instead of reusing expired IDs.
Unavailable sources fall back to automatic selection. External embedded
players without an event API cannot report their internal settings or position.
Uploaded local subtitle files are not transferred to other devices. Cloud
sync requires a network connection; simultaneous sessions use the last
successful write. Abrupt termination may lose the latest few seconds.

## Skip Intro and Next Episode

The hosted HTML player and media_kit player use the free
[IntroDB API v4](https://theintrodb.org/docs) to display floating **Skip intro**
buttons during known intro segments and **Next episode** buttons during
credits. The hosted player also shows **Skip recap** during IntroDB recap
segments. Both players show **Skip preview** during "next time on…" preview
segments (when the preview runs to the end, it advances to the next episode if
there is one) and a **Watch credits** button beside the Next episode prompt that
hides it and cancels autoplay and the end-of-video advance for that episode.
If credits timestamps are unavailable, Next episode appears during the
last 20 seconds of a TV episode, provided a released next episode exists.
Requests include the media ID, season/episode, and actual video
duration in milliseconds to identify the release. No IntroDB API key is needed.
Both players request `/v4/media`. TMDB (or IMDb for hosted sources) identifiers
remain supported request parameters; v4 responses identify media by `tvdb_id`.
The players read the unchanged segment arrays without depending on a response
TMDB ID. TV requests retain the catalog's season/episode numbering, which v4
resolves from the supplied provider ID; no media-server display-order override
is applied.
The hosted player uses the server's `/introdb` endpoint; deploy the updated
player server together with the app.

Next episodes are verified against the catalog, including season rollover,
and unreleased episodes and series finales have no next-episode button.
The button reads **Next season** when the target is in a later season, and
**Next episode** when it is in the current season.
Advancing replaces the current watch route, including its browser history
entry, so Back returns directly to the page that opened playback.
Besides the floating button near the end, both players offer a permanent
**Next episode** / **Next season** toolbar button whenever a verified next
episode exists, so viewers can advance at any point.
While watching a series, an **Episodes** button next to **Cast & info** opens an
in-player episode list (seasons as chips, specials last, with stills, runtime
and synopsis). The current episode is marked **Now playing**, unaired episodes
are disabled, and choosing another one replaces the watch route after the
current progress is saved, in both the hosted and media_kit players.
In the hosted player, when the floating Next episode button appears a
"Next episode in 10 s" countdown starts (it pauses with playback and resets if
the viewer seeks back out of the credits); **Cancel** stops autoplay for the
current episode. Reaching the end of the video advances immediately unless
autoplay was cancelled.
Advancing starts the next episode at zero while retaining playback preferences
and updating watch history. The hosted next-episode action requires the app
to supply the verified next season/episode. Missing intro timestamps hide
Skip intro; missing credits use the last-20-second fallback. API failures are
reported without stopping playback.
External provider iframes without a playback/seek API cannot use these controls.

The hosted player's **Fullscreen** / **Exit fullscreen** button expands the
whole player container, keeping Skip intro, Next episode and the control bar
available. In fullscreen the control bar overlays the bottom of the picture.
In both fullscreen and windowed playback the bar and the mouse cursor hide
after three seconds of inactivity while the video is playing, and reappear on pointer movement,
touch, or keyboard interaction. It remains visible while paused, keyboard-focused, or while a settings panel is open;
the skip buttons are unaffected.

media_kit offers 10-second seeking through its centre and bottom-bar
buttons. Its bottom bar also has **Language & subtitles** (audio tracks,
subtitles, subtitle size/background/position and timing), **Quality** and a
**playback speed** button (0.5×–2×); narrow bars drop the duplicate
seek buttons and volume slider. It mirrors the hosted player's other features:
seek bar with buffered range, hover time preview and IntroDB recap/intro/credits
markers; tap the time to switch to remaining time; **Skip recap**; the
10-second next-episode countdown with **Cancel** (and immediate advance at the
end); a mouse click toggles playback and a double click toggles fullscreen; the
pointer hides with the controls; and the same keyboard shortcuts as the hosted
player (including `Z`). It also offers seek-bar **thumbnails** on hover (from a
second, muted media_kit player that opens the stream at its lowest HLS bitrate
without audio and uses fast keyframe seeks), the **Picture** fit setting in the
Quality sheet, the **Sleep timer** in the speed sheet, and the same touch
gestures: tap toggles the controls, double-tap the left/right third seeks 10
seconds, double-tap the centre toggles fullscreen, and swipes adjust volume
(right), brightness (left) or scrub (horizontal). The last audible volume, subtitle
appearance, picture fit and the time format persist through `shared_preferences`
(mute is not remembered, as in the hosted player).
The Language sheet adds **Audio sync** (mpv `audio-delay`, ±2 s in 50 ms steps, so
it can also play the sound earlier), `,` / `.` step frames with mpv's frame
stepping, and the speed sheet has **Frame** buttons plus **This moment**:
**Screenshot** (saved through a file dialog, or shared on mobile) and **Share**
(copies the same `t=` watch link to the clipboard).
Picture-in-picture, Media Session/OS media controls and casting are not
available in the media_kit player. media_kit keeps the buttons in its
fullscreen window too. Browsers limited to native video-only fullscreen
(such as older iOS versions) cannot display HTML overlays there; use inline
playback for these buttons on those browsers.
