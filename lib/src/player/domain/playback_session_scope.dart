import 'package:flutter/widgets.dart';
import 'package:popcorn_flutter/src/player/domain/playback_session.dart';
import 'package:popcorn_flutter/src/search/domain/media_episode.dart';
import 'package:popcorn_flutter/src/search/domain/media_season.dart';

/// Lets in-player overlays browse a series and jump to another episode.
final class EpisodeNavigation {
  const EpisodeNavigation({required this.seasons, required this.episodes, required this.onSelected});

  final Future<List<MediaSeason>> Function() seasons;
  final Future<List<MediaEpisode>> Function(int season) episodes;
  final void Function(int season, int episode) onSelected;
}

class PlaybackSessionScope extends InheritedWidget {
  const PlaybackSessionScope({
    super.key,
    required super.child,
    required this.initial,
    required this.onChanged,
    required this.mediaId,
    required this.mediaType,
    this.season,
    this.episode,
    this.onNextEpisode,
    this.nextSeason,
    this.episodeNavigation,
    this.shareLink,
    this.onWatched,
  });

  /// Fraction of the runtime after which a video counts as watched, even if
  /// the viewer leaves during the end credits.
  static const watchedFraction = 0.9;

  /// Whether [position] is far enough into [duration] to count as watched.
  static bool isWatchedPosition(Duration position, Duration duration) =>
      duration > Duration.zero && position.inMilliseconds >= duration.inMilliseconds * watchedFraction;

  final PlaybackSession initial;
  final ValueChanged<PlaybackSession> onChanged;
  final int mediaId;
  final String mediaType;
  final int? season;
  final int? episode;
  final VoidCallback? onNextEpisode;
  final int? nextSeason;
  final EpisodeNavigation? episodeNavigation;

  /// Builds a shareable link that opens this title at the given position.
  final String Function(Duration at)? shareLink;

  /// Called when the current video has been watched to the end (or past
  /// [watchedFraction]). May fire more than once per video.
  final VoidCallback? onWatched;

  String get nextEpisodeLabel => season != null && nextSeason != null && nextSeason! > season! ? 'Next season' : 'Next episode';

  static PlaybackSessionScope? of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<PlaybackSessionScope>();

  void accept(dynamic message) {
    if (message is! Map || !['popcorn:playback', 'popcorn:next'].contains(message['type'])) return;
    final media = message['media'];
    final session = message['session'];
    if (media is! Map || session is! Map) return;
    if (media['id'].toString() != mediaId.toString() || media['type'] != mediaType) return;
    if (mediaType == 'tv' && (media['season'].toString() != season.toString() || media['episode'].toString() != episode.toString())) return;
    try {
      final playback = PlaybackSession.fromJson(Map<String, dynamic>.from(session));
      final duration = session['durationSeconds'];
      final watched =
          message['type'] == 'popcorn:next' ||
          message['event'] == 'ended' ||
          (duration is num &&
              duration.isFinite &&
              isWatchedPosition(Duration(milliseconds: (playback.positionSeconds * 1000).round()), Duration(milliseconds: (duration * 1000).round())));
      onChanged(playback);
      if (watched) onWatched?.call();
      if (message['type'] == 'popcorn:next') onNextEpisode?.call();
    } on TypeError {
      return;
    }
  }

  @override
  bool updateShouldNotify(PlaybackSessionScope oldWidget) =>
      initial != oldWidget.initial ||
      mediaId != oldWidget.mediaId ||
      mediaType != oldWidget.mediaType ||
      season != oldWidget.season ||
      episode != oldWidget.episode ||
      nextSeason != oldWidget.nextSeason ||
      onNextEpisode != oldWidget.onNextEpisode ||
      episodeNavigation != oldWidget.episodeNavigation ||
      shareLink != oldWidget.shareLink ||
      onWatched != oldWidget.onWatched ||
      onChanged != oldWidget.onChanged;
}
