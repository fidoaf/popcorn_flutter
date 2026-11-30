import 'package:popcorn_flutter/src/player/domain/playback_session.dart';
import 'package:popcorn_flutter/src/search/domain/media_item.dart';
import 'package:popcorn_flutter/src/search/domain/media_type.dart';

/// A [MediaItem] the user has started watching, together with the [MediaType]
/// it belongs to and, for TV series, the [season]/[episode] left off at.
///
/// As with a favorite, the pair `(type, id)` uniquely identifies an entry: a
/// movie and a TV series can share the same numeric [MediaItem.id]. [watchedAt]
/// records when playback last started so the history can be ordered
/// most-recent-first.
final class WatchHistoryEntry {
  const WatchHistoryEntry({
    required this.item,
    required this.type,
    this.season,
    this.episode,
    required this.watchedAt,
    this.playback = const PlaybackSession(),
    this.completedAt,
  });

  final PlaybackSession playback;

  final MediaItem item;
  final MediaType type;

  /// The season currently being watched, for TV series. `null` for movies.
  final int? season;

  /// The episode currently being watched, for TV series. `null` for movies.
  final int? episode;

  /// When playback for this entry last started.
  final DateTime watchedAt;

  /// When the user finished the movie, or the latest released episode of the
  /// series. `null` while the title is still in progress.
  final DateTime? completedAt;

  bool get isCompleted => completedAt != null;

  /// Whether a completed series has aired an episode since it was finished
  /// (e.g. a returning series' new season).
  bool get hasNewEpisodes {
    final completed = completedAt;
    final aired = item.latestEpisodeAirDate;
    return completed != null && type == MediaType.tv && aired != null && aired.isAfter(completed);
  }

  /// Whether the entry belongs in "Continue watching": still in progress, or
  /// completed but with new episodes to watch.
  bool get isContinuable => !isCompleted || hasNewEpisodes;

  /// The season to resume, or `null` for a completed entry so playback picks
  /// the next new episode or starts a rewatch instead of replaying the finale.
  int? get resumeSeason => isCompleted ? null : season;

  /// The episode to resume; see [resumeSeason].
  int? get resumeEpisode => isCompleted ? null : episode;

  /// Whether this entry refers to the same catalogue entry as the pair
  /// [type] / [id].
  bool matches(MediaType type, int id) => this.type == type && item.id == id;

  Map<String, dynamic> toJson() => {
    'type': type.name,
    'id': item.id,
    'title': item.title,
    'overview': item.overview,
    'posterUrl': item.posterUrl?.toString(),
    'releaseDate': item.releaseDate?.toIso8601String(),
    'latestEpisodeAirDate': item.latestEpisodeAirDate?.toIso8601String(),
    'latestEpisodeNumber': item.latestEpisodeNumber,
    'latestSeasonAirDate': item.latestSeasonAirDate?.toIso8601String(),
    'numberOfSeasons': item.numberOfSeasons,
    'releasedSeasonCount': item.releasedSeasonCount,
    'voteAverage': item.voteAverage,
    'season': season,
    'episode': episode,
    'playback': playback.toJson(),
    'watchedAt': watchedAt.toIso8601String(),
    'completedAt': completedAt?.toIso8601String(),
  };

  factory WatchHistoryEntry.fromJson(Map<String, dynamic> json) {
    final posterUrl = json['posterUrl'] as String?;
    final releaseDate = json['releaseDate'] as String?;
    final latestEpisodeAirDate = json['latestEpisodeAirDate'] as String?;
    final latestSeasonAirDate = json['latestSeasonAirDate'] as String?;
    final watchedAt = json['watchedAt'] as String?;
    final completedAt = json['completedAt'] as String?;
    return WatchHistoryEntry(
      completedAt: completedAt == null ? null : DateTime.tryParse(completedAt),
      playback: PlaybackSession.fromJson(Map<String, dynamic>.from(json['playback'] as Map? ?? const {})),
      type: MediaType.values.firstWhere((type) => type.name == json['type'], orElse: () => MediaType.movie),
      season: (json['season'] as num?)?.toInt(),
      episode: (json['episode'] as num?)?.toInt(),
      watchedAt: watchedAt == null ? DateTime.fromMillisecondsSinceEpoch(0) : DateTime.tryParse(watchedAt) ?? DateTime.fromMillisecondsSinceEpoch(0),
      item: MediaItem(
        id: json['id'] as int,
        title: json['title'] as String,
        overview: json['overview'] as String,
        posterUrl: posterUrl == null ? null : Uri.tryParse(posterUrl),
        releaseDate: releaseDate == null ? null : DateTime.tryParse(releaseDate),
        latestEpisodeAirDate: latestEpisodeAirDate == null ? null : DateTime.tryParse(latestEpisodeAirDate),
        latestEpisodeNumber: (json['latestEpisodeNumber'] as num?)?.toInt(),
        latestSeasonAirDate: latestSeasonAirDate == null ? null : DateTime.tryParse(latestSeasonAirDate),
        numberOfSeasons: (json['numberOfSeasons'] as num?)?.toInt(),
        releasedSeasonCount: (json['releasedSeasonCount'] as num?)?.toInt(),
        voteAverage: (json['voteAverage'] as num?)?.toDouble(),
      ),
    );
  }
}
