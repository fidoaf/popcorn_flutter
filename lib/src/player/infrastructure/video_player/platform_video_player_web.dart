import 'dart:js_interop';
import 'dart:ui_web' as ui_web;

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:popcorn_flutter/src/player/domain/media_source.dart';
import 'package:popcorn_flutter/src/player/domain/playback_session_scope.dart';
import 'package:popcorn_flutter/src/player/domain/video_player.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/fullscreen_controller_factory.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/media_kit_video_player.dart';
import 'package:popcorn_flutter/src/player/view/player_controls_scope.dart';
import 'package:web/web.dart' as web;

/// Web playback renders the source in a plain `<iframe>` by default, or uses the
/// native `media_kit` player when [engine] selects it.
///
/// `flutter_inappwebview_web` always stamps a `sandbox` attribute on its iframe
/// (and, in this version, offers no way to remove it), which some providers
/// reject ("Sandbox is not allowed"). Embedding directly lets us control — and
/// by default omit — the sandbox.
VideoPlayer createPlatformVideoPlayer({
  Key? key,
  required MediaSource source,
  ValueChanged<Uri>? onUrlChanged,
  VideoPlayerEngine engine = VideoPlayerEngine.webView,
  List<Uri> alternates = const <Uri>[],
}) => switch (engine) {
  VideoPlayerEngine.mediaKit => MediaKitVideoPlayer(
    key: key,
    source: source,
    fullscreenController: FullscreenControllerFactory.create(),
    alternates: alternates,
    onUrlChanged: onUrlChanged,
  ),
  VideoPlayerEngine.webView => WebVideoPlayer(key: key, source: source, onUrlChanged: onUrlChanged),
};

/// A [VideoPlayer] that embeds the source in a raw `<iframe>` platform view.
final class WebVideoPlayer extends VideoPlayer {
  WebVideoPlayer({super.key, required super.source, super.onUrlChanged}) : _viewType = 'popcorn-iframe-${source.url}?sandbox=${source.sandbox}' {
    _registerViewFactory(_viewType, source);
  }

  final String _viewType;

  /// View types already registered this session; registration is process-wide
  /// and must happen at most once per type.
  static final Set<String> _registered = <String>{};

  /// The `sandbox` tokens applied when a source opts into sandboxed playback
  /// (`sandbox: true`); enough for the embedded player to run while still
  /// blocking top-level navigation and downloads.
  static const _sandboxTokens = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation';

  static void _registerViewFactory(String viewType, MediaSource source) {
    if (!_registered.add(viewType)) return;
    ui_web.platformViewRegistry.registerViewFactory(viewType, (int viewId) {
      final iframe = web.HTMLIFrameElement()
        ..allow = 'fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-write'
        ..allowFullscreen = true
        ..referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.style
        ..border = 'none'
        ..height = '100%'
        ..width = '100%';
      // Only sandbox when the source explicitly opts in; the attribute is
      // omitted otherwise so providers that refuse sandboxed frames can play.
      if (source.sandbox == true) iframe.setAttribute('sandbox', _sandboxTokens);
      // Prefer inline HTML (e.g. a self-contained YouTube host) when provided.
      if (source.data != null) {
        iframe.srcdoc = source.data!.toJS;
      } else {
        iframe.src = source.url.toString();
      }
      return iframe;
    });
  }

  @override
  Widget build(BuildContext context) => _SessionIframe(viewType: _viewType, source: source);
}

class _SessionIframe extends StatefulWidget {
  const _SessionIframe({required this.viewType, required this.source});

  final String viewType;
  final MediaSource source;

  @override
  State<_SessionIframe> createState() => _SessionIframeState();
}

class _SessionIframeState extends State<_SessionIframe> {
  web.HTMLIFrameElement? _iframe;
  PlaybackSessionScope? _scope;
  late final JSFunction _listener;

  @override
  void initState() {
    super.initState();
    _listener = ((web.MessageEvent event) {
      if (_iframe == null || event.origin != widget.source.url.origin || !event.source.strictEquals(_iframe!.contentWindow).toDart) return;
      final message = event.data.dartify();
      if (kDebugMode && message is Map && message['type'] == 'popcorn:playback') debugPrint('[VideoPlayer] Playback event: ${message['event']}');
      if (mounted) PlayerControlsScope.controllerOf(context)?.accept(message);
      _scope?.accept(message);
    }).toJS;
    web.window.addEventListener('message', _listener);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _scope = PlaybackSessionScope.of(context);
    // Third-party embeds never report playback/activity, so assume playing to
    // let the host overlays auto-hide when idle.
    // Deferred: notifying listeners during build would break the overlay.
    if (widget.source.url.path != '/player') {
      final controls = PlayerControlsScope.controllerOf(context);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || controls == null) return;
        controls.hideDelay = const Duration(seconds: 5);
        controls.playing = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) =>
      HtmlElementView(viewType: widget.viewType, onPlatformViewCreated: _onIframeCreated);

  void _onIframeCreated(int id) {
    final iframe = _iframe = ui_web.platformViewRegistry.getViewById(id) as web.HTMLIFrameElement;
    if (widget.source.url.path == '/player') return;
    // A cross-origin frame swallows pointer moves, but entering/leaving it and
    // clicking into it (focus moves to the frame) are visible from here.
    void wake(web.Event _) {
      if (mounted) PlayerControlsScope.controllerOf(context)?.show();
    }
    iframe.addEventListener('mouseenter', wake.toJS);
    iframe.addEventListener('mouseleave', wake.toJS);
    web.window.addEventListener('blur', _blurListener);
  }

  late final JSFunction _blurListener = ((web.Event _) {
    if (mounted && web.document.activeElement == _iframe) PlayerControlsScope.controllerOf(context)?.show();
  }).toJS;

  @override
  void dispose() {
    web.window.removeEventListener('message', _listener);
    web.window.removeEventListener('blur', _blurListener);
    if (web.document.fullscreenElement != null) {
      web.document.exitFullscreen().toDart.catchError((Object error) {
        debugPrint('[VideoPlayer] Could not exit fullscreen: $error');
        return null;
      });
    }
    super.dispose();
  }
}
