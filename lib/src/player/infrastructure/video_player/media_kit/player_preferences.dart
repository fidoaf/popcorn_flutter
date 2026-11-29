import 'package:shared_preferences/shared_preferences.dart';

/// Viewer preferences that persist across native playback sessions, matching
/// the hosted player's `localStorage` preferences.
final class PlayerPreferences {
  const PlayerPreferences({
    this.volume = 1,
    this.showRemainingTime = false,
    this.subtitleScale = 1,
    this.subtitleBackground = 0.67,
    this.raisedSubtitles = false,
    this.pictureFit = 'contain',
  });

  static const subtitleScales = [0.75, 1.0, 1.5, 2.0];
  static const subtitleBackgrounds = [0.0, 0.5, 0.67, 1.0];
  static const pictureFits = ['contain', 'cover', 'fill'];

  static const _prefix = 'player.';

  /// Last audible volume, between 0 (exclusive) and 1. Mute is deliberately not
  /// remembered, so every video starts with sound at this level.
  final double volume;
  final bool showRemainingTime;
  final double subtitleScale;

  /// Opacity of the black box behind subtitle text, between 0 and 1.
  final double subtitleBackground;
  final bool raisedSubtitles;

  /// How the picture fills the screen: `contain` (fit), `cover` (fill/crop) or `fill` (stretch).
  final String pictureFit;

  static Future<PlayerPreferences> load() async {
    final prefs = await SharedPreferences.getInstance();
    double ratio(String key, double fallback) => (prefs.getDouble('$_prefix$key') ?? fallback).clamp(0.0, 1.0);
    final scale = prefs.getDouble('${_prefix}subtitleScale');
    final fit = prefs.getString('${_prefix}pictureFit');
    final volume = prefs.getDouble('${_prefix}volume');
    return PlayerPreferences(
      volume: volume != null && volume > 0 ? volume.clamp(0.0, 1.0) : 1,
      showRemainingTime: prefs.getBool('${_prefix}remainingTime') ?? false,
      subtitleScale: subtitleScales.contains(scale) ? scale! : 1,
      subtitleBackground: ratio('subtitleBackground', 0.67),
      raisedSubtitles: prefs.getBool('${_prefix}raisedSubtitles') ?? false,
      pictureFit: pictureFits.contains(fit) ? fit! : 'contain',
    );
  }

  Future<void> save() async {
    final prefs = await SharedPreferences.getInstance();
    await Future.wait([
      prefs.setDouble('${_prefix}volume', volume),
      prefs.setBool('${_prefix}remainingTime', showRemainingTime),
      prefs.setDouble('${_prefix}subtitleScale', subtitleScale),
      prefs.setDouble('${_prefix}subtitleBackground', subtitleBackground),
      prefs.setBool('${_prefix}raisedSubtitles', raisedSubtitles),
      prefs.setString('${_prefix}pictureFit', pictureFit),
    ]);
  }

  PlayerPreferences copyWith({
    double? volume,
    bool? showRemainingTime,
    double? subtitleScale,
    double? subtitleBackground,
    bool? raisedSubtitles,
    String? pictureFit,
  }) => PlayerPreferences(
    volume: volume ?? this.volume,
    showRemainingTime: showRemainingTime ?? this.showRemainingTime,
    subtitleScale: subtitleScale ?? this.subtitleScale,
    subtitleBackground: subtitleBackground ?? this.subtitleBackground,
    raisedSubtitles: raisedSubtitles ?? this.raisedSubtitles,
    pictureFit: pictureFit ?? this.pictureFit,
  );
}
