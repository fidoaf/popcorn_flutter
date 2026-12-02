import 'dart:js_interop';

import 'package:go_router/go_router.dart';
import 'package:popcorn_flutter/src/app/routing/app_routes.dart';

@JS('launchQueue')
external _LaunchQueue? get _launchQueue;

extension type _LaunchQueue._(JSObject _) implements JSObject {
  external void setConsumer(JSFunction consumer);
}

extension type _LaunchParams._(JSObject _) implements JSObject {
  external String? get targetURL;
}

/// Routes PWA link launches into the already-open window.
///
/// With `launch_handler.client_mode: focus-existing` the browser only focuses
/// the existing window and hands the target URL to `window.launchQueue`.
/// Icon launches (target = `start_url`, no `#/route`) are ignored so the
/// current screen is kept; link launches push their hash route.
void listenToWebLaunchQueue(GoRouter router, {required String initialLocation}) {
  final queue = _launchQueue;
  if (queue == null) return;
  var first = true;
  queue.setConsumer(
    ((_LaunchParams params) {
      final route = AppRoutes.launchRouteOf(params.targetURL);
      final isInitialLaunch = first && route == initialLocation;
      first = false;
      if (route == null || isInitialLaunch) return;
      if (router.routeInformationProvider.value.uri.toString() == route) return;
      router.push(route);
    }).toJS,
  );
}
