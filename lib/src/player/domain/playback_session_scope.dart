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
  });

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
      onChanged(PlaybackSession.fromJson(Map<String, dynamic>.from(session)));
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
      onChanged != oldWidget.onChanged;
}
