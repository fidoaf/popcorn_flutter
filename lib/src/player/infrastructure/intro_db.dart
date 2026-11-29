import 'dart:convert';

import 'package:http/http.dart' as http;

final class SkipSegment {
  const SkipSegment({required this.start, this.end});

  final Duration start;
  final Duration? end;

  bool contains(Duration position) => position >= start && (end == null || position < end!);
}

final class IntroDbTimestamps {
  const IntroDbTimestamps({this.intros = const [], this.recaps = const [], this.credits = const [], this.previews = const []});

  final List<SkipSegment> intros;
  final List<SkipSegment> recaps;
  final List<SkipSegment> credits;

  /// "Next time on…" previews, often running to the end of the media (`end == null`).
  final List<SkipSegment> previews;

  /// Every known segment, for highlighting on a seek bar.
  List<SkipSegment> get segments => [...recaps, ...intros, ...credits, ...previews];

  factory IntroDbTimestamps.fromJson(Map<String, dynamic> json) {
    List<SkipSegment> segments(String key) {
      final values = json[key];
      if (values == null) return const [];
      if (values is! List) throw FormatException('IntroDB $key must be an array');
      // IntroDB returns placeholder/degenerate segments (e.g. start_ms == end_ms == 0);
      // drop them individually so one bad entry doesn't disable every skip control.
      return values
          .map((value) {
            if (value is! Map) return null;
            final start = value['start_ms'];
            final end = value['end_ms'];
            if ((start != null && (start is! num || !start.isFinite || start < 0)) ||
                (end != null && (end is! num || !end.isFinite || end < 0)) ||
                (start == null && end == null) ||
                (end is num && end <= (start ?? 0))) {
              return null;
            }
            return SkipSegment(
              start: Duration(milliseconds: (start as num?)?.round() ?? 0),
              end: end == null ? null : Duration(milliseconds: (end as num).round()),
            );
          })
          .nonNulls
          .toList(growable: false);
    }

    return IntroDbTimestamps(intros: segments('intro'), recaps: segments('recap'), credits: segments('credits'), previews: segments('preview'));
  }

  SkipSegment? previewAt(Duration position) => previews.where((segment) => segment.contains(position)).firstOrNull;

  SkipSegment? introAt(Duration position, Duration duration) => _skippableAt(intros, position, duration);

  SkipSegment? recapAt(Duration position, Duration duration) => _skippableAt(recaps, position, duration);

  static SkipSegment? _skippableAt(List<SkipSegment> segments, Duration position, Duration duration) =>
      segments.where((segment) => segment.end != null && segment.end! <= duration && segment.contains(position)).firstOrNull;

  bool creditsAt(Duration position) => credits.any((segment) => segment.contains(position));

  bool nextEpisodeAt(Duration position, Duration duration) =>
      creditsAt(position) ||
      (credits.isEmpty && duration > Duration.zero && position >= Duration.zero && position <= duration && duration - position <= const Duration(seconds: 20));
}

Future<IntroDbTimestamps> loadIntroDbTimestamps({required int tmdbId, required Duration duration, int? season, int? episode, http.Client? client}) async {
  final uri = Uri.https('api.theintrodb.org', '/v4/media', {
    'tmdb_id': '$tmdbId',
    'duration_ms': '${duration.inMilliseconds}',
    if (season != null) 'season': '$season',
    if (episode != null) 'episode': '$episode',
  });
  final response = await (client == null ? http.get(uri) : client.get(uri)).timeout(const Duration(seconds: 10));
  if (response.statusCode == 404) return const IntroDbTimestamps();
  if (response.statusCode != 200) throw http.ClientException('IntroDB request failed (${response.statusCode})', uri);
  final json = jsonDecode(response.body);
  if (json is! Map<String, dynamic>) throw const FormatException('Invalid IntroDB response');
  return IntroDbTimestamps.fromJson(json);
}
