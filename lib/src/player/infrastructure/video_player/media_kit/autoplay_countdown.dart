import 'dart:async';

import 'package:flutter/foundation.dart';

/// Counts down to the next episode while its prompt is shown, mirroring the
/// hosted player's autoplay.
///
/// The countdown only advances while playback runs, resets when the prompt
/// disappears (for example after seeking back out of the credits), and fires
/// [onElapsed] at most once per episode. [cancel] stops autoplay for the rest
/// of the episode.
class AutoplayCountdown extends ChangeNotifier {
  AutoplayCountdown({required this.onElapsed, this.seconds = 10});

  final VoidCallback onElapsed;
  final int seconds;

  int? _remaining;
  bool _done = false;
  Timer? _timer;

  /// Seconds left, or `null` when no countdown is shown.
  int? get remaining => _remaining;

  /// Updates the countdown for the current prompt and playback state.
  void update({required bool eligible, required bool playing}) {
    if (_done || !eligible) {
      _stop();
      return;
    }
    if (_remaining == null) {
      _remaining = seconds;
      notifyListeners();
    }
    if (!playing) {
      _timer?.cancel();
      _timer = null;
      return;
    }
    _timer ??= Timer.periodic(const Duration(seconds: 1), (_) {
      final remaining = _remaining! - 1;
      if (remaining <= 0) {
        _advance();
        return;
      }
      _remaining = remaining;
      notifyListeners();
    });
  }

  /// Advances immediately when playback reaches the end, unless cancelled.
  void complete({required bool eligible}) {
    if (!_done && eligible) _advance();
  }

  void cancel() {
    _done = true;
    _stop();
  }

  void _advance() {
    _done = true;
    _stop();
    onElapsed();
  }

  void _stop() {
    _timer?.cancel();
    _timer = null;
    if (_remaining == null) return;
    _remaining = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}
