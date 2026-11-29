import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:popcorn_flutter/src/app/routing/app_routes.dart';
import 'package:popcorn_flutter/src/details/view/details_translations.dart';
import 'package:popcorn_flutter/src/details/view/media_details_format.dart';
import 'package:popcorn_flutter/src/locale/view/translation_context_extension.dart';
import 'package:popcorn_flutter/src/search/domain/cast_member.dart';
import 'package:popcorn_flutter/src/search/domain/media_details.dart';
import 'package:popcorn_flutter/src/search/domain/media_item.dart';
import 'package:popcorn_flutter/src/search/domain/media_video.dart';
import 'package:popcorn_flutter/src/search/domain/media_watch_provider.dart';
import 'package:url_launcher/url_launcher.dart';

/// Renders provider logos only, hiding itself while loading or when unavailable.
class WatchProvidersBuilder extends StatelessWidget {
  const WatchProvidersBuilder({super.key, required this.providers});

  final Future<List<MediaWatchProvider>> providers;

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<MediaWatchProvider>>(
      future: providers,
      builder: (context, snapshot) {
        final items = snapshot.data;
        if (items == null || items.isEmpty) return const SizedBox.shrink();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final provider in items)
                  Semantics(
                    button: provider.justWatchUrl != null,
                    enabled: provider.justWatchUrl != null,
                    label: '${provider.name} on JustWatch',
                    child: Tooltip(
                      message: provider.name,
                      child: Material(
                        type: MaterialType.transparency,
                        child: InkWell(
                          borderRadius: BorderRadius.circular(4),
                          onTap: provider.justWatchUrl == null ? null : () => launchUrl(provider.justWatchUrl!, webOnlyWindowName: '_self'),
                          child: SizedBox(
                            width: 48,
                            height: 48,
                            child: Center(
                              child: Image.network(
                                provider.logoUrl.toString(),
                                width: 40,
                                height: 40,
                                fit: BoxFit.contain,
                                errorBuilder: (context, error, stackTrace) => const SizedBox(width: 40, height: 40),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(DetailsTranslations.watchAvailabilityCredit.trOf(context), style: const TextStyle(fontSize: 11, color: Color(0xFF808080))),
            ),
          ],
        );
      },
    );
  }
}

/// Shared builder that resolves a [Future<MediaDetails>] and delegates
/// rendering to [builder] once data is available.
///
/// Hides itself when [details] is null, loading, or has no displayable text.
class MetadataLineBuilder extends StatelessWidget {
  const MetadataLineBuilder({super.key, this.details, required this.builder});

  final Future<MediaDetails>? details;

  /// Called with the formatted text and the resolved [MediaDetails] so callers
  /// can pick an icon (runtime vs. seasons) or wire up a per-season sheet.
  final Widget Function(BuildContext context, String text, MediaDetails data) builder;

  @override
  Widget build(BuildContext context) {
    if (details == null) return const SizedBox.shrink();
    return FutureBuilder<MediaDetails>(
      future: details,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Padding(padding: EdgeInsets.only(top: 8), child: _Skeleton(width: 140, height: 16));
        }
        final data = snapshot.data;
        if (data == null) return const SizedBox.shrink();
        final text = formatMediaDetails(context, data);
        if (text == null) return const SizedBox.shrink();
        return builder(context, text, data);
      },
    );
  }
}

/// Shared builder that resolves a [Future<List<MediaVideo>>] and delegates
/// rendering of each video to [tileBuilder].
///
/// Hides itself when [videos] is null, loading, or the list is empty.
class VideosListBuilder extends StatelessWidget {
  const VideosListBuilder({super.key, this.videos, required this.headerBuilder, required this.tileBuilder});

  final Future<List<MediaVideo>>? videos;

  /// Builds the section header (e.g. "Videos" title).
  final WidgetBuilder headerBuilder;

  /// Builds a single video tile.
  final Widget Function(BuildContext context, MediaVideo video) tileBuilder;

  @override
  Widget build(BuildContext context) {
    if (videos == null) return const SizedBox.shrink();
    return FutureBuilder<List<MediaVideo>>(
      future: videos,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) return const _VideosSkeleton();
        final items = snapshot.data;
        if (items == null || items.isEmpty) return const SizedBox.shrink();
        final playable = items.where((v) => v.embedUrl != null).toList(growable: false);
        if (playable.isEmpty) return const SizedBox.shrink();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [headerBuilder(context), const SizedBox(height: 8), ...playable.map((video) => tileBuilder(context, video))],
        );
      },
    );
  }
}

/// Shared builder that resolves a [Future<MediaDetails>] and exposes the
/// director and formatted cast so each platform view can render them.
///
/// Hides itself when [details] is null, loading, or carries neither a director
/// nor any cast members.
class CreditsBuilder extends StatelessWidget {
  const CreditsBuilder({super.key, this.details, required this.builder});

  final Future<MediaDetails>? details;

  /// Called with director and cast records, including person IDs when known.
  final Widget Function(BuildContext context, List<CastMember> directors, List<CastMember> cast) builder;

  @override
  Widget build(BuildContext context) {
    if (details == null) return const SizedBox.shrink();
    return FutureBuilder<MediaDetails>(
      future: details,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) return const _CreditsSkeleton();
        final data = snapshot.data;
        if (data == null) return const SizedBox.shrink();
        final directors = data.directors.isNotEmpty
            ? data.directors
            : data.director == null
            ? const <CastMember>[]
            : data.director!.split(', ').map((name) => CastMember(name: name)).toList(growable: false);
        final cast = data.castMembers.isNotEmpty ? data.castMembers : data.cast.map((name) => CastMember(name: name)).toList(growable: false);
        if (directors.isEmpty && cast.isEmpty) return const SizedBox.shrink();
        return builder(context, directors, cast);
      },
    );
  }
}

/// Renders person names as links when their TMDB IDs are available.
class PersonNames extends StatelessWidget {
  const PersonNames({super.key, required this.members, this.style, this.underline = true});

  final List<CastMember> members;
  final TextStyle? style;
  final bool underline;

  @override
  Widget build(BuildContext context) {
    if (members.isEmpty) return const SizedBox.shrink();
    return Wrap(
      spacing: 0,
      runSpacing: 4,
      children: [
        for (var index = 0; index < members.length; index++)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              PersonNameLink(member: members[index], style: style, underline: underline),
              // Trailing whitespace is dropped from text width on web, so pad explicitly.
              if (index < members.length - 1)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: Text(',', style: style),
                ),
            ],
          ),
      ],
    );
  }
}

class PersonNameLink extends StatelessWidget {
  const PersonNameLink({super.key, required this.member, this.style, this.underline = true});

  final CastMember member;
  final TextStyle? style;
  final bool underline;

  @override
  Widget build(BuildContext context) {
    final enabled = member.id != null;
    final baseStyle = style ?? DefaultTextStyle.of(context).style;
    final linkStyle = enabled
        ? baseStyle.copyWith(color: Theme.of(context).colorScheme.primary, decoration: underline ? TextDecoration.underline : TextDecoration.none)
        : style;
    return Semantics(
      link: enabled,
      enabled: enabled,
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          onTap: enabled ? () => context.push(AppRoutes.person(member.id!)) : null,
          child: Text(member.name, style: linkStyle),
        ),
      ),
    );
  }
}

/// Shared builder that resolves a [Future<MediaDetails>] and exposes the
/// production status (in production, ended, canceled, …) so each platform view
/// can render its own badge.
///
/// Hides itself when [details] is null, loading, or the status carries no
/// useful signal (released, rumored or unknown).
class ProductionStatusBuilder extends StatelessWidget {
  const ProductionStatusBuilder({super.key, this.details, required this.builder});

  final Future<MediaDetails>? details;

  /// Called with the localized status label and its [ProductionStatusTone].
  final Widget Function(BuildContext context, String label, ProductionStatusTone tone) builder;

  @override
  Widget build(BuildContext context) {
    if (details == null) return const SizedBox.shrink();
    return FutureBuilder<MediaDetails>(
      future: details,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Padding(
            padding: EdgeInsets.only(top: 8),
            child: Row(children: [_Skeleton(width: 8, height: 8, radius: 4), SizedBox(width: 6), _Skeleton(width: 90, height: 14)]),
          );
        }
        final data = snapshot.data;
        if (data == null) return const SizedBox.shrink();
        final status = formatProductionStatus(context, data.status);
        if (status == null) return const SizedBox.shrink();
        return builder(context, status.label, status.tone);
      },
    );
  }
}

/// Shared builder that resolves a [Future<List<MediaItem>>] of related titles
/// and renders them as a horizontal poster carousel.
///
/// Hides itself when [related] is null, loading, failed, or the list is empty.
/// Tapping a poster invokes [onSelected] with the chosen [MediaItem].
class RelatedMediaBuilder extends StatelessWidget {
  const RelatedMediaBuilder({super.key, this.related, required this.headerBuilder, required this.onSelected});

  final Future<List<MediaItem>>? related;

  /// Builds the section header (e.g. "More like this" title).
  final WidgetBuilder headerBuilder;

  /// Called with the tapped related [MediaItem].
  final ValueChanged<MediaItem> onSelected;

  static const double _cardWidth = 120;
  static const double _cardHeight = 180;

  @override
  Widget build(BuildContext context) {
    if (related == null) return const SizedBox.shrink();
    return FutureBuilder<List<MediaItem>>(
      future: related,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const _RelatedSkeleton(cardWidth: _cardWidth, cardHeight: _cardHeight);
        }
        final items = snapshot.data;
        if (items == null || items.isEmpty) return const SizedBox.shrink();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            headerBuilder(context),
            const SizedBox(height: 8),
            SizedBox(
              height: _cardHeight,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: items.length,
                separatorBuilder: (context, _) => const SizedBox(width: 12),
                itemBuilder: (context, index) {
                  final item = items[index];
                  return _RelatedCard(item: item, width: _cardWidth, height: _cardHeight, onTap: () => onSelected(item));
                },
              ),
            ),
          ],
        );
      },
    );
  }
}

/// A single tappable related-media poster used by [RelatedMediaBuilder].
///
/// Kept in `package:flutter/widgets.dart` so it renders identically under
/// Material, Fluent, Cupertino and macOS detail views.
class _RelatedCard extends StatelessWidget {
  const _RelatedCard({required this.item, required this.width, required this.height, required this.onTap});

  final MediaItem item;
  final double width;
  final double height;
  final VoidCallback onTap;

  static const Color _placeholderColor = Color(0x33808080);

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      child: GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: SizedBox(
            width: width,
            height: height,
            child: item.posterUrl == null
                ? _placeholder()
                : Image.network(item.posterUrl.toString(), width: width, height: height, fit: BoxFit.cover, errorBuilder: (context, _, _) => _placeholder()),
          ),
        ),
      ),
    );
  }

  Widget _placeholder() {
    return Container(
      color: _placeholderColor,
      alignment: Alignment.center,
      padding: const EdgeInsets.all(8),
      child: Text(item.title, maxLines: 3, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12)),
    );
  }
}

/// A neutral, softly pulsing placeholder box used by the details skeletons.
///
/// Lives in `package:flutter/widgets.dart` so it renders identically under
/// every platform detail view.
class _Skeleton extends StatefulWidget {
  const _Skeleton({required this.width, required this.height, this.radius = 6});

  final double width;
  final double height;
  final double radius;

  @override
  State<_Skeleton> createState() => _SkeletonState();
}

class _SkeletonState extends State<_Skeleton> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, _) => Container(
        width: widget.width,
        height: widget.height,
        decoration: BoxDecoration(color: Color.fromRGBO(128, 128, 128, 0.12 + _controller.value * 0.18), borderRadius: BorderRadius.circular(widget.radius)),
      ),
    );
  }
}

/// Loading placeholder for the director/cast block.
class _CreditsSkeleton extends StatelessWidget {
  const _CreditsSkeleton();

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.only(top: 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _Skeleton(width: 90, height: 16),
          SizedBox(height: 8),
          _Skeleton(width: 160, height: 14),
          SizedBox(height: 16),
          _Skeleton(width: 70, height: 16),
          SizedBox(height: 8),
          _Skeleton(width: 220, height: 14),
        ],
      ),
    );
  }
}

/// Loading placeholder for the videos list (header plus a few tiles).
class _VideosSkeleton extends StatelessWidget {
  const _VideosSkeleton();

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const _Skeleton(width: 120, height: 18),
        const SizedBox(height: 12),
        for (var i = 0; i < 3; i++)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 8),
            child: Row(
              children: [
                _Skeleton(width: 32, height: 32, radius: 16),
                SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _Skeleton(width: double.infinity, height: 14),
                      SizedBox(height: 6),
                      _Skeleton(width: 80, height: 12),
                    ],
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// Loading placeholder for the related-media carousel.
class _RelatedSkeleton extends StatelessWidget {
  const _RelatedSkeleton({required this.cardWidth, required this.cardHeight});

  final double cardWidth;
  final double cardHeight;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const _Skeleton(width: 120, height: 18),
        const SizedBox(height: 12),
        SizedBox(
          height: cardHeight,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: 4,
            separatorBuilder: (context, _) => const SizedBox(width: 12),
            itemBuilder: (context, index) => _Skeleton(width: cardWidth, height: cardHeight, radius: 8),
          ),
        ),
      ],
    );
  }
}
