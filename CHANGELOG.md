# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.11.4]

### Changed
- Installed web app (PWA): opening an app link while the app is already open now focuses the existing window and opens the linked page there, while launching from the app icon keeps the current screen instead of reloading.

## [1.11.3]

### Changed
- Hosted player: during in-app (embedded) playback, the title, status and control bar overlay the picture and fade with the controls, as in fullscreen, so the video uses the whole frame.

### Fixed
- Hosted player: the fullscreen button now works on iPhone Safari by falling back to the native video fullscreen player.

## [1.11.2]

### Added
- Finished titles: a movie, or the latest released episode of a series, is marked as watched once it ends, reaches its credits or passes 90% of its runtime. Watched titles leave Continue Watching but stay in the history list, marked **Watched**, and the history list offers **Mark as watched**. Requires the nullable `watch_history.completed_at` column (see README).
- The details page shows **Watch again** for a finished title (series restart at S1 · E1) and **New episodes** when a finished series has aired more since, which returns it to Continue Watching and starts at the first unwatched episode.
- Picture-in-picture in the hosted player on iOS (background audio mode and inline PiP enabled for the web view).

### Changed
- Hosted player: status and error messages moved from the control bar to the top-right corner, opposite the title, so the controls fit on a single row; in fullscreen the title and status overlay the top of the picture and fade with the controls.
- Hosted player: the fullscreen button is now an icon with an `F` shortcut tooltip.

### Fixed
- Hosted player: IntroDB outages (5xx/429) no longer show a raw "IntroDB request failed (502)" error; the player says skip controls are temporarily unavailable and retries in the background (after 15 s and 60 s), enabling them once IntroDB recovers.
- Hosted player: subtitles are no longer oversized in portrait; they scale with the letterboxed picture height (with a 14 px minimum) instead of the whole player area.
- Hosted player: the close button sits in the top-right corner on narrow screens instead of being pushed down beside the Cast & info and Episodes buttons.
- Hosted player: the picture-in-picture button is hidden where WebKit reports PiP as unsupported.

## [1.11.1]

### Fixed
- The web app manifest and generated icons use the app's dark theme colour instead of placeholder values.
- Generated web builds in `docs/` are no longer line-merged by git, which could corrupt `main.dart.js`.

## [1.11.0]

### Added
- Video players can skip 10 seconds back or forward (hosted player control bar buttons and Left/Right arrow keys; media_kit bottom bar).
- A permanent Next episode / Next season button in both players whenever a verified next episode exists.
- Hosted player: playback speed (0.5×–2×), picture-in-picture, click-to-pause and double-click fullscreen on the picture, and YouTube-style shortcuts (F, M, Up/Down volume, J/L, 0–9, `<`/`>`).
- Hosted player: seek bar with buffered range, hover time preview and IntroDB segment markers; elapsed/remaining time toggle; Skip recap; a 10-second next-episode autoplay countdown with Cancel (and immediate advance at the end); remembered volume (the last audible level; every video starts unmuted) and time format; audio track selection; subtitle size, background and position; Media Session integration; and a Cast/AirPlay button when the browser reports a device.
- media_kit player: playback speed, seek-bar hover preview and segment markers, remaining-time toggle, Skip recap, next-episode autoplay countdown, click-to-pause/double-click fullscreen, hidden idle cursor, the hosted player's keyboard shortcuts, subtitle size/background/position, and remembered volume (last audible level, never muted on start), subtitle and time preferences.
- Both players: seek-bar thumbnail previews, touch gestures (double-tap left/right to seek, double-tap centre for fullscreen, swipe for volume, brightness and scrubbing), Fit / Fill / Stretch picture modes (`Z` to cycle, remembered), and a sleep timer (end of video or 15–90 minutes).
- An in-player **Episodes** picker next to Cast & info lists the series' seasons and episodes and jumps to the chosen one.
- Both players: **Skip preview** during IntroDB "next time on…" segments and **Watch credits** to dismiss the next-episode prompt and autoplay; audio sync (audio delay in 50 ms steps, in the Language & subtitles panel); frame-by-frame stepping (`,` / `.` while paused, and buttons in the speed/Playback panel); **Screenshot** of the current frame as a PNG; and **Share this moment**, which copies a public watch link with `t=` so the app opens playback at that time.
- Clickable cards, rows and buttons on desktop and web show a pointer cursor.

### Changed
- The hosted player's control bar and cursor now also auto-hide during windowed playback, not only in fullscreen.
- The hosted player replaces the browser's native video controls with its own control bar (seek slider, play/pause, ±10 s, volume, time, next episode, settings and fullscreen); the bar stays usable in fullscreen and while buffering, and Space/K toggles playback.
- The hosted player's single settings gear is replaced by separate **Provider & source**, **Language & subtitles** and **Quality** buttons in that control bar; media_kit splits its menus into **Language & subtitles** and **Quality**.
- The server `/settings` endpoint now requires an administrator: the app sends the signed-in user's Supabase session, which the server verifies for the trusted `admin` role (set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` on the server). Playback tokens receive `403`. `ADMIN_TOKENS` remains server-side only; `playerServer.adminToken` is no longer read, so no admin secret is published with web builds.
- media_kit stream racing picks the first source that validates instead of waiting for a higher-ranked one.
- The Pages workflow rejects app environment secrets that contain admin tokens, and the web build scripts abort when a Flutter build fails.

### Fixed
- Saving favorites reconciles rows (insert, reorder, then delete) and serializes concurrent saves, so a failed save no longer clears existing favorites.
- media_kit player: unmuting restores the previous volume instead of staying silent.
- Subtitles no longer render underneath the player controls: the hosted player now draws them in its own overlay and lifts them above the control bar while it is shown in fullscreen (multi-line cues included); media_kit lifts them whenever its controls are visible.
- ASS/SSA override tags in subtitles (e.g. `{\an8}`, `{\i1}`, `\N`) are no longer shown as text: the hosted player honours positions, italic/bold/underline/strikeout and colours and drops unsupported effects; media_kit converts the basic styles and strips the rest.
- Long HLS playback no longer loses proxied segments: resources from the same playlist share a lease that is renewed on every request.
- Concurrent scrapes share a single Chromium launch instead of starting several browsers.

## [1.10.11]

### Fixed
- Player close, cast/info, settings and fullscreen buttons now hide after 3 seconds of inactivity while playing on all platforms, not only Windows.

## [1.10.10]

### Changed
- VidSrc.buzz playback falls back to per-server playback and the "last resort" server list when the race endpoint fails, and lists those extra servers as sources.
- VidSrc.buzz streams are validated by probing the first HLS segment, and segments bypass the slow relay by fetching the upstream origin directly when possible.
- Updated the Dart SDK to 3.13.7.

### Fixed
- Invalid IntroDB segments are skipped individually instead of disabling every skip control.
- Media-kit player now retries on HLS fragment load errors.
- OnlyPelis title lookups no longer fail with TMDB 403 responses.

## [1.10.9]

### Changed
- Remember the last selected profile locally per user and account, with the account default as a fallback.

## [1.10.8]

### Added
- Authenticated player settings page to edit server-side media providers and the default provider.

### Changed
- Provider configuration updates take effect immediately without restarting the player server.

## [1.10.7]

### Changed
- Consolidated media source definitions in the shared server configuration and removed duplicate app/web copies.

## [1.10.6]

### Changed
- Updated configured media source endpoints.

## [1.10.5]

### Fixed
- Improved web update detection when version values contain surrounding whitespace.

## [1.10.4]

### Added
- Account setting to choose and persist the default media provider.

## [1.10.3]

### Added
- Per-profile home settings to show or hide movie, TV, trailer, Live TV, and radio sections.
- Fly.io deployment configuration for the player server.

## [1.10.2]

### Changed
- Player controls now hide during inactivity on Windows and reappear on input; paused controls remain visible.
- Media-kit and hosted players show a loading indicator while playback starts or buffers.
- Windows installers stop the bundled player server before upgrading or uninstalling.

## [1.10.1]

### Changed
- Updated intro and credits timestamp lookup to IntroDB API v4.
- Windows release workflows now use the updated Flutter SDK and display the app version on the downloads page.
- Windows downloads now link to versioned GitHub Release assets for both installer formats.

## [1.10.0]

### Added
- Windows MSIX and per-user installers with an optional bundled local player server.
- Native Windows Google sign-in callback handling.

### Changed
- Windows account settings can switch between local and hosted player servers.

## [1.9.3]

### Added
- Radio station-name search in the home search overlay, alongside movies, TV series, and Live TV.

### Changed
- Radio search now filters upstream results and caches them by search query and country.

### Fixed
- Closing playback now exits fullscreen reliably across supported players.

## [1.9.2]

### Added
- Radio station browsing with country filtering, station details, and playback controls.
- Radio Browser-backed station discovery with cached country lists and station catalogues.

### Changed
- Added Radio to the home page below Live TV.

## [1.9.1]

### Added
- Email and password sign-in alongside Google authentication.
- Account setting to choose the streaming availability region or use the device region.
- Saved subtitle timing preferences that are restored with playback sessions.

### Changed
- Live TV details now show localized country and broadcast-area information, including geo-restriction notices when available.
- Improved home-feed labels for newly released series and seasons.

## [1.9.0]

### Added
- Live TV channel browsing with country filters, search, programme guides, and playback.
- Fullscreen playback controls for skipping intros and moving to the next episode.
- Subtitle timing adjustment and automatic retries for playback load errors.

### Changed
- Improved player overlays and fullscreen behavior across supported platforms.

## [1.8.1]

### Changed
- Added validation for required Supabase configuration before GitHub Pages deployment.

## [1.8.0]

### Added
- Web push notifications for opted-in browsers.
- Admin console for sending push notifications to web and PWA users.

## [1.7.1]

### Added
- Web app installation prompt with browser-specific instructions.
- Home-feed badges for new movies, series, and seasons.

### Changed
- Enriched and cached TV series release metadata used by the home feed.
- Improved player close-button placement on narrow screens.

## [1.7.0]

### Added
- Intro and credits skip controls using IntroDB timestamps.
- Next-episode playback for TV series.
- Playback-session resume, including position and provider, source, language, and subtitle preferences.

### Changed
- Improved web update detection using the version embedded in the running build.

## [1.6.3]

### Added
- Playback settings for provider, language, source, quality, and subtitles in the hosted player.
- A close control for the hosted player.

### Changed
- Improved player startup and playback controls.

## [1.6.1]

### Added
- JustWatch links to regional streaming providers.

### Changed
- Improved watch-history synchronization and media detail provider presentation.

## [1.6.0]

### Added
- Playback-session details to watch history, enabling playback preferences and progress to be restored.

### Changed
- Improved watch-history loading, updates, and persistence.

## [1.5.3]

### Added
- Person detail pages with biographies, personal details, and notable credits.
- Regional streaming provider availability on media detail pages.
- Provider selection in the integrated media player.

### Changed
- Updated home search to expand in place and remain accessible while browsing.

## [1.5.2]

### Fixed
- Fixed soft keyboard handling in home search.

## [1.5.1]

### Added
- Trending trailers section on the home page.
- App version display in the landing and browse page footers.

### Changed
- Added loading feedback to the hosted player.

## [1.5.0]

### Changed
- Improved login profile selection and logout navigation.
- Simplified media details presentation.
- Separated Windows packaging from web deployment.

## [1.4.0]

### Added
- Expanded media-source providers, including user-selectable playback sources.

### Changed
- Updated media provider deployment and server configuration.

## [1.3.0]

### Added
- Rich details on the media details page.
- Integrated media player, including a proof-of-concept player that opens in a new tab.
- Windows installer support and subtitle track selection in the hosted player.
- Node.js backend server with Docker support for containerized deployment.
- Extraction handling via a dedicated `/proxy-m3u8` endpoint with a total extraction timeout.

### Changed
- Improved in-app navigation.
- Refactored server logic and simplified the `/player` endpoint.
- Reduced server memory usage with a smaller base image in the Dockerfile.
- Changed the default media provider.
- General stability and usability improvements.
- Added heavy server-side logging for easier diagnostics.

## [1.2.0]

### Added
- Multi-profile accounts with avatar customisation and per-device profile selection.
- Prime-like home feed experience.
- Updated banner and refreshed home layout.

### Fixed
- Avatar profile switching.
- Missing startup error configuration in the main entry files.

## [1.1.0]

### Added
- User authentication and login page (Supabase-based sign in).
- Landing page and dedicated home page.
- Admin dashboard.
- Share functionality with a share button.
- Privacy Policy and Terms & Conditions.
- Google site verification process.
- Separate test environment with GitHub Pages deployment.

### Changed
- Authenticated users are taken straight to the home screen.
- Improved provider configuration and login design.

### Fixed
- Sign-in redirect via Supabase.
- Share registrant and share button issues.
- Sign-in error message display.

## [1.0.0]

### Added
- Initial Flutter application across web, Android, iOS, macOS and Windows targets.

### Changed
- Multiple web-focused improvements and restrictions.
- Blocked new windows (ads) and applied additional web restrictions.
- Updated theme color for web.
