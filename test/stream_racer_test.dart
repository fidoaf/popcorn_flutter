import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:popcorn_flutter/src/player/infrastructure/video_player/media_kit/stream_racer.dart';

void main() {
  late HttpServer server;

  setUp(() async {
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      if (request.uri.path == '/slow') await Future<void>.delayed(const Duration(milliseconds: 800));
      if (request.uri.path == '/broken') {
        request.response.statusCode = 500;
      } else {
        request.response.write('#EXTM3U');
      }
      await request.response.close();
    });
  });

  tearDown(() => server.close(force: true));

  StreamCandidate candidate(String path) => StreamCandidate(url: Uri.parse('http://${server.address.host}:${server.port}$path'));

  test('first validated candidate wins even when a higher-ranked one is slower', () async {
    final fast = candidate('/fast');
    final winner = await StreamRacer.fastest([candidate('/slow'), fast]);

    expect(winner, same(fast));
  });

  test('invalid candidates are skipped', () async {
    final ok = candidate('/slow');
    final winner = await StreamRacer.fastest([candidate('/broken'), ok]);

    expect(winner, same(ok));
  });

  test('returns null when no candidate validates', () async {
    expect(await StreamRacer.fastest([candidate('/broken'), candidate('/broken')]), isNull);
  });
}
