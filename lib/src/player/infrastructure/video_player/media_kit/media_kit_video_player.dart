import 'dart:async';
import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';
import 'package:popcorn_flutter/src/player/domain/fullscreen_controller.dart';
import 'package:popcorn_flutter/src/player/domain/media_source.dart';
import 'package:popcorn_flutter/src/player/domain/playback_session.dart';
import 'package:popcorn_flutter/src/player/domain/playback_session_scope.dart';
import 'package:popcorn_flutter/src/player/domain/video_player.dart';
import 'package:popcorn_flutter/src/player/infrastructure/intro_db.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/autoplay_countdown.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/player_preferences.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/resume_store.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/seek_thumbnail_preview.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/subtitle_format.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/stream_racer.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/stream_resolver.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/vidsrc_resolver.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/player_fullscreen_scope.dart';
import 'package:popcorn_flutter/src/player/view/player_controls_scope.dart';
import 'package:popcorn_flutter/src/player/view/player_play_pause_button.dart';
import 'package:share_plus/share_plus.dart';

/// A native [VideoPlayer] built on `media_kit`, offering an alternative to the
/// WebView-based player.
///
/// It plays the [source] stream directly (HLS or progressive) with a custom
/// control surface and replicates the reference HTML player's behaviour:
/// fastest-source racing across [alternates], resume-from-position prompts, and
/// quality/audio/subtitle track selection.
final class MediaKitVideoPlayer extends VideoPlayer {
  const MediaKitVideoPlayer({super.key, required super.source, required this.fullscreenController, this.alternates = const <Uri>[], super.onUrlChanged});

  final FullscreenController fullscreenController;

  /// Additional stream URLs to race against [source] before playback; the
  /// fastest validated candidate wins. Empty means "play [source] directly".
  final List<Uri> alternates;

  @override
  Widget build(BuildContext context) {
    final scope = PlaybackSessionScope.of(context);
    return PlayerFullscreenScope(
      controller: fullscreenController,
      builder: (context, controller) => _MediaKitPlayer(
        source: source,
        fullscreenController: controller,
        alternates: alternates,
        onUrlChanged: onUrlChanged,
        initialSession: scope?.initial,
        onSessionChanged: scope?.onChanged,
        mediaId: scope?.mediaId,
        season: scope?.season,
        episode: scope?.episode,
      ),
    );
  }
}

class _MediaKitPlayer extends StatefulWidget {
  const _MediaKitPlayer({
    required this.source,
    required this.fullscreenController,
    required this.alternates,
    this.onUrlChanged,
    this.initialSession,
    this.onSessionChanged,
    this.mediaId,
    this.season,
    this.episode,
  });

  final MediaSource source;
  final FullscreenController fullscreenController;
  final List<Uri> alternates;
  final ValueChanged<Uri>? onUrlChanged;
  final PlaybackSession? initialSession;
  final ValueChanged<PlaybackSession>? onSessionChanged;
  final int? mediaId;
  final int? season;
  final int? episode;

  @override
  State<_MediaKitPlayer> createState() => _MediaKitPlayerState();
}

class _MediaKitPlayerState extends State<_MediaKitPlayer> {
  static bool _mediaKitReady = false;

  late final Player _player;
  late final VideoController _controller;
  final _subscriptions = <StreamSubscription<dynamic>>[];

  late PlayerControlsController _controls;
  bool _ownsControls = true;
  bool get _controlsVisible => _controls.value;

  Duration _position = Duration.zero;
  Duration _duration = Duration.zero;
  Duration _buffer = Duration.zero;
  Media? _activeMedia;
  int _loadErrorRetries = 0;
  bool _loadErrorRetryInProgress = false;
  bool _loadErrorRetryExhaustionLogged = false;
  bool _hasLoadedMedia = false;
  String? _loadErrorDuringRetry;
  bool _playing = false;
  bool _buffering = true;
  bool _loadingSource = true;
  bool get _loading => _loadingSource || _buffering;
  double _volume = 1;
  bool _muted = false;
  bool _hasStartedPlayback = false;
  double? _scrubTarget;
  double? _hoverFraction;
  double _rate = 1;
  PlayerPreferences _prefs = const PlayerPreferences();
  late final AutoplayCountdown _autoplay;
  PlaybackSessionScope? _sessionScope;
  final _focusNode = FocusNode(debugLabel: 'MediaKitPlayer');
  SeekThumbnailPreview? _thumbnails;
  String? _gestureLabel;
  Alignment _gestureAlignment = Alignment.center;
  Timer? _gestureTimer;
  double _brightness = 1;
  _TouchSwipe? _swipe;
  Offset? _doubleTapPosition;
  PointerDeviceKind? _doubleTapKind;
  Timer? _sleepTimer;
  DateTime? _sleepDeadline;
  bool _sleepAtEnd = false;
  String? _sleepSelection;
  bool _creditsDismissed = false;
  Duration _audioDelay = Duration.zero;
  static const _audioDelayStep = Duration(milliseconds: 50);
  static const _audioDelayLimit = Duration(seconds: 2);
  bool get _sleepActive => _sleepAtEnd || _sleepDeadline != null;

  static const _sleepOptions = <(String?, String)>[
    (null, 'Off'),
    ('end', 'End of this video'),
    ('15', '15 minutes'),
    ('30', '30 minutes'),
    ('60', '60 minutes'),
    ('90', '90 minutes'),
  ];
  static const _fitLabels = {'contain': 'Fit', 'cover': 'Fill (crop)', 'fill': 'Stretch'};

  static const _seekStep = Duration(seconds: 10);
  static const _rates = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];

  Tracks _tracks = const Tracks();
  Track _selected = const Track();

  Duration _lastSaved = Duration.zero;
  Duration? _resumeAt;
  Timer? _resumeCountdown;
  int _resumeSecondsLeft = 8;
  late PlaybackSession _session;
  bool _restoringSession = true;
  bool _audioRestored = false;
  bool _subtitlesRestored = false;
  String? _externalSubtitleText;
  String? _externalSubtitleTitle;
  String? _externalSubtitleLanguage;
  Duration _subtitleDelay = Duration.zero;
  String get _formattedSubtitleDelay {
    final seconds = _subtitleDelay.inMilliseconds / 1000;
    final decimals = seconds == seconds.truncateToDouble() ? 0 : 1;
    return '${seconds > 0 ? '+' : ''}${seconds.toStringAsFixed(decimals)} s';
  }

  String? _activeSource;
  DateTime _lastReported = DateTime.fromMillisecondsSinceEpoch(0);
  IntroDbTimestamps _timestamps = const IntroDbTimestamps();
  Duration? _timestampsDuration;
  int _timestampGeneration = 0;

  String get _resumeId {
    final url = widget.source.url;
    if (!url.queryParameters.containsKey('session')) return url.toString();
    final query = {...url.queryParameters}..remove('session');
    return url.replace(queryParameters: query).toString();
  }

  @override
  void initState() {
    super.initState();
    _controls = PlayerControlsController();
    _controls.addListener(_controlsChanged);
    _autoplay = AutoplayCountdown(onElapsed: _goToNextEpisode)..addListener(_controlsChanged);
    _session = widget.initialSession ?? const PlaybackSession();
    _subtitleDelay = Duration(milliseconds: (_session.subtitleDelaySeconds * 1000).round());
    if (!_mediaKitReady) {
      MediaKit.ensureInitialized();
      _mediaKitReady = true;
    }
    _player = Player();
    _controller = VideoController(_player);
    _wireStreams();
    _loadPreferences();
    _startPlayback();
  }

  Future<void> _loadPreferences() async {
    try {
      final prefs = await PlayerPreferences.load();
      if (!mounted) return;
      setState(() {
        _prefs = prefs;
        _volume = prefs.volume;
        _muted = false;
      });
      await _player.setVolume(_volume * 100);
    } catch (error) {
      debugPrint('[MediaKitPlayer] Unable to load player preferences: $error');
    }
  }

  void _updatePreferences(PlayerPreferences prefs) {
    setState(() => _prefs = prefs);
    prefs.save().catchError((Object error) => debugPrint('[MediaKitPlayer] Unable to save player preferences: $error'));
  }

  /// Remembers the last audible volume; muting (or dragging to zero) keeps it, and every video starts unmuted.
  void _saveVolumePreferences() {
    if (_volume > 0) _updatePreferences(_prefs.copyWith(volume: _volume));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sessionScope = PlaybackSessionScope.of(context);
    final shared = PlayerControlsScope.controllerOf(context);
    if (identical(shared, _controls) || (shared == null && _ownsControls)) return;
    _controls.removeListener(_controlsChanged);
    if (_ownsControls) _controls.dispose();
    _controls = shared ?? PlayerControlsController();
    _ownsControls = shared == null;
    _controls.playing = _playing;
    _controls.addListener(_controlsChanged);
  }

  void _controlsChanged() {
    if (mounted) setState(() {});
  }

  void _wireStreams() {
    final stream = _player.stream;
    _subscriptions.addAll([
      stream.position.listen((value) {
        if (_scrubTarget != null) return;
        setState(() => _position = value);
        _maybeSavePosition(value);
        _updateAutoplay();
        if (_hasStartedPlayback && (PlaybackSessionScope.isWatchedPosition(value, _duration) || _timestamps.creditsAt(value))) {
          _sessionScope?.onWatched?.call();
        }
        if (DateTime.now().difference(_lastReported) >= const Duration(seconds: 5)) _reportSession();
      }),
      stream.duration.listen((value) {
        setState(() => _duration = value);
        if (value > Duration.zero) _hasLoadedMedia = true;
        _loadTimestamps(value);
      }),
      stream.buffer.listen((value) => setState(() => _buffer = value)),
      stream.playing.listen((value) {
        setState(() => _playing = value);
        _controls.playing = value;
        if (value) _hasLoadedMedia = true;
        if (!value) _reportSession();
        _updateAutoplay();
      }),
      stream.buffering.listen((value) => setState(() => _buffering = value)),
      stream.rate.listen((value) => setState(() => _rate = value)),
      // Muting sets the player volume to 0; keep the last audible level so unmuting restores it.
      stream.volume.listen(
        (value) => setState(() {
          if (value > 0) _volume = (value / 100).clamp(0, 1);
          _muted = value == 0;
        }),
      ),
      stream.tracks.listen((value) {
        setState(() => _tracks = value);
        _restoreTracks();
      }),
      stream.track.listen((value) {
        setState(() => _selected = value);
        _reportSession();
      }),
      stream.completed.listen((done) {
        if (done) {
          ResumeStore.clear(_resumeId);
          _reportSession(position: Duration.zero);
          if (_hasStartedPlayback) _sessionScope?.onWatched?.call();
          if (_sleepAtEnd) {
            _sleepNow();
          } else {
            _autoplay.complete(eligible: _hasStartedPlayback && _sessionScope?.onNextEpisode != null);
          }
        }
      }),
      stream.error.listen(_retryOnLoadError),
    ]);
  }

  static const _maxLoadErrorRetries = 3;

  void _retryOnLoadError(String message) {
    final normalizedMessage = message.toLowerCase();
    final isLoadFailure =
        normalizedMessage.contains('fragloaderror') || normalizedMessage.contains('flagloadtimeout') || normalizedMessage.contains('fragloadtimeout');
    if (!isLoadFailure) return;
    if (_activeMedia == null || _hasLoadedMedia) return;
    if (_loadErrorRetryInProgress) {
      _loadErrorDuringRetry = message;
      return;
    }
    if (_loadErrorRetries >= _maxLoadErrorRetries) {
      if (!_loadErrorRetryExhaustionLogged) {
        _loadErrorRetryExhaustionLogged = true;
        debugPrint('[MediaKitPlayer] load failed after $_maxLoadErrorRetries retries: $message');
      }
      return;
    }

    final retry = ++_loadErrorRetries;
    _loadErrorRetryInProgress = true;
    debugPrint('[MediaKitPlayer] retrying load ($retry/$_maxLoadErrorRetries): $message');
    unawaited(_retryMediaLoad(retry));
  }

  Future<void> _retryMediaLoad(int retry) async {
    await Future<void>.delayed(Duration(seconds: retry));
    final media = _activeMedia;
    if (!mounted || media == null || _hasLoadedMedia) {
      _loadErrorRetryInProgress = false;
      return;
    }

    try {
      await _player.open(media, play: _hasStartedPlayback);
      if (_position > Duration.zero) await _player.seek(_position);
    } catch (error) {
      debugPrint('[MediaKitPlayer] load retry $_loadErrorRetries failed: $error');
    } finally {
      _loadErrorRetryInProgress = false;
      final errorDuringRetry = _loadErrorDuringRetry;
      _loadErrorDuringRetry = null;
      if (mounted && !_hasLoadedMedia && errorDuringRetry != null) _retryOnLoadError(errorDuringRetry);
    }
  }

  Future<void> _loadTimestamps(Duration duration) async {
    final id = widget.mediaId;
    if (id == null || duration <= Duration.zero || (_timestampsDuration != null && (_timestampsDuration! - duration).abs() < const Duration(seconds: 1))) {
      return;
    }
    _timestampsDuration = duration;
    final generation = ++_timestampGeneration;
    setState(() => _timestamps = const IntroDbTimestamps());
    try {
      final timestamps = await loadIntroDbTimestamps(tmdbId: id, duration: duration, season: widget.season, episode: widget.episode);
      if (mounted && generation == _timestampGeneration) setState(() => _timestamps = timestamps);
    } catch (error) {
      debugPrint('[MediaKitPlayer] Unable to load IntroDB timestamps: $error');
    }
  }

  Future<void> _startPlayback() async {
    // Embed-page sources (e.g. VidSrc) are extracted into direct stream URLs
    // before playback; already-direct sources pass through unchanged.
    final resolved = await StreamResolver.resolve(widget.source);
    if (!mounted) return;
    final candidates = <StreamCandidate>[
      ...resolved,
      for (final alt in widget.alternates) StreamCandidate(url: alt, headers: widget.source.headers, isHls: _looksLikeHls(alt)),
    ];
    final winner = await StreamRacer.fastest(candidates) ?? candidates.first;
    _activeSource = winner.sourceName ?? _session.source;
    if (!mounted) return;
    debugPrint('[MediaKitPlayer] candidates: ${candidates.map((c) => c.url).join(', ')}');
    debugPrint('[MediaKitPlayer] loading HLS: ${winner.url}');
    widget.onUrlChanged?.call(winner.url);
    final media = Media(winner.url.toString(), httpHeaders: winner.headers.isEmpty ? null : winner.headers);
    _activeMedia = media;
    unawaited(_thumbnails?.dispose());
    _thumbnails = SeekThumbnailPreview(media);
    await _player.open(media, play: false);
    if (!mounted) return;
    setState(() => _loadingSource = false);
    await _prepareResume();
    await _restoreRemoteSubtitles();
    if (!mounted) return;
    _restoringSession = false;
    _restoreTracks();
    _reportSession();
  }

  void _reportSession({Duration? position}) {
    if (_restoringSession || widget.onSessionChanged == null) return;
    _lastReported = DateTime.now();
    _session = PlaybackSession(
      provider: widget.source.url.queryParameters['provider'] ?? _session.provider,
      source: _activeSource,
      language: _selected.audio.language ?? _session.language ?? widget.source.url.queryParameters['lang'],
      subtitles: _selected.subtitle.id == 'no'
          ? ''
          : _selected.subtitle.id == 'auto'
          ? _session.subtitles
          : jsonEncode([_selected.subtitle.title ?? '', _selected.subtitle.language ?? '']),
      positionSeconds: (position ?? (_player.state.completed ? Duration.zero : _position)).inMilliseconds / 1000,
      subtitleDelaySeconds: _subtitleDelay.inMilliseconds / 1000,
    );
    widget.onSessionChanged!(_session);
  }

  void _restoreTracks() {
    final initial = widget.initialSession;
    if (!_audioRestored && initial?.language != null) {
      final track = _tracks.audio.where((track) => track.language == initial!.language).firstOrNull;
      if (track != null) {
        _audioRestored = true;
        _player.setAudioTrack(track);
      }
    }
    if (!_subtitlesRestored && initial?.subtitles != null) {
      if (initial!.subtitles!.isEmpty) {
        _subtitlesRestored = true;
        _player.setSubtitleTrack(SubtitleTrack.no());
      } else {
        final track = _tracks.subtitle.where((track) => jsonEncode([track.title ?? '', track.language ?? '']) == initial.subtitles).firstOrNull;
        if (track != null) {
          _subtitlesRestored = true;
          _player.setSubtitleTrack(track);
        }
      }
    }
  }

  Future<void> _restoreRemoteSubtitles() async {
    final preferred = widget.initialSession?.subtitles;
    if (_subtitlesRestored || preferred == null || preferred.isEmpty) return;
    try {
      final tracks = await StreamResolver.subtitles(widget.source);
      final selected = tracks.where((track) => jsonEncode([track.label, track.language]) == preferred).firstOrNull;
      if (selected == null || !mounted) return;
      final text = await StreamResolver.subtitleText(widget.source, selected);
      if (!mounted) return;
      _subtitlesRestored = true;
      _externalSubtitleText = _toVtt(text);
      _externalSubtitleTitle = selected.label;
      _externalSubtitleLanguage = selected.language;
      await _player.setSubtitleTrack(SubtitleTrack.data(_shiftVtt(_externalSubtitleText!, _subtitleDelay), title: selected.label, language: selected.language));
    } catch (error) {
      debugPrint('[MediaKitPlayer] subtitle restore failed: $error');
    }
  }

  Future<void> _prepareResume() async {
    if (widget.initialSession != null) {
      if (_session.positionSeconds > 0) {
        await _player.seek(Duration(milliseconds: (_session.positionSeconds * 1000).round()));
        _position = Duration(milliseconds: (_session.positionSeconds * 1000).round());
      }
      return;
    }
    final stored = await ResumeStore.read(_resumeId);
    if (!mounted || stored == null) return;
    setState(() {
      _resumeAt = stored;
      _resumeSecondsLeft = 8;
    });
    _resumeCountdown = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) return timer.cancel();
      setState(() => _resumeSecondsLeft -= 1);
      if (_resumeSecondsLeft <= 0) _applyResume();
    });
  }

  void _applyResume() {
    final target = _resumeAt;
    _dismissResume();
    if (target != null) _seek(target);
  }

  void _dismissResume() {
    _resumeCountdown?.cancel();
    _resumeCountdown = null;
    if (mounted) setState(() => _resumeAt = null);
  }

  void _maybeSavePosition(Duration position) {
    if (_duration == Duration.zero) return;
    if ((position - _lastSaved).abs() < const Duration(seconds: 5)) return;
    _lastSaved = position;
    ResumeStore.write(_resumeId, position, _duration);
  }

  static bool _looksLikeHls(Uri url) => url.path.toLowerCase().contains('.m3u8');

  // --- Controls behaviour ---------------------------------------------------

  void _showControls() {
    _controls.show();
  }

  void _togglePlay() {
    if (!_playing && !_hasStartedPlayback) {
      _hasStartedPlayback = true;
      _muted = false;
      if (_volume == 0) _volume = 1;
      _player.setVolume(_volume * 100);
      _enterFullscreen();
      _player.play();
    } else {
      _player.playOrPause();
    }
    _showControls();
  }

  Future<void> _enterFullscreen() async {
    if (_isFullscreen) return;
    try {
      await widget.fullscreenController.setFullscreen(true);
      if (mounted) setState(() => _isFullscreen = true);
    } catch (error) {
      debugPrint('[MediaKitPlayer] fullscreen request failed: $error');
    }
  }

  void _seekBy(Duration delta) {
    final target = _position + delta;
    final clamped = target < Duration.zero ? Duration.zero : (target > _duration ? _duration : target);
    _seek(clamped);
    _showControls();
  }

  Future<void> _seek(Duration target) async {
    await _player.seek(target);
    if (!mounted) return;
    setState(() => _position = target);
    _reportSession(position: target);
  }

  void _toggleMute() {
    _muted = !_muted;
    if (!_muted && _volume == 0) _volume = 1;
    _player.setVolume(_muted ? 0 : _volume * 100);
    _saveVolumePreferences();
    _showControls();
  }

  void _changeVolume(double delta) {
    final volume = ((_muted ? 0.0 : _volume) + delta).clamp(0.0, 1.0);
    setState(() {
      _volume = volume;
      _muted = volume == 0;
    });
    _player.setVolume(volume * 100);
    _saveVolumePreferences();
    _showControls();
  }

  void _setRate(double rate) {
    _player.setRate(rate);
    setState(() => _rate = rate);
    _showControls();
  }

  void _stepRate(int direction) {
    final index = _rates.indexOf(_rate);
    _setRate(_rates[((index == -1 ? _rates.indexOf(1) : index) + direction).clamp(0, _rates.length - 1)]);
  }

  bool get _nextEpisodePromptVisible =>
      !_creditsDismissed && _hasStartedPlayback && _resumeAt == null && _sessionScope?.onNextEpisode != null && _timestamps.nextEpisodeAt(_position, _duration);

  /// Netflix-style "Watch credits": hides the next-episode prompt and cancels its autoplay for this video.
  void _watchCredits() {
    setState(() => _creditsDismissed = true);
    _autoplay.cancel();
  }

  /// Skips a "next time on…" preview; one that runs to the end goes straight to the next episode.
  void _skipPreview(SkipSegment preview) {
    final end = preview.end;
    if (end == null && _sessionScope?.onNextEpisode != null && !_sleepAtEnd) {
      _goToNextEpisode();
      return;
    }
    _seek(end == null || end > _duration ? _duration : end);
  }

  /// Runs an mpv command or property change; only native platforms expose them.
  Future<bool> _native(Future<void> Function(dynamic native) action) async {
    final platform = _player.platform;
    if (platform is! NativePlayer) return false;
    try {
      // Web builds compile against a stub NativePlayer without these methods, hence the dynamic call.
      await action(platform as dynamic);
      return true;
    } catch (error) {
      debugPrint('[MediaKitPlayer] native call failed: $error');
      return false;
    }
  }

  /// Steps one frame while paused (YouTube's `,` and `.`), via mpv's frame stepping when available.
  Future<void> _stepFrame(int direction) async {
    if (!_hasStartedPlayback) return;
    if (_playing) await _player.pause();
    final stepped = await _native((native) => native.command([direction > 0 ? 'frame-step' : 'frame-back-step']));
    if (!stepped) _seekBy(Duration(microseconds: (direction * 1000000 / 24).round()));
    _showControls();
  }

  /// Shifts the audio against the picture in either direction (mpv `audio-delay`, in seconds).
  Future<void> _changeAudioDelay(Duration change) async {
    final next = _audioDelay + change;
    final clamped = next > _audioDelayLimit ? _audioDelayLimit : (next < -_audioDelayLimit ? -_audioDelayLimit : next);
    final applied = await _native((native) => native.setProperty('audio-delay', (clamped.inMilliseconds / 1000).toString()));
    if (applied && mounted) setState(() => _audioDelay = clamped);
  }

  String get _formattedAudioDelay => '${_audioDelay > Duration.zero ? '+' : ''}${_audioDelay.inMilliseconds} ms';

  String get _momentFileName {
    final scope = _sessionScope;
    final episode = scope?.season != null && scope?.episode != null ? '_S${scope!.season}E${scope.episode}' : '';
    return 'popcorn_${scope?.mediaId ?? 'video'}${episode}_${_fmt(_position).replaceAll(':', '-')}.png';
  }

  /// Saves the current frame as a PNG (save dialog on desktop, share sheet elsewhere).
  Future<void> _takeScreenshot() async {
    try {
      final bytes = await _player.screenshot(format: 'image/png');
      if (bytes == null) throw StateError('no frame available');
      final file = XFile.fromData(bytes, mimeType: 'image/png', name: _momentFileName);
      try {
        final location = await getSaveLocation(
          suggestedName: _momentFileName,
          acceptedTypeGroups: const [
            XTypeGroup(label: 'PNG', extensions: ['png']),
          ],
        );
        if (location == null) return;
        await file.saveTo(location.path);
      } on UnimplementedError {
        await SharePlus.instance.share(ShareParams(files: [file]));
      }
      if (mounted) _showGesture('Screenshot saved');
    } catch (error) {
      debugPrint('[MediaKitPlayer] screenshot failed: $error');
      if (mounted) _showGesture('Could not take a screenshot');
    }
  }

  /// Copies a link that opens this title at the current position.
  Future<void> _shareMoment() async {
    final link = _sessionScope?.shareLink?.call(_position);
    if (link == null) return;
    await Clipboard.setData(ClipboardData(text: link));
    if (mounted) _showGesture('Link copied · ${_fmt(_position)}');
  }

  void _updateAutoplay() => _autoplay.update(eligible: _nextEpisodePromptVisible && !_sleepAtEnd, playing: _playing);

  // --- Picture, sleep timer and touch gestures -----------------------------

  BoxFit get _boxFit => switch (_prefs.pictureFit) {
    'cover' => BoxFit.cover,
    'fill' => BoxFit.fill,
    _ => BoxFit.contain,
  };

  void _setPictureFit(String fit) {
    _updatePreferences(_prefs.copyWith(pictureFit: fit));
    _showGesture(_fitLabels[fit] ?? 'Fit');
  }

  void _cyclePictureFit() {
    const fits = PlayerPreferences.pictureFits;
    _setPictureFit(fits[(fits.indexOf(_prefs.pictureFit) + 1) % fits.length]);
  }

  void _showGesture(String label, {Alignment alignment = Alignment.center}) {
    _gestureTimer?.cancel();
    setState(() {
      _gestureLabel = label;
      _gestureAlignment = alignment;
    });
    _gestureTimer = Timer(const Duration(milliseconds: 700), () {
      if (mounted) setState(() => _gestureLabel = null);
    });
  }

  /// Sets the sleep timer: `null` turns it off, `end` pauses when the video ends
  /// (and disables next-episode autoplay), and a number of minutes pauses after
  /// that wall-clock time, even while paused.
  void _setSleepTimer(String? value) {
    _sleepTimer?.cancel();
    _sleepTimer = null;
    final minutes = int.tryParse(value ?? '');
    setState(() {
      _sleepSelection = value;
      _sleepAtEnd = value == 'end';
      _sleepDeadline = minutes == null ? null : DateTime.now().add(Duration(minutes: minutes));
    });
    if (minutes != null) _sleepTimer = Timer(Duration(minutes: minutes), _sleepNow);
    _updateAutoplay();
  }

  void _sleepNow() {
    _setSleepTimer(null);
    _player.pause();
    if (_isFullscreen) _toggleFullscreen();
    _showGesture('Sleep timer: playback paused');
  }

  String? get _sleepDescription {
    if (_sleepAtEnd) return 'Pauses when this video ends; next-episode autoplay is off.';
    final deadline = _sleepDeadline;
    if (deadline == null) return null;
    return 'Pauses at ${TimeOfDay.fromDateTime(deadline).format(context)}.';
  }

  /// Touch taps toggle the controls, like mobile players.
  void _toggleControlsForTouch() {
    if (_controlsVisible && _playing) {
      _controls.value = false;
    } else {
      _showControls();
    }
  }

  /// Mouse double clicks toggle fullscreen; touch double taps seek on the left
  /// or right third and toggle fullscreen in the centre.
  void _handleDoubleTap() {
    final width = context.size?.width;
    final position = _doubleTapPosition;
    if (_doubleTapKind != PointerDeviceKind.touch || width == null || position == null) {
      _toggleFullscreen();
      return;
    }
    if (position.dx < width / 3) {
      _seekBy(-_seekStep);
      _showGesture('−${_seekStep.inSeconds} s', alignment: const Alignment(-0.65, 0));
    } else if (position.dx > width * 2 / 3) {
      _seekBy(_seekStep);
      _showGesture('+${_seekStep.inSeconds} s', alignment: const Alignment(0.65, 0));
    } else {
      _toggleFullscreen();
    }
  }

  void _onSwipeStart(DragStartDetails details) {
    final size = context.size;
    if (!_hasStartedPlayback || _resumeAt != null || size == null) return;
    _swipe = _TouchSwipe(start: details.localPosition, size: size, volume: _muted ? 0 : _volume, brightness: _brightness, position: _position);
  }

  void _onSwipeUpdate(DragUpdateDetails details) {
    final swipe = _swipe;
    if (swipe == null) return;
    final delta = details.localPosition - swipe.start;
    swipe.kind ??= delta.dx.abs() > delta.dy.abs()
        ? _SwipeKind.seek
        : swipe.start.dx > swipe.size.width / 2
        ? _SwipeKind.volume
        : _SwipeKind.brightness;
    switch (swipe.kind!) {
      case _SwipeKind.volume:
        final volume = (swipe.volume - delta.dy / (swipe.size.height * 0.8)).clamp(0.0, 1.0);
        setState(() {
          _volume = volume;
          _muted = volume == 0;
        });
        _player.setVolume(volume * 100);
        _showGesture('Volume ${(volume * 100).round()}%');
      case _SwipeKind.brightness:
        setState(() => _brightness = (swipe.brightness - delta.dy / (swipe.size.height * 0.8)).clamp(0.3, 1.5));
        _showGesture('Brightness ${(_brightness * 100).round()}%');
      case _SwipeKind.seek:
        if (_duration <= Duration.zero) return;
        final offset = Duration(milliseconds: (delta.dx / swipe.size.width * _swipeSeekRange.inMilliseconds).round());
        final target = swipe.position + offset;
        swipe.target = target < Duration.zero ? Duration.zero : (target > _duration ? _duration : target);
        final seconds = (swipe.target! - swipe.position).inSeconds;
        _showGesture('${_fmt(swipe.target!)} (${seconds >= 0 ? '+' : '−'}${seconds.abs()} s)');
    }
  }

  void _onSwipeEnd(DragEndDetails details) {
    final swipe = _swipe;
    _swipe = null;
    if (swipe == null) return;
    if (swipe.kind == _SwipeKind.volume) _saveVolumePreferences();
    if (swipe.kind == _SwipeKind.seek && swipe.target != null) _seek(swipe.target!);
  }

  static const _swipeSeekRange = Duration(seconds: 120);

  void _goToNextEpisode() {
    final onNext = _sessionScope?.onNextEpisode;
    if (onNext == null) return;
    _reportSession();
    onNext();
  }

  KeyEventResult _handleKey(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent && event is! KeyRepeatEvent) return KeyEventResult.ignored;
    final keyboard = HardwareKeyboard.instance;
    if (!_hasStartedPlayback || _resumeAt != null || keyboard.isControlPressed || keyboard.isAltPressed || keyboard.isMetaPressed) {
      return KeyEventResult.ignored;
    }
    final repeat = event is KeyRepeatEvent;
    final key = event.logicalKey;
    final character = event.character?.toLowerCase();
    final digit = character == null ? null : int.tryParse(character);
    final VoidCallback? action = switch ((key, character)) {
      (LogicalKeyboardKey.space, _) || (_, 'k') when !repeat => _togglePlay,
      (LogicalKeyboardKey.arrowLeft, _) || (_, 'j') => () => _seekBy(-_seekStep),
      (LogicalKeyboardKey.arrowRight, _) || (_, 'l') => () => _seekBy(_seekStep),
      (LogicalKeyboardKey.arrowUp, _) => () => _changeVolume(0.05),
      (LogicalKeyboardKey.arrowDown, _) => () => _changeVolume(-0.05),
      (_, 'm') when !repeat => _toggleMute,
      (_, 'f') when !repeat => _toggleFullscreen,
      (_, 'z') when !repeat => _cyclePictureFit,
      (_, '<') => () => _stepRate(-1),
      (_, ',') => () => _stepFrame(-1),
      (_, '.') => () => _stepFrame(1),
      (_, '>') => () => _stepRate(1),
      _ when digit != null && _duration > Duration.zero => () => _seek(_duration * (digit / 10)),
      _ => null,
    };
    if (action == null) return KeyEventResult.ignored;
    action();
    _showControls();
    return KeyEventResult.handled;
  }

  Future<void> _toggleFullscreen() async {
    await widget.fullscreenController.setFullscreen(!_isFullscreen);
    if (!mounted) return;
    setState(() => _isFullscreen = !_isFullscreen);
    _showControls();
  }

  bool _isFullscreen = false;

  @override
  void dispose() {
    _reportSession(position: _player.state.completed ? Duration.zero : _position);
    _controls.removeListener(_controlsChanged);
    if (_ownsControls) _controls.dispose();
    _autoplay.dispose();
    _focusNode.dispose();
    _gestureTimer?.cancel();
    _sleepTimer?.cancel();
    unawaited(_thumbnails?.dispose());
    _resumeCountdown?.cancel();
    if (_duration > Duration.zero && _position > const Duration(seconds: 5)) {
      ResumeStore.write(_resumeId, _position, _duration);
    }
    for (final subscription in _subscriptions) {
      subscription.cancel();
    }
    _player.dispose();
    super.dispose();
  }

  // --- UI -------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    // A Material ancestor is required by the control widgets (Slider,
    // IconButton); the app shell may be non-Material (e.g. fluent_ui on Windows).
    return Material(
      color: Colors.black,
      child: Focus(
        focusNode: _focusNode,
        autofocus: true,
        onKeyEvent: _handleKey,
        child: MouseRegion(
          cursor: _controlsVisible || !_playing ? MouseCursor.defer : SystemMouseCursors.none,
          onHover: (_) => _showControls(),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            // Mouse clicks toggle playback like desktop players; touch taps toggle the controls.
            onTapUp: (details) {
              _focusNode.requestFocus();
              if (details.kind == PointerDeviceKind.mouse && _hasStartedPlayback && _resumeAt == null) {
                _togglePlay();
              } else if (details.kind == PointerDeviceKind.touch && _hasStartedPlayback) {
                _toggleControlsForTouch();
              } else {
                _showControls();
              }
            },
            onDoubleTapDown: (details) {
              _doubleTapPosition = details.localPosition;
              _doubleTapKind = details.kind;
            },
            onDoubleTap: _hasStartedPlayback ? _handleDoubleTap : null,
            child: GestureDetector(
              // Swipes are touch-only so mouse drags keep their desktop behaviour.
              supportedDevices: const {PointerDeviceKind.touch},
              onPanStart: _onSwipeStart,
              onPanUpdate: _onSwipeUpdate,
              onPanEnd: _onSwipeEnd,
              onPanCancel: () => _swipe = null,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ColorFiltered(
                    colorFilter: ColorFilter.matrix([
                      _brightness, 0, 0, 0, 0, //
                      0, _brightness, 0, 0, 0, //
                      0, 0, _brightness, 0, 0, //
                      0, 0, 0, 1, 0,
                    ]),
                    child: Video(controller: _controller, controls: NoVideoControls, fit: _boxFit, subtitleViewConfiguration: _subtitleConfiguration),
                  ),
                  if (_loading && _resumeAt == null) const Center(child: CircularProgressIndicator(color: Colors.white)),
                  if (_resumeAt != null) _buildResumeBanner(),
                  _buildControls(),
                  if (_resumeAt == null && _hasStartedPlayback) _buildSkipActions(context),
                  if (_gestureLabel != null)
                    Align(
                      alignment: _gestureAlignment,
                      child: IgnorePointer(
                        child: DecoratedBox(
                          decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.7), borderRadius: BorderRadius.circular(24)),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                            child: Text(
                              _gestureLabel!,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 16,
                                fontWeight: FontWeight.bold,
                                fontFeatures: [FontFeature.tabularFigures()],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  SubtitleViewConfiguration get _subtitleConfiguration {
    final background = _prefs.subtitleBackground;
    return SubtitleViewConfiguration(
      style: TextStyle(
        height: 1.4,
        fontSize: 32 * _prefs.subtitleScale,
        color: Colors.white,
        backgroundColor: Colors.black.withValues(alpha: background),
        shadows: background < 0.5 ? const [Shadow(blurRadius: 4), Shadow(blurRadius: 2), Shadow(offset: Offset(0, 1), blurRadius: 2)] : null,
      ),
      // Subtitles move above the overlaid bottom bar while the controls are shown, or always when raised.
      padding: EdgeInsets.fromLTRB(16, 0, 16, _controlsVisible || _prefs.raisedSubtitles ? 120 : 24),
    );
  }

  Widget _buildSkipActions(BuildContext context) {
    final intro = _timestamps.introAt(_position, _duration);
    final recap = _timestamps.recapAt(_position, _duration);
    final preview = _timestamps.previewAt(_position);
    final scope = PlaybackSessionScope.of(context);
    final showNext = _nextEpisodePromptVisible;
    final countdown = _autoplay.remaining;
    if (intro == null && recap == null && preview == null && !showNext) return const SizedBox.shrink();
    return Positioned(
      left: 20,
      right: 20,
      bottom: 110,
      child: SafeArea(
        child: Wrap(
          alignment: WrapAlignment.end,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 12,
          runSpacing: 8,
          children: [
            if (recap != null) FilledButton.icon(onPressed: () => _seek(recap.end!), icon: const Icon(Icons.fast_forward), label: const Text('Skip recap')),
            if (intro != null) FilledButton.icon(onPressed: () => _seek(intro.end!), icon: const Icon(Icons.fast_forward), label: const Text('Skip intro')),
            if (preview != null)
              FilledButton.icon(onPressed: () => _skipPreview(preview), icon: const Icon(Icons.fast_forward), label: const Text('Skip preview')),
            if (showNext && countdown != null) ...[
              DecoratedBox(
                decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.8), borderRadius: BorderRadius.circular(6)),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  child: Text('${scope!.nextEpisodeLabel} in $countdown s', style: const TextStyle(color: Colors.white)),
                ),
              ),
              TextButton(onPressed: _autoplay.cancel, child: const Text('Cancel')),
            ],
            if (showNext) OutlinedButton(onPressed: _watchCredits, child: const Text('Watch credits')),
            if (showNext) FilledButton.icon(onPressed: _goToNextEpisode, icon: const Icon(Icons.skip_next), label: Text(scope!.nextEpisodeLabel)),
          ],
        ),
      ),
    );
  }

  Widget _buildResumeBanner() {
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 16),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.8), borderRadius: BorderRadius.circular(12)),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Resume from ${_fmt(_resumeAt!)}',
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                ),
                Text('Continuing in ${_resumeSecondsLeft}s', style: const TextStyle(color: Colors.white70, fontSize: 12)),
              ],
            ),
            const SizedBox(width: 16),
            FilledButton(onPressed: _applyResume, child: const Text('Resume')),
            const SizedBox(width: 8),
            TextButton(
              onPressed: () {
                _dismissResume();
                ResumeStore.clear(_resumeId);
              },
              child: const Text('Start over', style: TextStyle(color: Colors.white70)),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildControls() {
    return AnimatedOpacity(
      opacity: _controlsVisible ? 1 : 0,
      duration: const Duration(milliseconds: 200),
      child: IgnorePointer(
        ignoring: !_controlsVisible,
        child: Stack(
          children: [
            if (_resumeAt == null) _buildCenterButtons(),
            Align(alignment: Alignment.bottomCenter, child: _buildBottomBar()),
          ],
        ),
      ),
    );
  }

  Widget _buildCenterButtons() {
    return Center(
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          _circleButton(Icons.replay_10, () => _seekBy(const Duration(seconds: -10)), size: 40),
          const SizedBox(width: 32),
          PlayerPlayPauseButton(loading: _loading, playing: _playing, onPressed: _togglePlay, prominent: true),
          const SizedBox(width: 32),
          _circleButton(Icons.forward_10, () => _seekBy(const Duration(seconds: 10)), size: 40),
        ],
      ),
    );
  }

  Widget _circleButton(IconData icon, VoidCallback onTap, {double size = 40}) {
    return Material(
      color: Colors.black.withValues(alpha: 0.45),
      shape: const CircleBorder(),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.all(size * 0.18),
          child: Icon(icon, color: Colors.white, size: size * 0.6),
        ),
      ),
    );
  }

  Widget _buildBottomBar() {
    final scope = PlaybackSessionScope.of(context);
    final onNext = scope?.onNextEpisode;
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 24, 12, 8),
      decoration: const BoxDecoration(
        gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Colors.transparent, Colors.black87]),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          _buildSeekBar(),
          LayoutBuilder(
            builder: (context, constraints) {
              // The centre overlay already offers seeking, so narrow bars drop
              // the duplicate seek buttons and the volume slider to avoid overflow.
              final compact = constraints.maxWidth < 640;
              return Row(
                children: [
                  PlayerPlayPauseButton(loading: _loading, playing: _playing, onPressed: _togglePlay),
                  if (!compact) ...[
                    _barButton(Icons.replay_10, () => _seekBy(const Duration(seconds: -10)), tooltip: 'Back 10 seconds'),
                    _barButton(Icons.forward_10, () => _seekBy(const Duration(seconds: 10)), tooltip: 'Forward 10 seconds'),
                  ],
                  if (onNext != null) _barButton(Icons.skip_next, _goToNextEpisode, tooltip: scope!.nextEpisodeLabel),
                  _barButton(_muted ? Icons.volume_off : Icons.volume_up, _toggleMute, tooltip: _muted ? 'Unmute (M)' : 'Mute (M)'),
                  if (!compact)
                    SizedBox(
                      width: 90,
                      child: Slider(
                        value: _muted ? 0 : _volume,
                        onChanged: (value) {
                          setState(() {
                            _volume = value;
                            _muted = value == 0;
                          });
                          _player.setVolume(value * 100);
                        },
                        onChangeEnd: (_) => _saveVolumePreferences(),
                      ),
                    ),
                  Flexible(child: _buildTimeDisplay()),
                  const Spacer(),
                  _barButton(Icons.subtitles, _openLanguageMenu, tooltip: 'Language & subtitles'),
                  _barButton(Icons.high_quality, _openQualityMenu, tooltip: 'Quality'),
                  TextButton(
                    onPressed: _openSpeedMenu,
                    style: TextButton.styleFrom(foregroundColor: Colors.white, minimumSize: const Size(44, 40)),
                    child: Tooltip(
                      message: _sleepActive ? 'Playback speed · sleep timer on' : 'Playback speed',
                      child: Text('${_formatRate(_rate)}×${_sleepActive ? ' ☾' : ''}'),
                    ),
                  ),
                  _barButton(_isFullscreen ? Icons.fullscreen_exit : Icons.fullscreen, _toggleFullscreen, tooltip: 'Fullscreen (F)'),
                ],
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildTimeDisplay() {
    final position = _scrubTarget != null ? _duration * _scrubTarget! : _position;
    final remaining = _prefs.showRemainingTime && _duration > Duration.zero;
    return Tooltip(
      message: remaining ? 'Show elapsed time' : 'Show remaining time',
      child: InkWell(
        onTap: () => _updatePreferences(_prefs.copyWith(showRemainingTime: !_prefs.showRemainingTime)),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
          child: Text(
            '${remaining ? '-${_fmt(_duration - position)}' : _fmt(position)} / ${_fmt(_duration)}',
            style: const TextStyle(color: Colors.white, fontSize: 13, fontFeatures: [FontFeature.tabularFigures()]),
            overflow: TextOverflow.ellipsis,
            softWrap: false,
          ),
        ),
      ),
    );
  }

  static String _formatRate(double rate) => rate == rate.truncateToDouble() ? rate.toStringAsFixed(0) : '$rate';

  void _openSpeedMenu() {
    _showControls();
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF15151C),
      builder: (context) => StatefulBuilder(
        builder: (context, updateMenu) {
          return SafeArea(
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _menuHeader('Playback speed'),
                  _choiceRow(
                    'Speed',
                    {for (final rate in _rates) rate: rate == 1 ? 'Normal' : '${_formatRate(rate)}×'},
                    _rate,
                    (rate) => updateMenu(() => _setRate(rate)),
                  ),
                  _menuHeader('Sleep timer'),
                  _choiceRow<String?>(
                    'Pause',
                    {for (final (value, label) in _sleepOptions) value: label},
                    _sleepSelection,
                    (value) => updateMenu(() => _setSleepTimer(value)),
                  ),
                  if (_sleepDescription != null)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: Text(_sleepDescription!, style: const TextStyle(color: Colors.white54, fontSize: 12)),
                      ),
                    ),
                  _menuHeader('Frame'),
                  _actionRow([('Previous frame (,)', Icons.skip_previous, () => _stepFrame(-1)), ('Next frame (.)', Icons.skip_next, () => _stepFrame(1))]),
                  _menuHeader('This moment'),
                  _actionRow([
                    (
                      'Screenshot',
                      Icons.photo_camera_outlined,
                      () {
                        Navigator.pop(context);
                        _takeScreenshot();
                      },
                    ),
                    if (_sessionScope?.shareLink != null)
                      (
                        'Share',
                        Icons.link,
                        () {
                          Navigator.pop(context);
                          _shareMoment();
                        },
                      ),
                  ]),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildSeekBar() {
    final total = _duration.inMilliseconds;
    final progress = total == 0 ? 0.0 : (_scrubTarget ?? _position.inMilliseconds / total).clamp(0.0, 1.0);
    final buffered = total == 0 ? 0.0 : (_buffer.inMilliseconds / total).clamp(0.0, 1.0);
    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        double fractionAt(double dx) => (dx / width).clamp(0.0, 1.0);
        void seekToLocal(double dx) => setState(() => _scrubTarget = fractionAt(dx));
        final hover = _hoverFraction;

        return MouseRegion(
          onHover: (event) {
            final fraction = fractionAt(event.localPosition.dx);
            setState(() => _hoverFraction = fraction);
            if (total > 0) unawaited(_thumbnails?.show(_duration * fraction).then((_) => mounted ? setState(() {}) : null));
          },
          onExit: (_) => setState(() => _hoverFraction = null),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onHorizontalDragStart: (d) => seekToLocal(d.localPosition.dx),
            onHorizontalDragUpdate: (d) => seekToLocal(d.localPosition.dx),
            onHorizontalDragEnd: (_) {
              final target = _scrubTarget;
              _scrubTarget = null;
              if (target != null && total > 0) _seek(Duration(milliseconds: (target * total).round()));
            },
            onTapDown: (d) {
              if (total > 0) _seek(Duration(milliseconds: (fractionAt(d.localPosition.dx) * total).round()));
            },
            child: SizedBox(
              height: 16,
              child: Stack(
                clipBehavior: Clip.none,
                alignment: Alignment.centerLeft,
                children: [
                  Container(height: 4, color: Colors.white24),
                  FractionallySizedBox(
                    widthFactor: buffered,
                    child: Container(height: 4, color: Colors.white38),
                  ),
                  if (total > 0)
                    for (final segment in _timestamps.segments.where((segment) => segment.start.inMilliseconds < total))
                      Positioned(
                        left: segment.start.inMilliseconds / total * width,
                        width: (((segment.end ?? _duration).inMilliseconds.clamp(0, total) - segment.start.inMilliseconds) / total * width).clamp(0.0, width),
                        top: 6,
                        height: 4,
                        child: const ColoredBox(color: Color(0xB3F5C518)),
                      ),
                  FractionallySizedBox(
                    widthFactor: progress,
                    child: Container(height: 4, color: const Color(0xFFE50914)),
                  ),
                  Align(
                    alignment: Alignment(progress * 2 - 1, 0),
                    child: Container(
                      width: 12,
                      height: 12,
                      decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                    ),
                  ),
                  if (hover != null && total > 0)
                    Positioned(
                      left: (hover * width - 83).clamp(0.0, (width - 166).clamp(0.0, double.infinity)),
                      bottom: 18,
                      child: IgnorePointer(
                        child: Container(
                          width: 166,
                          padding: const EdgeInsets.all(3),
                          decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.85), borderRadius: BorderRadius.circular(6)),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (_thumbnails?.controller case final preview?)
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(4),
                                  child: SizedBox(
                                    width: 160,
                                    height: 90,
                                    child: Video(
                                      controller: preview,
                                      controls: NoVideoControls,
                                      fit: BoxFit.cover,
                                      subtitleViewConfiguration: const SubtitleViewConfiguration(visible: false),
                                    ),
                                  ),
                                ),
                              Padding(
                                padding: const EdgeInsets.only(top: 3),
                                child: Text(
                                  _fmt(_duration * hover),
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(color: Colors.white, fontSize: 12),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _barButton(IconData icon, VoidCallback onTap, {String? tooltip}) => IconButton(
    onPressed: onTap,
    tooltip: tooltip,
    icon: Icon(icon, color: Colors.white),
    iconSize: 22,
    splashRadius: 22,
  );

  // --- Track menus ----------------------------------------------------------

  void _openQualityMenu() {
    _showControls();
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF15151C),
      builder: (context) {
        final videoTracks = _tracks.video.where((t) => t.id != 'no').toList();
        return SafeArea(
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                _menuHeader('Quality'),
                if (videoTracks.length > 1)
                  for (final track in videoTracks)
                    _menuTile(_qualityLabel(track), _selected.video.id == track.id, () {
                      _player.setVideoTrack(track);
                      Navigator.pop(context);
                    })
                else
                  const Padding(
                    padding: EdgeInsets.fromLTRB(16, 0, 16, 16),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: Text('This stream offers a single quality.', style: TextStyle(color: Colors.white54)),
                    ),
                  ),
                _menuHeader('Picture'),
                _choiceRow('Fit', _fitLabels, _prefs.pictureFit, (fit) {
                  _setPictureFit(fit);
                  Navigator.pop(context);
                }),
              ],
            ),
          ),
        );
      },
    );
  }

  void _openLanguageMenu() {
    _showControls();
    final remoteSubtitles = StreamResolver.subtitles(widget.source);
    String? subtitleError;
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF15151C),
      builder: (context) => StatefulBuilder(
        builder: (context, updateMenu) {
          final audioTracks = _tracks.audio.where((t) => t.id != 'no').toList();
          final subtitleTracks = _tracks.subtitle.where((t) => t.id != 'auto').toList();
          return SafeArea(
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (audioTracks.length > 1) ...[
                    _menuHeader('Language'),
                    for (final track in audioTracks)
                      _menuTile(_trackLabel(track.title, track.language, track.id), _selected.audio.id == track.id, () {
                        _player.setAudioTrack(track);
                        Navigator.pop(context);
                      }),
                  ],
                  if (_player.platform is NativePlayer) ...[
                    _menuHeader('Audio sync'),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: Row(
                        children: [
                          TextButton(
                            onPressed: _audioDelay <= -_audioDelayLimit ? null : () => _changeAudioDelay(-_audioDelayStep).then((_) => updateMenu(() {})),
                            child: const Text('-50 ms'),
                          ),
                          Expanded(
                            child: Text(
                              _formattedAudioDelay,
                              textAlign: TextAlign.center,
                              style: const TextStyle(color: Colors.white),
                            ),
                          ),
                          TextButton(
                            onPressed: _audioDelay >= _audioDelayLimit ? null : () => _changeAudioDelay(_audioDelayStep).then((_) => updateMenu(() {})),
                            child: const Text('+50 ms'),
                          ),
                        ],
                      ),
                    ),
                    const Padding(
                      padding: EdgeInsets.fromLTRB(16, 0, 16, 8),
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: Text(
                          'Positive values hold the sound back; negative values play it earlier.',
                          style: TextStyle(color: Colors.white54, fontSize: 12),
                        ),
                      ),
                    ),
                  ],
                  Row(
                    children: [
                      _menuHeader('Subtitles'),
                      const Spacer(),
                      TextButton.icon(
                        onPressed: () {
                          Navigator.pop(context);
                          _uploadSubtitle();
                        },
                        icon: const Icon(Icons.upload_file, color: Colors.white70, size: 18),
                        label: const Text('Upload', style: TextStyle(color: Colors.white70)),
                      ),
                    ],
                  ),
                  _menuHeader('Subtitle appearance'),
                  _choiceRow(
                    'Size',
                    {
                      for (final (index, scale) in PlayerPreferences.subtitleScales.indexed) scale: const ['Small', 'Normal', 'Large', 'Extra large'][index],
                    },
                    _prefs.subtitleScale,
                    (scale) => updateMenu(() => _updatePreferences(_prefs.copyWith(subtitleScale: scale))),
                  ),
                  _choiceRow(
                    'Background',
                    {
                      for (final (index, opacity) in PlayerPreferences.subtitleBackgrounds.indexed)
                        opacity: const ['None', 'Translucent', 'Dark', 'Opaque'][index],
                    },
                    PlayerPreferences.subtitleBackgrounds.contains(_prefs.subtitleBackground) ? _prefs.subtitleBackground : 0.67,
                    (opacity) => updateMenu(() => _updatePreferences(_prefs.copyWith(subtitleBackground: opacity))),
                  ),
                  _choiceRow(
                    'Position',
                    const {false: 'Bottom', true: 'Raised'},
                    _prefs.raisedSubtitles,
                    (raised) => updateMenu(() => _updatePreferences(_prefs.copyWith(raisedSubtitles: raised))),
                  ),
                  _menuHeader('Subtitle timing'),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Row(
                      children: [
                        TextButton(
                          onPressed: _externalSubtitleText == null
                              ? null
                              : () => _changeSubtitleDelay(const Duration(milliseconds: -500), updateMenu, (message) => subtitleError = message),
                          child: const Text('-0.5 s'),
                        ),
                        Expanded(
                          child: Text(
                            _formattedSubtitleDelay,
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.white),
                          ),
                        ),
                        TextButton(
                          onPressed: _externalSubtitleText == null
                              ? null
                              : () => _changeSubtitleDelay(const Duration(milliseconds: 500), updateMenu, (message) => subtitleError = message),
                          child: const Text('+0.5 s'),
                        ),
                      ],
                    ),
                  ),
                  if (_externalSubtitleText == null)
                    const Padding(
                      padding: EdgeInsets.fromLTRB(16, 0, 16, 12),
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: Text(
                          'Choose a downloaded or uploaded subtitle track to adjust its timing.',
                          style: TextStyle(color: Colors.white54, fontSize: 12),
                        ),
                      ),
                    ),
                  for (final track in subtitleTracks)
                    _menuTile(track.id == 'no' ? 'Off' : _trackLabel(track.title, track.language, track.id), _selected.subtitle.id == track.id, () {
                      _externalSubtitleText = null;
                      _externalSubtitleTitle = null;
                      _externalSubtitleLanguage = null;
                      _player.setSubtitleTrack(track);
                      Navigator.pop(context);
                    }),
                  FutureBuilder<List<VidSrcSubtitle>>(
                    future: remoteSubtitles,
                    builder: (context, snapshot) {
                      if (!snapshot.hasData) return const Padding(padding: EdgeInsets.all(16), child: CircularProgressIndicator());
                      return Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          for (final subtitle in snapshot.data!)
                            _menuTile(subtitle.label, _selected.subtitle.title == subtitle.label, () async {
                              try {
                                final text = await StreamResolver.subtitleText(widget.source, subtitle);
                                if (!mounted || !context.mounted) return;
                                _externalSubtitleText = _toVtt(text);
                                _externalSubtitleTitle = subtitle.label;
                                _externalSubtitleLanguage = subtitle.language;
                                await _player.setSubtitleTrack(
                                  SubtitleTrack.data(_shiftVtt(_externalSubtitleText!, _subtitleDelay), title: subtitle.label, language: subtitle.language),
                                );
                                if (context.mounted) Navigator.pop(context);
                              } catch (error) {
                                debugPrint('[MediaKitPlayer] subtitle failed: $error');
                                if (context.mounted) {
                                  updateMenu(() => subtitleError = 'Could not load subtitles. Try another track.');
                                }
                              }
                            }),
                        ],
                      );
                    },
                  ),
                  if (subtitleError != null)
                    Padding(
                      padding: const EdgeInsets.all(12),
                      child: Text(subtitleError!, style: const TextStyle(color: Colors.redAccent)),
                    ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> _uploadSubtitle() async {
    const typeGroup = XTypeGroup(label: 'subtitles', extensions: ['srt', 'vtt', 'txt']);
    final file = await openFile(acceptedTypeGroups: [typeGroup]);
    if (file == null) return;
    final raw = await file.readAsString();
    _externalSubtitleText = _toVtt(raw);
    _externalSubtitleTitle = file.name;
    _externalSubtitleLanguage = null;
    await _player.setSubtitleTrack(SubtitleTrack.data(_shiftVtt(_externalSubtitleText!, _subtitleDelay), title: file.name));
  }

  Future<void> _changeSubtitleDelay(Duration change, void Function(void Function()) updateMenu, void Function(String?) setError) async {
    final text = _externalSubtitleText;
    if (text == null) return;
    final previousDelay = _subtitleDelay;
    setState(() => _subtitleDelay += change);
    try {
      await _player.setSubtitleTrack(SubtitleTrack.data(_shiftVtt(text, _subtitleDelay), title: _externalSubtitleTitle, language: _externalSubtitleLanguage));
      if (!mounted) return;
      _reportSession();
      updateMenu(() => setError(null));
    } catch (error) {
      debugPrint('[MediaKitPlayer] subtitle timing adjustment failed: $error');
      if (!mounted) return;
      setState(() => _subtitleDelay = previousDelay);
      _reportSession();
      updateMenu(() => setError('Could not adjust subtitle timing. Try selecting the subtitle again.'));
    }
  }

  /// Converts SRT to WebVTT, leaving existing VTT untouched, mirroring the
  /// reference player's `srtToVtt`.
  static String _toVtt(String input) {
    var text = input.replaceAll('\uFEFF', '').replaceAll('\r\n', '\n').replaceAll('\r', '\n');
    if (text.trimLeft().startsWith('WEBVTT')) return normalizeAssOverrides(text);
    text = text.replaceAllMapped(RegExp(r'(\d{2}:\d{2}:\d{2}),(\d{3})'), (m) => '${m[1]}.${m[2]}');
    return 'WEBVTT\n\n${normalizeAssOverrides(text.trimLeft())}';
  }

  static String _shiftVtt(String input, Duration delay) {
    final milliseconds = delay.inMilliseconds;
    if (milliseconds == 0) return input;
    final cueTiming = RegExp(r'^((?:\d{2,}:)?\d{2}:\d{2}\.\d{3}) --> ((?:\d{2,}:)?\d{2}:\d{2}\.\d{3})(.*)$', multiLine: true);
    return input.replaceAllMapped(cueTiming, (match) {
      final start = _vttTimeToMilliseconds(match[1]!) + milliseconds;
      final end = _vttTimeToMilliseconds(match[2]!) + milliseconds;
      return '${_vttTimeFromMilliseconds(start < 0 ? 0 : start)} --> ${_vttTimeFromMilliseconds(end < 0 ? 0 : end)}${match[3]}';
    });
  }

  static int _vttTimeToMilliseconds(String value) {
    final parts = value.split(':');
    final seconds = parts.removeLast().split('.');
    final second = int.parse(seconds[0]);
    final millisecond = int.parse(seconds[1]);
    final minutes = int.parse(parts.removeLast());
    final hours = parts.isEmpty ? 0 : int.parse(parts.single);
    return ((hours * 60 + minutes) * 60 + second) * 1000 + millisecond;
  }

  static String _vttTimeFromMilliseconds(int value) {
    final hours = value ~/ 3600000;
    final minutes = value ~/ 60000 % 60;
    final seconds = value ~/ 1000 % 60;
    final milliseconds = value % 1000;
    return '${hours.toString().padLeft(2, '0')}:${minutes.toString().padLeft(2, '0')}:${seconds.toString().padLeft(2, '0')}.${milliseconds.toString().padLeft(3, '0')}';
  }

  Widget _menuHeader(String text) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
    child: Align(
      alignment: Alignment.centerLeft,
      child: Text(
        text.toUpperCase(),
        style: const TextStyle(color: Colors.white54, fontSize: 12, letterSpacing: 1.2, fontWeight: FontWeight.bold),
      ),
    ),
  );

  Widget _actionRow(List<(String, IconData, VoidCallback)> actions) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
    child: Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final (label, icon, onPressed) in actions)
          OutlinedButton.icon(
            onPressed: onPressed,
            icon: Icon(icon, size: 18),
            label: Text(label),
            style: OutlinedButton.styleFrom(foregroundColor: Colors.white),
          ),
      ],
    ),
  );

  Widget _choiceRow<T>(String label, Map<T, String> options, T selected, ValueChanged<T> onSelected) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
    child: Row(
      children: [
        SizedBox(
          width: 92,
          child: Text(label, style: const TextStyle(color: Colors.white70)),
        ),
        Expanded(
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final MapEntry(key: value, value: text) in options.entries)
                ChoiceChip(label: Text(text), selected: value == selected, onSelected: (_) => onSelected(value)),
            ],
          ),
        ),
      ],
    ),
  );

  Widget _menuTile(String label, bool selected, VoidCallback onTap) => ListTile(
    dense: true,
    leading: Icon(selected ? Icons.radio_button_checked : Icons.radio_button_unchecked, color: selected ? const Color(0xFFE50914) : Colors.white38, size: 20),
    title: Text(label, style: const TextStyle(color: Colors.white)),
    onTap: onTap,
  );

  String _qualityLabel(VideoTrack track) {
    if (track.id == 'auto') return 'Auto';
    if (track.h != null) return '${track.h}p';
    return _trackLabel(track.title, track.language, track.id);
  }

  String _trackLabel(String? title, String? language, String id) {
    if (id == 'auto') return 'Auto';
    if (title != null && title.isNotEmpty) return title;
    if (language != null && language.isNotEmpty) return language;
    return 'Track $id';
  }

  String _fmt(Duration d) {
    final seconds = d.inSeconds;
    final h = seconds ~/ 3600;
    final m = (seconds % 3600) ~/ 60;
    final s = seconds % 60;
    final mm = h > 0 ? m.toString().padLeft(2, '0') : m.toString();
    return h > 0 ? '$h:$mm:${s.toString().padLeft(2, '0')}' : '$mm:${s.toString().padLeft(2, '0')}';
  }
}

enum _SwipeKind { seek, volume, brightness }

/// Tracks a touch swipe from its starting point; its kind is fixed by the first
/// movement (horizontal seeks, vertical adjusts volume or brightness by side).
class _TouchSwipe {
  _TouchSwipe({required this.start, required this.size, required this.volume, required this.brightness, required this.position});

  final Offset start;
  final Size size;
  final double volume;
  final double brightness;
  final Duration position;
  _SwipeKind? kind;
  Duration? target;
}
