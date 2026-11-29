import 'package:popcorn_flutter/src/favorites/domain/favorite_media.dart';
import 'package:popcorn_flutter/src/favorites/domain/favorites_repository.dart';
import 'package:popcorn_flutter/src/profile/domain/profile_repository.dart';
import 'package:popcorn_flutter/src/search/domain/media_item.dart';
import 'package:popcorn_flutter/src/search/domain/media_type.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

/// [FavoritesRepository] backed by the Supabase `favorites` table, scoped to the
/// signed-in user's profile.
///
/// Returns an empty list when signed out. [save] reconciles the profile's stored
/// set (insert, reorder, then delete) and serializes concurrent saves, preserving
/// list order via the `position` column.
class SupabaseFavoritesRepository implements FavoritesRepository {
  SupabaseFavoritesRepository({required ProfileRepository profileRepository, SupabaseClient? client})
    : _profiles = profileRepository,
      _client = client ?? Supabase.instance.client;

  static const String _table = 'favorites';

  final ProfileRepository _profiles;
  final SupabaseClient _client;
  Future<void> _pending = Future.value();

  @override
  Future<List<FavoriteMedia>> load() async {
    final profile = await _profiles.activeProfile();
    if (profile == null) return const [];
    await _pending;
    final rows = await _client.from(_table).select().eq('profile_id', profile.id).order('position');
    return rows.map(_fromRow).toList();
  }

  @override
  Future<void> save(List<FavoriteMedia> favorites) async {
    final snapshot = List<FavoriteMedia>.of(favorites);
    final profileFuture = _profiles.activeProfile();
    final write = _pending.then((_) async {
      final profile = await profileFuture;
      if (profile == null) return;
      await _sync(profile.id, snapshot);
    });
    _pending = write.catchError((Object _) {});
    await write;
  }

  /// Reconciles the stored rows with [favorites] without ever clearing the
  /// profile first: missing rows are inserted, kept rows are updated in place and
  /// only then are the removed rows deleted, so a failure leaves existing
  /// favorites intact.
  Future<void> _sync(String profileId, List<FavoriteMedia> favorites) async {
    final stored = await _client.from(_table).select('media_type,media_id,position').eq('profile_id', profileId);
    final storedPositions = {for (final row in stored) (row['media_type'] as String, (row['media_id'] as num).toInt()): (row['position'] as num?)?.toInt()};
    final wanted = {for (final favorite in favorites) (favorite.type.name, favorite.item.id)};

    final inserts = <Map<String, dynamic>>[];
    final updates = <Map<String, dynamic>>[];
    for (final (index, favorite) in favorites.indexed) {
      final key = (favorite.type.name, favorite.item.id);
      final row = _toRow(favorite, profileId, index);
      if (!storedPositions.containsKey(key)) {
        inserts.add(row);
      } else if (storedPositions[key] != index) {
        updates.add(row);
      }
    }
    if (inserts.isNotEmpty) await _client.from(_table).insert(inserts);
    for (final row in updates) {
      await _client.from(_table).update({'position': row['position']}).eq('profile_id', profileId).eq('media_type', row['media_type']).eq('media_id', row['media_id']);
    }

    final removed = <String, List<int>>{};
    for (final (type, id) in storedPositions.keys) {
      if (!wanted.contains((type, id))) removed.putIfAbsent(type, () => []).add(id);
    }
    for (final MapEntry(key: type, value: ids) in removed.entries) {
      await _client.from(_table).delete().eq('profile_id', profileId).eq('media_type', type).inFilter('media_id', ids);
    }
  }

  Map<String, dynamic> _toRow(FavoriteMedia favorite, String profileId, int position) => {
    'profile_id': profileId,
    'media_type': favorite.type.name,
    'media_id': favorite.item.id,
    'title': favorite.item.title,
    'overview': favorite.item.overview,
    'poster_url': favorite.item.posterUrl?.toString(),
    'release_date': favorite.item.releaseDate?.toIso8601String(),
    'vote_average': favorite.item.voteAverage,
    'position': position,
  };

  FavoriteMedia _fromRow(Map<String, dynamic> row) {
    final posterUrl = row['poster_url'] as String?;
    final releaseDate = row['release_date'] as String?;
    return FavoriteMedia(
      type: MediaType.values.firstWhere((type) => type.name == row['media_type'], orElse: () => MediaType.movie),
      item: MediaItem(
        id: (row['media_id'] as num).toInt(),
        title: row['title'] as String? ?? '',
        overview: row['overview'] as String? ?? '',
        posterUrl: posterUrl == null ? null : Uri.tryParse(posterUrl),
        releaseDate: releaseDate == null ? null : DateTime.tryParse(releaseDate),
        voteAverage: (row['vote_average'] as num?)?.toDouble(),
      ),
    );
  }
}
