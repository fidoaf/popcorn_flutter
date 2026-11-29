import 'package:flutter/material.dart';
import 'package:popcorn_flutter/src/details/view/details_translations.dart';
import 'package:popcorn_flutter/src/locale/view/translation_context_extension.dart';
import 'package:popcorn_flutter/src/player/domain/playback_session_scope.dart';
import 'package:popcorn_flutter/src/search/domain/media_episode.dart';
import 'package:popcorn_flutter/src/search/domain/media_season.dart';

/// In-player episode browser (à la Netflix): pick a season, then jump to any
/// released episode without leaving playback.
class MediaEpisodesPanel extends StatefulWidget {
  const MediaEpisodesPanel({super.key, required this.navigation, required this.currentSeason, required this.currentEpisode, required this.onClose});

  final EpisodeNavigation navigation;
  final int? currentSeason;
  final int? currentEpisode;
  final VoidCallback onClose;

  @override
  State<MediaEpisodesPanel> createState() => _MediaEpisodesPanelState();
}

class _MediaEpisodesPanelState extends State<MediaEpisodesPanel> {
  late final Future<List<MediaSeason>> _seasons = widget.navigation.seasons().then((seasons) {
    // Specials (season 0) go last, like most streaming services.
    return [...seasons.where((season) => season.seasonNumber > 0), ...seasons.where((season) => season.seasonNumber == 0)];
  });
  final _episodes = <int, Future<List<MediaEpisode>>>{};
  late int? _season = widget.currentSeason;

  Future<List<MediaEpisode>> _episodesOf(int season) => _episodes[season] ??= widget.navigation.episodes(season);

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    return Padding(
      padding: const EdgeInsets.all(12),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: 760, maxHeight: media.size.height * 0.75),
        child: Material(
          color: const Color(0xF01A1A1A),
          borderRadius: BorderRadius.circular(16),
          clipBehavior: Clip.antiAlias,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 8, 4),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        DetailsTranslations.episodesButton.trOf(context),
                        style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w600, letterSpacing: 0.5),
                      ),
                    ),
                    IconButton(
                      onPressed: widget.onClose,
                      icon: const Icon(Icons.close, color: Colors.white),
                      tooltip: DetailsTranslations.close.trOf(context),
                    ),
                  ],
                ),
              ),
              FutureBuilder<List<MediaSeason>>(
                future: _seasons,
                builder: (context, snapshot) {
                  final seasons = snapshot.data;
                  if (seasons == null || seasons.length < 2) return const SizedBox.shrink();
                  return SizedBox(
                    height: 48,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      itemCount: seasons.length,
                      separatorBuilder: (context, index) => const SizedBox(width: 8),
                      itemBuilder: (context, index) {
                        final season = seasons[index];
                        return Center(
                          child: ChoiceChip(
                            label: Text(season.name),
                            selected: season.seasonNumber == _season,
                            onSelected: (_) => setState(() => _season = season.seasonNumber),
                          ),
                        );
                      },
                    ),
                  );
                },
              ),
              Flexible(child: _season == null ? const SizedBox.shrink() : _buildEpisodes(context, _season!)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildEpisodes(BuildContext context, int season) {
    return FutureBuilder<List<MediaEpisode>>(
      key: ValueKey(season),
      future: _episodesOf(season),
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: CircularProgressIndicator()),
          );
        }
        final episodes = snapshot.data;
        if (snapshot.hasError || episodes == null || episodes.isEmpty) {
          return Padding(
            padding: const EdgeInsets.all(24),
            child: Text(
              (snapshot.hasError ? DetailsTranslations.episodesError : DetailsTranslations.noEpisodes).trOf(context),
              style: const TextStyle(color: Colors.white70),
            ),
          );
        }
        final current = season == widget.currentSeason ? widget.currentEpisode : null;
        return ListView.separated(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
          itemCount: episodes.length,
          separatorBuilder: (context, index) => const SizedBox(height: 8),
          itemBuilder: (context, index) {
            final episode = episodes[index];
            final playing = episode.episodeNumber == current;
            return _EpisodeTile(
              episode: episode,
              playing: playing,
              onTap: !episode.isReleased || playing
                  ? null
                  : () {
                      widget.onClose();
                      widget.navigation.onSelected(season, episode.episodeNumber);
                    },
            );
          },
        );
      },
    );
  }
}

class _EpisodeTile extends StatelessWidget {
  const _EpisodeTile({required this.episode, required this.playing, required this.onTap});

  final MediaEpisode episode;
  final bool playing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final still = episode.stillUrl;
    final runtime = episode.runtime;
    final status = playing
        ? DetailsTranslations.nowPlaying.trOf(context)
        : !episode.isReleased
        ? DetailsTranslations.notYetAired.trOf(context)
        : runtime == null
        ? null
        : '${runtime.inMinutes} min';
    return Material(
      color: playing ? Colors.white.withValues(alpha: 0.12) : Colors.transparent,
      borderRadius: BorderRadius.circular(10),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Opacity(
          opacity: episode.isReleased || playing ? 1 : 0.5,
          child: Padding(
            padding: const EdgeInsets.all(6),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: SizedBox(
                    width: 144,
                    height: 81,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        if (still == null)
                          const ColoredBox(
                            color: Colors.white10,
                            child: Icon(Icons.movie_outlined, color: Colors.white38),
                          )
                        else
                          Image.network(
                            still.toString(),
                            fit: BoxFit.cover,
                            errorBuilder: (context, error, stackTrace) => const ColoredBox(
                              color: Colors.white10,
                              child: Icon(Icons.movie_outlined, color: Colors.white38),
                            ),
                          ),
                        if (onTap != null || playing) Center(child: Icon(playing ? Icons.equalizer : Icons.play_circle_outline, color: Colors.white, size: 32)),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${episode.episodeNumber}. ${episode.name}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
                      ),
                      if (status != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(status, style: TextStyle(color: playing ? const Color(0xFFE50914) : Colors.white54, fontSize: 12)),
                        ),
                      if (episode.overview.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text(
                            episode.overview,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Colors.white60, fontSize: 13, height: 1.3),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
