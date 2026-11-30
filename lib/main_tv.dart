import 'dart:io';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:popcorn_flutter/src/app/routing/routing.dart';
import 'package:popcorn_flutter/src/app/startup_error_app.dart';
import 'package:popcorn_flutter/src/app/translations/app_translations.dart';
import 'package:popcorn_flutter/src/app/view/landing_view.dart';
import 'package:popcorn_flutter/src/app/view/maintenance_page.dart';
import 'package:popcorn_flutter/src/app/view/popcorn_appbar_logo.dart';
import 'package:popcorn_flutter/src/app/view/system_bars_background.dart';
import 'package:popcorn_flutter/src/app/view/unsupported_platform_view.dart';
import 'package:popcorn_flutter/src/auth/auth.dart';
import 'package:popcorn_flutter/src/details/details.dart';
import 'package:popcorn_flutter/src/favorites/favorites.dart';
import 'package:popcorn_flutter/src/history/history.dart';
import 'package:popcorn_flutter/src/home/home.dart';
import 'package:popcorn_flutter/src/legal/legal.dart';
import 'package:popcorn_flutter/src/locale/domain/app_language.dart';
import 'package:popcorn_flutter/src/locale/view/translation_context_extension.dart';
import 'package:popcorn_flutter/src/player/player.dart';
import 'package:popcorn_flutter/src/profile/view/account_settings_view.dart';
import 'package:popcorn_flutter/src/profile/view/profile_settings_view.dart';
import 'package:popcorn_flutter/src/profile/view/profile_translations.dart';
import 'package:popcorn_flutter/src/search/search.dart';

import 'src/app/view/material/splash_screen.dart';

void main(List<String> args) async {
  WidgetsFlutterBinding.ensureInitialized();
  if (!Platform.isAndroid) {
    runApp(const UnsupportedPlatformView());
    return;
  }
  // Fire TV is landscape-only and controlled with a remote, so lock the
  // orientation and hide the system bars for a full-screen 10-foot experience.
  await SystemChrome.setPreferredOrientations([
    DeviceOrientation.landscapeLeft,
    DeviceOrientation.landscapeRight,
  ]);
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  await dotenv.load(fileName: 'assets/config/app.env');
  await initializeDateFormatting();
  try {
    await AuthController.ensureInitialized();
    runApp(const _PopcornTvApp());
  } catch (error, stack) {
    runApp(
      StartupErrorApp(
        message: 'Unable to start the app. Please check your configuration.',
        details: '$error\n$stack',
      ),
    );
    // ignore: avoid_print
    print('Startup error: $error\n$stack');
  }
}

class _PopcornTvApp extends StatefulWidget {
  const _PopcornTvApp();

  @override
  State<_PopcornTvApp> createState() => _PopcornTvAppState();

  static ThemeData _tvTheme(Brightness brightness) {
    final scheme = ColorScheme.fromSeed(
      seedColor: Colors.deepOrange,
      brightness: brightness,
    );
    // Keep the deep-orange accents but replace the seed-tinted (brownish) dark
    // surfaces with a neutral, cinematic dark palette so the 10-foot UI reads as
    // near-black rather than brown. Light variant is untouched (TV forces dark).
    final tuned = brightness == Brightness.dark
        ? scheme.copyWith(
            surface: const Color(0xFF1A1A2E),
            surfaceContainerLowest: const Color(0xFF141421),
            surfaceContainerLow: const Color(0xFF1E1E33),
            surfaceContainer: const Color(0xFF23233B),
            surfaceContainerHigh: const Color(0xFF2A2A45),
            surfaceContainerHighest: const Color(0xFF30304F),
          )
        : scheme;
    return ThemeData(
      useMaterial3: true,
      colorScheme: tuned,
      scaffoldBackgroundColor: tuned.surface,
      // Strong focus color so the selected element is visible from across the
      // room. Text is scaled up globally in [_TvNavigationScope].
      focusColor: Colors.deepOrangeAccent.withValues(alpha: 0.6),
    );
  }
}

class _PopcornTvAppState extends State<_PopcornTvApp> {
  AppServices? _servicesOrNull;
  Object? _startupError;
  AppServices get _services => _servicesOrNull!;
  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();
  final String _initialLocation = PlatformDispatcher.instance.defaultRouteName;
  GoRouter? _router;
  RouterLocationListenable? _location;

  @override
  void initState() {
    super.initState();
    AppServices.create()
        .then((services) {
          if (!mounted) return;
          final router = createAppRouter(
            navigatorKey: _navigatorKey,
            pageBuilder: _buildPage,
            isSignedIn: () => services.authController.isSignedIn,
            authState: services.authController,
            initialLocation: _initialLocation,
          );
          setState(() {
            _servicesOrNull = services;
            _router = router;
            _location = RouterLocationListenable(
              router.routeInformationProvider,
            );
          });
        })
        .catchError((Object error) {
          if (mounted) setState(() => _startupError = error);
        });
  }

  @override
  void dispose() {
    _location?.dispose();
    _router?.dispose();
    _servicesOrNull?.dispose();
    super.dispose();
  }

  Widget _bootstrapApp(Widget home) => MaterialApp(
    onGenerateTitle: (context) => AppTranslations.appTitle.trOf(context),
    locale: PlatformDispatcher.instance.locale,
    supportedLocales: AppLanguage.values.map((lang) => lang.locale),
    localizationsDelegates: const [
      GlobalMaterialLocalizations.delegate,
      GlobalWidgetsLocalizations.delegate,
      GlobalCupertinoLocalizations.delegate,
    ],
    themeMode: ThemeMode.dark,
    theme: _PopcornTvApp._tvTheme(Brightness.light),
    darkTheme: _PopcornTvApp._tvTheme(Brightness.dark),
    home: home,
  );

  @override
  Widget build(BuildContext context) {
    if (_startupError != null) return _bootstrapApp(const MaintenancePage());
    if (_servicesOrNull == null || _router == null) {
      return _bootstrapApp(const PopcornMaterialSplashScreen());
    }
    return MaterialApp.router(
      onGenerateTitle: (context) => AppTranslations.appTitle.trOf(context),
      locale: PlatformDispatcher.instance.locale,
      supportedLocales: AppLanguage.values.map((lang) => lang.locale),
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      themeMode: ThemeMode.dark,
      theme: _PopcornTvApp._tvTheme(Brightness.light),
      darkTheme: _PopcornTvApp._tvTheme(Brightness.dark),
      routerConfig: _router!,
      builder: (context, child) => _TvNavigationScope(
        child: SystemBarsBackground(
          child: AuthGate(
            controller: _services.authController,
            currentRoute: _location,
            isPublicRoute: AppRoutes.isPublic,
            loginBuilder: (context) => MaterialLoginView(
              controller: _services.authController,
              onOpenPrivacy: () => _router!.push(AppRoutes.privacy),
              onOpenTerms: () => _router!.push(AppRoutes.terms),
            ),
            child: child!,
          ),
        ),
      ),
    );
  }

  Page<void> _buildPage(
    BuildContext context,
    GoRouterState state,
    AppRouteRequest request,
  ) => MaterialPage<void>(
    key: state.pageKey,
    child: _pageFor(context, request, state.extra),
  );

  Widget _pageFor(
    BuildContext context,
    AppRouteRequest request,
    Object? arguments,
  ) {
    switch (request) {
      case LandingRoute():
        return _landingPage(context);
      case HomeRoute(:final query, :final type):
        return _TvHomeView(
          services: _services,
          browse: true,
          initialQuery: query,
          initialMediaType: type,
        );
      case UnknownRoute():
        return _TvHomeView(services: _services, browse: true);
      case SearchRoute(:final query, :final type):
        return _TvHomeView(
          services: _services,
          initialQuery: query,
          initialMediaType: type,
        );
      case FavoritesRoute():
        return _favoritesPage(context);
      case HistoryRoute():
        return _historyPage(context);
      case DetailsRoute(:final type, :final id):
        return _detailsPage(
          type,
          id,
          arguments is MediaItem ? arguments : null,
        );
      case PersonRoute(:final id):
        return PersonDetailsPage(
          personId: id,
          repository: _services.repository,
          onCreditSelected: (credit) => context.push(
            AppRoutes.details(credit.type, credit.item.id),
            extra: credit.item,
          ),
          pageBuilder: (context, title, body) => PopcornMaterialSplashScreen(
            child: Scaffold(
              appBar: AppBar(
                title: Text(title),
                actions: const [PopcornAppBarLogo()],
              ),
              body: SafeArea(child: body),
            ),
          ),
        );
      case WatchRoute(:final type, :final id, :final season, :final episode):
        return _watchPage(
          type,
          id,
          season,
          episode,
          arguments is MediaItem ? arguments : null,
        );
      case TrailerRoute():
        final video = arguments is MediaVideo ? arguments : null;
        return video == null
            ? _TvHomeView(services: _services, browse: true)
            : _trailerPage(video);
      case PrivacyRoute():
        return _legalPage(context, LegalTranslations.privacyPolicy);
      case TermsRoute():
        return _legalPage(context, LegalTranslations.termsOfService);
      case AccountSettingsRoute():
        return _accountSettingsPage(context);
      case ProfileSettingsRoute(:final profileId):
        return _profileSettingsPage(context, profileId: profileId);
    }
  }

  Widget _accountSettingsPage(BuildContext context) =>
      PopcornMaterialSplashScreen(
        child: Scaffold(
          appBar: AppBar(
            title: Text(ProfileTranslations.accountSettings.trOf(context)),
            actions: const [PopcornAppBarLogo()],
          ),
          body: SafeArea(
            child: AccountSettingsView(
              mediaSourceProvider: _services.mediaSourceProvider,
            ),
          ),
        ),
      );

  Widget _profileSettingsPage(BuildContext context, {String? profileId}) =>
      PopcornMaterialSplashScreen(
        child: Scaffold(
          appBar: AppBar(
            title: Text(ProfileTranslations.profileSettings.trOf(context)),
            actions: const [PopcornAppBarLogo()],
          ),
          body: SafeArea(
            child: ProfileSettingsView(
              profileController: _services.profileController,
              profileId: profileId,
            ),
          ),
        ),
      );

  Widget _legalPage(BuildContext context, LegalDocument document) =>
      PopcornMaterialSplashScreen(
        child: Scaffold(
          appBar: AppBar(
            title: Text(document.title.trOf(context)),
            actions: const [PopcornAppBarLogo()],
          ),
          body: SafeArea(child: LegalDocumentView(document: document)),
        ),
      );

  Widget _landingPage(BuildContext context) => PopcornMaterialSplashScreen(
    child: PopcornLandingView(
      onEnter: () => context.go(AppRoutes.home),
      onOpenPrivacy: () => context.push(AppRoutes.privacy),
      onOpenTerms: () => context.push(AppRoutes.terms),
    ),
  );

  Widget _playerPage(BuildContext context, Widget player) => _PopOnBack(
    child: PopcornMaterialSplashScreen(
      child: Scaffold(
        extendBodyBehindAppBar: true,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          elevation: 0,
          leading: IconButton(
            icon: const Icon(Icons.arrow_back),
            onPressed: () => Navigator.of(context).pop(),
          ),
        ),
        body: SafeArea(child: player),
      ),
    ),
  );

  Widget _favoritesPage(BuildContext context) => PopcornMaterialSplashScreen(
    child: Scaffold(
      appBar: AppBar(
        title: Text(FavoritesTranslations.pageTitle.trOf(context)),
        actions: const [PopcornAppBarLogo()],
      ),
      body: SafeArea(
        child: MaterialFavoritesView(
          controller: _services.favoritesController,
          onMediaSelected: (favorite) => context.push(
            AppRoutes.details(favorite.type, favorite.item.id),
            extra: favorite.item,
          ),
        ),
      ),
    ),
  );

  Widget _historyPage(BuildContext context) => PopcornMaterialSplashScreen(
    child: Scaffold(
      appBar: AppBar(
        title: Text(WatchHistoryTranslations.pageTitle.trOf(context)),
        actions: const [PopcornAppBarLogo()],
      ),
      body: SafeArea(
        child: MaterialContinueWatchingView(
          controller: _services.historyController,
          onMediaSelected: (entry) => context.push(
            AppRoutes.details(entry.type, entry.item.id),
            extra: entry.item,
          ),
          onMediaPlay: (entry) => context.push(
            AppRoutes.watch(
              entry.type,
              entry.item.id,
              season: entry.resumeSeason,
              episode: entry.resumeEpisode,
            ),
            extra: entry.item,
          ),
        ),
      ),
    ),
  );

  Widget _watchPage(
    MediaType type,
    int id,
    int? season,
    int? episode,
    MediaItem? item,
  ) => MediaPlaybackScaffold(
    id: id,
    type: type,
    season: season,
    episode: episode,
    item: item,
    services: _services,
    loadingBuilder: (context) =>
        _playerPage(context, const Center(child: CircularProgressIndicator())),
    builder: (context, source, resolved, onUrlChanged) => _playerPage(
      context,
      MediaXRayOverlay(
        item: resolved,
        detailsLoader: () => _services.repository.details(id, type),
        child: VideoPlayerFactory.create(
          source: source,
          onUrlChanged: onUrlChanged,
        ),
      ),
    ),
  );

  Widget _trailerPage(MediaVideo video) => Builder(
    builder: (context) => _playerPage(
      context,
      VideoPlayerFactory.create(
        source: MediaSource(url: video.embedUrl!, data: video.embedHtml),
      ),
    ),
  );

  PreferredSizeWidget _detailsAppBar(BuildContext context, {String? title}) =>
      AppBar(
        title: title == null ? null : Text(title),
        leading: const PopcornAppBarLogo(),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: UserIdentityTitle(
              controller: _services.authController,
              profileController: _services.profileController,
              fallbackTitle: const SizedBox.shrink(),
              compact: true,
            ),
          ),
        ],
      );

  Widget _detailsPage(MediaType type, int id, MediaItem? item) =>
      MediaDetailsScaffold(
        id: id,
        type: type,
        item: item,
        repository: _services.repository,
        loadingBuilder: (context) => PopcornMaterialSplashScreen(
          child: Scaffold(
            appBar: _detailsAppBar(context),
            body: const Center(child: CircularProgressIndicator()),
          ),
        ),
        errorBuilder: (context, error) => Scaffold(
          appBar: _detailsAppBar(context),
          body: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Text('$error', textAlign: TextAlign.center),
            ),
          ),
        ),
        builder: (context, bundle) => PopcornMaterialSplashScreen(
          child: Scaffold(
            appBar: _detailsAppBar(context, title: bundle.item.title),
            body: SafeArea(
              child: MaterialMediaDetailsView(
                item: bundle.item,
                details: bundle.details,
                videos: bundle.videos,
                providers: bundle.providers,
                related: bundle.related,
                favoritesController: _services.favoritesController,
                historyController: _services.historyController,
                mediaType: bundle.type,
                onPlay: (playItem) => context.push(
                  AppRoutes.watch(bundle.type, playItem.id),
                  extra: playItem,
                ),
                onResume: (playItem, {season, episode}) => context.push(
                  AppRoutes.watch(
                    bundle.type,
                    playItem.id,
                    season: season,
                    episode: episode,
                  ),
                  extra: playItem,
                ),
                onVideoPlay: (video) =>
                    context.push(AppRoutes.trailer, extra: video),
                onRelatedSelected: (related) => context.push(
                  AppRoutes.details(bundle.type, related.id),
                  extra: related,
                ),
                episodesLoader: (season) => _services.repository.episodes(
                  bundle.item.id,
                  season.seasonNumber,
                ),
                onPlayEpisode: (season, episode) => context.push(
                  AppRoutes.watch(
                    bundle.type,
                    bundle.item.id,
                    season: season.seasonNumber,
                    episode: episode.episodeNumber,
                  ),
                  extra: bundle.item,
                ),
                autofocusPlay: true,
              ),
            ),
          ),
        ),
      );
}

/// Forces directional (D-pad) focus traversal for the whole app so the Fire TV
/// remote can move between focusable widgets.
class _TvNavigationScope extends StatelessWidget {
  const _TvNavigationScope({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    return MediaQuery(
      // Force directional (D-pad) focus traversal and scale text up for the
      // 10-foot viewing distance, without touching individual text styles.
      data: media.copyWith(
        navigationMode: NavigationMode.directional,
        textScaler: TextScaler.linear(
          media.textScaler.scale(1.8) / media.textScaler.scale(1.0),
        ),
      ),
      child: child,
    );
  }
}

class _TvHomeView extends StatelessWidget {
  const _TvHomeView({
    required this.services,
    this.initialQuery,
    this.initialMediaType,
    this.browse = false,
  });

  final AppServices services;
  final String? initialQuery;
  final MediaType? initialMediaType;

  /// When `true`, shows the streaming-style browse home instead of the
  /// search-first view.
  final bool browse;

  @override
  Widget build(BuildContext context) {
    final showLabels = MediaQuery.sizeOf(context).width >= 600;
    return PopcornMaterialSplashScreen(
      child: Scaffold(
        appBar: AppBar(
          centerTitle: true,
          leading: const PopcornAppBarLogo(),
          title: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (showLabels)
                TextButton.icon(
                  icon: const Icon(Icons.history),
                  label: Text(WatchHistoryTranslations.pageTitle.trOf(context)),
                  onPressed: () => context.push(AppRoutes.history),
                )
              else
                IconButton(
                  icon: const Icon(Icons.history),
                  tooltip: WatchHistoryTranslations.pageTitle.trOf(context),
                  onPressed: () => context.push(AppRoutes.history),
                ),
              const SizedBox(width: 4),
              if (showLabels)
                TextButton.icon(
                  icon: const Icon(Icons.favorite),
                  label: Text(FavoritesTranslations.pageTitle.trOf(context)),
                  onPressed: () => context.push(AppRoutes.favorites),
                )
              else
                IconButton(
                  icon: const Icon(Icons.favorite),
                  tooltip: FavoritesTranslations.pageTitle.trOf(context),
                  onPressed: () => context.push(AppRoutes.favorites),
                ),
            ],
          ),
          actions: [
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: UserIdentityTitle(
                controller: services.authController,
                profileController: services.profileController,
                fallbackTitle: Text(SearchTranslations.pageTitle.trOf(context)),
              ),
            ),
          ],
        ),
        body: browse
            ? BrowseHomeView(
                feedController: services.homeFeedController,
                favoritesController: services.favoritesController,
                historyController: services.historyController,
                searchController: services.searchController,
                profileController: services.profileController,
                isGuest: services.authController.isGuest,
                authController: services.authController,
                enableDpadFocus: true,
                initialQuery: initialQuery,
                initialMediaType: initialMediaType,
                onOpenDetails: (media, type) => context.push(
                  AppRoutes.details(type, media.id),
                  extra: media,
                ),
                onPlay: (media, type) =>
                    context.push(AppRoutes.watch(type, media.id), extra: media),
                onResume: (entry) => context.push(
                  AppRoutes.watch(
                    entry.type,
                    entry.item.id,
                    season: entry.resumeSeason,
                    episode: entry.resumeEpisode,
                  ),
                  extra: entry.item,
                ),
                onSeeAllFavorites: () => context.push(AppRoutes.favorites),
                onSeeAllHistory: () => context.push(AppRoutes.history),
              )
            : MaterialMediaSearchView(
                controller: services.searchController,
                favoritesController: services.favoritesController,
                initialQuery: initialQuery,
                initialMediaType: initialMediaType,
                onMediaSelected: (media) => context.push(
                  AppRoutes.details(
                    services.searchController.mediaType,
                    media.id,
                  ),
                  extra: media,
                ),
                onMediaPlay: (media) => context.push(
                  AppRoutes.watch(
                    services.searchController.mediaType,
                    media.id,
                  ),
                  extra: media,
                ),
                enableDpadFocus: true,
              ),
      ),
    );
  }
}

/// Pops the current route when the Fire TV remote's Back button is pressed.
///
/// The player is a native WebView whose controls are HTML rendered by the
/// embedded player, so the D-pad must reach the WebView, not this widget.
/// [canRequestFocus] is `false` so this node never steals focus from the
/// WebView; it still receives Back/Escape key events because they bubble up
/// from the focused descendant.
class _PopOnBack extends StatelessWidget {
  const _PopOnBack({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Focus(
      canRequestFocus: false,
      onKeyEvent: (node, event) {
        if (event is KeyDownEvent &&
            (event.logicalKey == LogicalKeyboardKey.goBack ||
                event.logicalKey == LogicalKeyboardKey.escape)) {
          Navigator.of(context).maybePop();
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      },
      child: child,
    );
  }
}
