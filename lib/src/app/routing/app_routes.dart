import 'package:popcorn_flutter/src/search/domain/media_type.dart';

/// Named routes for the whole app.
///
/// Encoding the media type and id in the path (e.g. `/details/movie/603`)
/// makes movie/TV pages deep-linkable: the same URL that the app pushes while
/// navigating can be opened cold from a browser address bar or an App Link.
abstract final class AppRoutes {
  const AppRoutes._();

  static const String landing = '/';
  static const String home = '/home';
  static const String favorites = '/favorites';
  static const String history = '/history';
  static const String trailer = '/trailer';
  static const String privacy = '/privacy';
  static const String terms = '/terms';
  static const String accountSettings = '/account-settings';
  static const String profileSettings = '/profile-settings';

  static String editProfile(String profileId) =>
      '$profileSettings/${Uri.encodeComponent(profileId)}';

  static String liveTvDetails(String id) =>
      '/live-tv/${Uri.encodeComponent(id)}';
  static String liveTvWatch(String id) => '${liveTvDetails(id)}/watch';
  static String radio(String id) => '/radio/${Uri.encodeComponent(id)}';

  static String homeSearch(String query, {MediaType type = MediaType.movie}) =>
      query.trim().isEmpty
      ? home
      : Uri(
          path: home,
          queryParameters: {'q': query.trim(), 'type': type.name},
        ).toString();

  /// `/search/{movie|tv}?q={query}`.
  static String search(String query, {MediaType type = MediaType.movie}) =>
      '/search/${type.name}?q=${Uri.encodeQueryComponent(query)}';

  /// `/details/{movie|tv}/{id}`.
  static String details(MediaType type, int id) => '/details/${type.name}/$id';

  /// `/person/{id}`.
  static String person(int id) => '/person/$id';

  /// `/watch/{movie|tv}/{id}` with optional `?season=&episode=` for TV and
  /// `t=` (whole seconds) to start playback at a shared moment.
  static String watch(
    MediaType type,
    int id, {
    int? season,
    int? episode,
    Duration? at,
  }) {
    final path = '/watch/${type.name}/$id';
    final query = <String, String>{
      if (season != null) 'season': '$season',
      if (episode != null) 'episode': '$episode',
      if (at != null && at.inSeconds > 0) 't': '${at.inSeconds}',
    };
    if (query.isEmpty) return path;
    return '$path?${query.entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value)}').join('&')}';
  }

  /// Public web deployment that resolves the in-app `#/watch/...` deep links.
  static const String publicSiteBase =
      'https://fidoaf.github.io/popcorn_flutter/';

  /// Shareable link that opens [watch] in the public web app.
  static String publicWatchUrl(
    MediaType type,
    int id, {
    int? season,
    int? episode,
    Duration? at,
  }) =>
      '$publicSiteBase#${watch(type, id, season: season, episode: episode, at: at)}';

  /// Extracts the in-app hash route from a PWA launch [targetUrl], or `null`
  /// when the launch targets the app root (an icon launch).
  static String? launchRouteOf(String? targetUrl) {
    if (targetUrl == null) return null;
    final fragment = Uri.tryParse(targetUrl)?.fragment ?? '';
    if (!fragment.startsWith('/') || fragment == '/') return null;
    return fragment;
  }

  /// Parses a route [name] into a structured [AppRouteRequest].
  static AppRouteRequest parse(String? name) {
    final uri = Uri.parse(name ?? landing);
    final segments = uri.pathSegments;
    if (segments.isEmpty) return const LandingRoute();
    switch (segments.first) {
      case 'home':
        return HomeRoute(
          query: uri.queryParameters['q'] ?? '',
          type: _parseType(uri.queryParameters['type']),
        );
      case 'favorites':
        return const FavoritesRoute();
      case 'history':
        return const HistoryRoute();
      case 'trailer':
        return const TrailerRoute();
      case 'privacy':
        return const PrivacyRoute();
      case 'terms':
        return const TermsRoute();
      case 'account-settings':
        return const AccountSettingsRoute();
      case 'profile-settings':
        return ProfileSettingsRoute(
          profileId: segments.length > 1 ? segments[1] : null,
        );
      case 'search':
        return SearchRoute(
          query: uri.queryParameters['q'] ?? '',
          type: _parseType(segments.length > 1 ? segments[1] : null),
        );
      case 'details':
        final parsed = _parseTypeId(segments);
        return parsed == null
            ? const UnknownRoute()
            : DetailsRoute(type: parsed.$1, id: parsed.$2);
      case 'person':
        final id = segments.length > 1 ? int.tryParse(segments[1]) : null;
        return id == null ? const UnknownRoute() : PersonRoute(id: id);
      case 'watch':
        final parsed = _parseTypeId(segments);
        if (parsed == null) return const UnknownRoute();
        return WatchRoute(
          type: parsed.$1,
          id: parsed.$2,
          season: int.tryParse(uri.queryParameters['season'] ?? ''),
          episode: int.tryParse(uri.queryParameters['episode'] ?? ''),
          startAt: startAtOf(uri),
        );
      default:
        return const UnknownRoute();
    }
  }

  static (MediaType, int)? _parseTypeId(List<String> segments) {
    if (segments.length < 3) return null;
    final id = int.tryParse(segments[2]);
    if (id == null) return null;
    for (final type in MediaType.values) {
      if (type.name == segments[1]) return (type, id);
    }
    return null;
  }

  /// The shared start time (`t=` seconds) of a watch link, if any.
  static Duration? startAtOf(Uri uri) {
    final seconds = int.tryParse(uri.queryParameters['t'] ?? '');
    return seconds == null || seconds <= 0 ? null : Duration(seconds: seconds);
  }

  static MediaType _parseType(String? name) {
    for (final type in MediaType.values) {
      if (type.name == name) return type;
    }
    return MediaType.movie;
  }

  /// Whether [name] resolves to a page that is reachable without signing in.
  static bool isPublic(String? name) {
    final request = parse(name);
    return request is LandingRoute ||
        request is PrivacyRoute ||
        request is TermsRoute;
  }
}

/// A parsed route target produced by [AppRoutes.parse].
sealed class AppRouteRequest {
  const AppRouteRequest();
}

/// Public landing page shown at `/`; describes the app without requiring sign-in.
class LandingRoute extends AppRouteRequest {
  const LandingRoute();
}

class HomeRoute extends AppRouteRequest {
  const HomeRoute({this.query = '', this.type = MediaType.movie});

  final String query;
  final MediaType type;
}

class FavoritesRoute extends AppRouteRequest {
  const FavoritesRoute();
}

class HistoryRoute extends AppRouteRequest {
  const HistoryRoute();
}

class TrailerRoute extends AppRouteRequest {
  const TrailerRoute();
}

class PrivacyRoute extends AppRouteRequest {
  const PrivacyRoute();
}

class TermsRoute extends AppRouteRequest {
  const TermsRoute();
}

class AccountSettingsRoute extends AppRouteRequest {
  const AccountSettingsRoute();
}

class ProfileSettingsRoute extends AppRouteRequest {
  const ProfileSettingsRoute({this.profileId});

  final String? profileId;
}

class SearchRoute extends AppRouteRequest {
  const SearchRoute({required this.query, required this.type});

  final String query;
  final MediaType type;
}

class DetailsRoute extends AppRouteRequest {
  const DetailsRoute({required this.type, required this.id});

  final MediaType type;
  final int id;
}

class PersonRoute extends AppRouteRequest {
  const PersonRoute({required this.id});

  final int id;
}

class WatchRoute extends AppRouteRequest {
  const WatchRoute({
    required this.type,
    required this.id,
    this.season,
    this.episode,
    this.startAt,
  });

  final MediaType type;
  final int id;
  final int? season;
  final int? episode;

  /// Shared start time from a `t=` link.
  final Duration? startAt;
}

class UnknownRoute extends AppRouteRequest {
  const UnknownRoute();
}
