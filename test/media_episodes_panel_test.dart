import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:popcorn_flutter/src/details/view/media_xray_overlay.dart';
import 'package:popcorn_flutter/src/player/domain/playback_session.dart';
import 'package:popcorn_flutter/src/player/domain/playback_session_scope.dart';
import 'package:popcorn_flutter/src/search/domain/media_details.dart';
import 'package:popcorn_flutter/src/search/domain/media_episode.dart';
import 'package:popcorn_flutter/src/search/domain/media_item.dart';
import 'package:popcorn_flutter/src/search/domain/media_season.dart';

void main() {
  final released = DateTime(2020);
  final unreleased = DateTime.now().add(const Duration(days: 30));

  Widget overlay({required String mediaType, required List<(int, int)> selections}) => MaterialApp(
    home: PlaybackSessionScope(
      initial: const PlaybackSession(),
      onChanged: (_) {},
      mediaId: 7,
      mediaType: mediaType,
      season: 1,
      episode: 2,
      episodeNavigation: EpisodeNavigation(
        seasons: () async => const [
          MediaSeason(seasonNumber: 0, name: 'Specials'),
          MediaSeason(seasonNumber: 1, name: 'Season 1'),
          MediaSeason(seasonNumber: 2, name: 'Season 2'),
        ],
        episodes: (season) async => [
          MediaEpisode(episodeNumber: 1, name: 'S$season pilot', airDate: released, runtime: const Duration(minutes: 42)),
          MediaEpisode(episodeNumber: 2, name: 'S$season second', airDate: released),
          MediaEpisode(episodeNumber: 3, name: 'S$season future', airDate: unreleased),
        ],
        onSelected: (season, episode) => selections.add((season, episode)),
      ),
      child: MediaXRayOverlay(
        item: const MediaItem(id: 7, title: 'Show', overview: ''),
        detailsLoader: () async => const MediaDetails(),
        child: const ColoredBox(color: Colors.black),
      ),
    ),
  );

  testWidgets('episode picker lists seasons and jumps to released episodes', (tester) async {
    final selections = <(int, int)>[];
    await tester.pumpWidget(overlay(mediaType: 'tv', selections: selections));
    await tester.tap(find.text('Episodes'));
    await tester.pumpAndSettle();

    final chips = tester.widgetList<ChoiceChip>(find.byType(ChoiceChip)).map((chip) => (chip.label as Text).data).toList();
    expect(chips, ['Season 1', 'Season 2', 'Specials'], reason: 'Specials are listed last');
    expect(find.text('Now playing'), findsOneWidget);
    expect(find.text('42 min'), findsOneWidget);
    expect(find.text('Not yet aired'), findsOneWidget);

    await tester.tap(find.text('3. S1 future'));
    await tester.tap(find.text('2. S1 second'));
    await tester.pumpAndSettle();
    expect(selections, isEmpty, reason: 'Unreleased and currently playing episodes are not selectable');

    await tester.tap(find.text('Season 2'));
    await tester.pumpAndSettle();
    expect(find.text('Now playing'), findsNothing);
    await tester.tap(find.text('2. S2 second'));
    await tester.pumpAndSettle();
    expect(selections, [(2, 2)]);
    expect(find.text('2. S2 second').hitTestable(), findsNothing, reason: 'Choosing an episode closes the panel');
  });

  testWidgets('movies show no episode picker', (tester) async {
    await tester.pumpWidget(overlay(mediaType: 'movie', selections: []));
    expect(find.text('Episodes'), findsNothing);
    expect(find.text('Cast & info').hitTestable(), findsOneWidget);
  });
}
