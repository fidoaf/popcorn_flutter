import 'package:flutter_test/flutter_test.dart';
import 'package:popcorn_flutter/src/app/routing/app_routes.dart';
import 'package:popcorn_flutter/src/search/domain/media_type.dart';

void main() {
  test('launchRouteOf ignores root launches and returns link hash routes', () {
    const base = AppRoutes.publicSiteBase;
    expect(AppRoutes.launchRouteOf(null), isNull);
    expect(AppRoutes.launchRouteOf(base), isNull);
    expect(AppRoutes.launchRouteOf('$base#/'), isNull);
    expect(
      AppRoutes.launchRouteOf('$base#/watch/movie/42?t=90'),
      '/watch/movie/42?t=90',
    );
  });

  test('account settings route is recognized and requires sign-in', () {
    expect(
      AppRoutes.parse(AppRoutes.accountSettings),
      isA<AccountSettingsRoute>(),
    );
    expect(AppRoutes.isPublic(AppRoutes.accountSettings), isFalse);
  });

  test(
    'profile settings route is recognized separately and requires sign-in',
    () {
      expect(
        AppRoutes.parse(AppRoutes.profileSettings),
        isA<ProfileSettingsRoute>(),
      );
      expect(AppRoutes.isPublic(AppRoutes.profileSettings), isFalse);
    },
  );

  test('watch links carry a shared start time that round-trips', () {
    final link = AppRoutes.watch(
      MediaType.tv,
      7,
      season: 1,
      episode: 2,
      at: const Duration(minutes: 1, seconds: 5, milliseconds: 900),
    );
    expect(link, '/watch/tv/7?season=1&episode=2&t=65');
    final request = AppRoutes.parse(link) as WatchRoute;
    expect(request.startAt, const Duration(seconds: 65));
    expect(
      AppRoutes.watch(MediaType.movie, 7, at: Duration.zero),
      '/watch/movie/7',
    );
    expect(AppRoutes.startAtOf(Uri.parse('/watch/movie/7?t=abc')), isNull);
    expect(
      AppRoutes.publicWatchUrl(
        MediaType.movie,
        7,
        at: const Duration(seconds: 3),
      ),
      '${AppRoutes.publicSiteBase}#/watch/movie/7?t=3',
    );
  });

  test('profile edit route retains the requested profile id', () {
    const profileId = 'profile-123';
    final request = AppRoutes.parse(AppRoutes.editProfile(profileId));

    expect(request, isA<ProfileSettingsRoute>());
    expect((request as ProfileSettingsRoute).profileId, profileId);
  });
}
