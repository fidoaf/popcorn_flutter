import 'package:flutter_test/flutter_test.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/autoplay_countdown.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/player_preferences.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/subtitle_format.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('ASS override tags become WebVTT markup or are removed instead of shown', () {
    expect(normalizeAssOverrides(r'{\an8}[businessman] They do look a lot like us.'), '[businessman] They do look a lot like us.');
    expect(normalizeAssOverrides(r'{\i1}Ital{\i0} {\b1\u1}both{\b0\u0}'), '<i>Ital</i> <b><u>both</b></u>');
    expect(normalizeAssOverrides(r'{\blur3\bord2\b700\c&H00FFFF&\pos(1,2)\fad(200,200)}Clean'), '<b>Clean');
    expect(normalizeAssOverrides(r'One\NTwo\nThree\hFour'), 'One\nTwo\nThree\u00a0Four');
    expect(normalizeAssOverrides('{MicroDVD style}Kept <i>vtt</i>'), 'Kept <i>vtt</i>');
  });

  testWidgets('autoplay counts down only while playing, resets when the prompt hides, and fires once', (tester) async {
    var advances = 0;
    final countdown = AutoplayCountdown(onElapsed: () => advances++);
    addTearDown(countdown.dispose);

    countdown.update(eligible: true, playing: true);
    expect(countdown.remaining, 10);
    await tester.pump(const Duration(seconds: 3));
    expect(countdown.remaining, 7);

    countdown.update(eligible: true, playing: false);
    await tester.pump(const Duration(seconds: 5));
    expect(countdown.remaining, 7, reason: 'Paused playback pauses the countdown');

    countdown.update(eligible: false, playing: true);
    expect(countdown.remaining, isNull, reason: 'Seeking out of the credits resets it');
    countdown.update(eligible: true, playing: true);
    expect(countdown.remaining, 10);
    await tester.pump(const Duration(seconds: 10));
    expect(advances, 1);
    expect(countdown.remaining, isNull);

    countdown.update(eligible: true, playing: true);
    countdown.complete(eligible: true);
    await tester.pump(const Duration(seconds: 20));
    expect(advances, 1, reason: 'Each episode advances at most once');
  });

  testWidgets('cancelled autoplay neither counts down nor advances at the end', (tester) async {
    var advances = 0;
    final countdown = AutoplayCountdown(onElapsed: () => advances++);
    addTearDown(countdown.dispose);

    countdown.update(eligible: true, playing: true);
    countdown.cancel();
    expect(countdown.remaining, isNull);
    countdown.update(eligible: true, playing: true);
    countdown.complete(eligible: true);
    await tester.pump(const Duration(seconds: 20));
    expect(advances, 0);

    final ending = AutoplayCountdown(onElapsed: () => advances++);
    addTearDown(ending.dispose);
    ending.complete(eligible: false);
    expect(advances, 0, reason: 'Nothing advances without a next episode');
    ending.complete(eligible: true);
    expect(advances, 1, reason: 'Reaching the end advances immediately');
  });

  test('player preferences round-trip and ignore out-of-range stored values', () async {
    SharedPreferences.setMockInitialValues({});
    expect((await PlayerPreferences.load()).volume, 1);

    await const PlayerPreferences(
      volume: 0.4,
      showRemainingTime: true,
      subtitleScale: 1.5,
      subtitleBackground: 0,
      raisedSubtitles: true,
      pictureFit: 'cover',
    ).save();
    final loaded = await PlayerPreferences.load();
    expect(
      [loaded.volume, loaded.showRemainingTime, loaded.subtitleScale, loaded.subtitleBackground, loaded.raisedSubtitles, loaded.pictureFit],
      [0.4, true, 1.5, 0.0, true, 'cover'],
    );

    SharedPreferences.setMockInitialValues({'player.volume': 7.0, 'player.subtitleScale': 3.0, 'player.subtitleBackground': -1.0, 'player.pictureFit': 'zoom'});
    final sanitized = await PlayerPreferences.load();
    expect([sanitized.volume, sanitized.subtitleScale, sanitized.subtitleBackground, sanitized.pictureFit], [1.0, 1.0, 0.0, 'contain']);

    SharedPreferences.setMockInitialValues({'player.volume': 0.0, 'player.muted': true});
    expect((await PlayerPreferences.load()).volume, 1, reason: 'A silent stored volume (or a legacy mute) never starts playback silent');
  });
}
