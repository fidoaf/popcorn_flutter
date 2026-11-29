import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';

/// Renders seek-bar thumbnails from a hidden, muted copy of the stream, like the
/// hosted player's preview video.
///
/// The copy opens lazily on first use, prefers the lowest HLS bitrate, skips
/// audio and uses fast keyframe seeks. Requests made while a seek is in flight
/// are coalesced so only the latest hovered time is decoded next.
class SeekThumbnailPreview {
  SeekThumbnailPreview(this.media);

  final Media media;

  Player? _player;
  VideoController? _controller;
  Future<void>? _opening;
  Duration? _pending;
  bool _seeking = false;
  bool _disposed = false;

  /// The preview's video output, available once [show] has been called.
  VideoController? get controller => _controller;

  /// Seeks the preview to [position], opening it on first use.
  Future<void> show(Duration position) async {
    if (_disposed) return;
    _pending = position;
    _opening ??= _open();
    await _opening;
    if (_seeking || _disposed) return;
    _seeking = true;
    try {
      while (_pending != null && !_disposed) {
        final target = _pending!;
        _pending = null;
        await _player!.seek(target);
      }
    } catch (error) {
      debugPrint('[SeekThumbnailPreview] seek failed: $error');
    } finally {
      _seeking = false;
    }
  }

  Future<void> _open() async {
    final player = Player(configuration: const PlayerConfiguration(muted: true, bufferSize: 4 * 1024 * 1024));
    _player = player;
    _controller = VideoController(player, configuration: const VideoControllerConfiguration(width: 320, height: 180));
    final platform = player.platform;
    if (platform is NativePlayer) {
      // Web builds compile against a stub NativePlayer without setProperty, so
      // call it dynamically; this branch only runs on native platforms.
      final dynamic native = platform;
      for (final (property, value) in const [('hls-bitrate', 'min'), ('aid', 'no'), ('sid', 'no'), ('hr-seek', 'no')]) {
        try {
          await native.setProperty(property, value);
        } catch (error) {
          debugPrint('[SeekThumbnailPreview] could not set $property: $error');
        }
      }
    }
    if (_disposed) return;
    await player.open(media, play: false);
  }

  Future<void> dispose() async {
    _disposed = true;
    await _opening?.catchError((Object _) {});
    await _player?.dispose();
    _player = null;
    _controller = null;
  }
}
