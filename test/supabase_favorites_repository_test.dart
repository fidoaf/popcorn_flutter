import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:popcorn_flutter/src/favorites/domain/favorite_media.dart';
import 'package:popcorn_flutter/src/favorites/infrastructure/supabase_favorites_repository.dart';
import 'package:popcorn_flutter/src/profile/domain/profile.dart';
import 'package:popcorn_flutter/src/profile/domain/profile_repository.dart';
import 'package:popcorn_flutter/src/search/domain/media_item.dart';
import 'package:popcorn_flutter/src/search/domain/media_type.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class _FakeProfiles implements ProfileRepository {
  @override
  Future<Profile?> activeProfile() async => const Profile(id: 'profile-1', accountId: 'account-1', displayName: 'One');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

FavoriteMedia _favorite(int id, [MediaType type = MediaType.movie]) => FavoriteMedia(type: type, item: MediaItem(id: id, title: 'Title $id', overview: ''));

void main() {
  late List<Map<String, dynamic>> rows;
  late bool failInserts;
  late SupabaseFavoritesRepository repository;

  setUp(() {
    rows = [];
    failInserts = false;
    final client = SupabaseClient(
      'https://example.supabase.co',
      'test-key',
      authOptions: const AuthClientOptions(autoRefreshToken: false),
      httpClient: MockClient((request) async {
        http.Response json(Object? body, [int status = 200]) => http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json'}, request: request);
        final query = request.url.queryParameters;
        bool matches(Map<String, dynamic> row) {
          for (final MapEntry(:key, :value) in query.entries) {
            if (key == 'media_id' && value.startsWith('in.')) {
              final ids = value.substring(4, value.length - 1).split(',');
              if (!ids.contains('${row[key]}')) return false;
            } else if (value.startsWith('eq.') && '${row[key]}' != value.substring(3)) {
              return false;
            }
          }
          return true;
        }

        switch (request.method) {
          case 'GET':
            return json(rows.where(matches).toList()..sort((a, b) => (a['position'] as int).compareTo(b['position'] as int)));
          case 'POST':
            if (failInserts) return json({'message': 'boom'}, 500);
            rows.addAll((jsonDecode(request.body) as List).cast<Map<String, dynamic>>());
            return json(null, 201);
          case 'PATCH':
            final patch = jsonDecode(request.body) as Map<String, dynamic>;
            for (final row in rows.where(matches)) {
              row.addAll(patch);
            }
            return json(null, 204);
          case 'DELETE':
            rows.removeWhere(matches);
            return json(null, 204);
        }
        fail('Unexpected request: ${request.method} ${request.url}');
      }),
    );
    addTearDown(client.dispose);
    repository = SupabaseFavoritesRepository(profileRepository: _FakeProfiles(), client: client);
  });

  test('save adds, reorders and removes favorites without clearing the profile', () async {
    await repository.save([_favorite(1), _favorite(2), _favorite(3)]);
    await repository.save([_favorite(3), _favorite(1), _favorite(4)]);

    expect([for (final favorite in await repository.load()) favorite.item.id], [3, 1, 4]);
  });

  test('a failed insert keeps the existing favorites', () async {
    await repository.save([_favorite(1), _favorite(2)]);
    failInserts = true;

    await expectLater(repository.save([_favorite(3)]), throwsA(anything));

    expect({for (final row in rows) row['media_id']}, {1, 2});
  });

  test('concurrent saves are applied in order', () async {
    await Future.wait([repository.save([_favorite(1)]), repository.save([_favorite(1), _favorite(2)]), repository.save([_favorite(2)])]);

    expect([for (final favorite in await repository.load()) favorite.item.id], [2]);
  });
}
