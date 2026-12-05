import 'dart:async';

import 'package:flutter/widgets.dart';

class PlayerControlsController extends ValueNotifier<bool> {
  PlayerControlsController() : super(true);

  Timer? _timer;
  bool _playing = false;
  // Last explicit visibility from an embedded player; while it shows its own
  // toolbar the host must not idle-hide ahead of it.
  bool? _remoteVisible;

  /// Idle time before the overlays hide while playing. Opaque third-party
  /// embeds raise this, since their activity can't be observed.
  Duration hideDelay = const Duration(seconds: 3);

  set playing(bool playing) {
    if (_playing == playing) return;
    _playing = playing;
    show();
  }

  void show() {
    value = true;
    _timer?.cancel();
    if (_playing && _remoteVisible != true) {
      _timer = Timer(hideDelay, () => value = false);
    }
  }

  /// Handles a `popcorn:controls` activity report from an embedded web player,
  /// which captures pointer/keyboard input the host app cannot observe.
  void accept(dynamic message) {
    if (message is! Map || message['type'] != 'popcorn:controls') return;
    final visible = message['visible'];
    if (visible is bool) {
      // The embedded player drives visibility explicitly; mirror it exactly.
      _remoteVisible = visible;
      final playing = message['playing'];
      if (playing is bool) _playing = playing;
      _timer?.cancel();
      value = visible;
      return;
    }
    final playing = message['playing'];
    if (playing is bool && playing != _playing) {
      this.playing = playing;
    } else {
      show();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}

/// Shares the native player's control visibility with its surrounding overlays.
class PlayerControlsScope extends StatefulWidget {
  const PlayerControlsScope({super.key, required this.child, this.enabled = true});

  final Widget child;
  final bool enabled;

  static PlayerControlsController? controllerOf(BuildContext context) => context.getInheritedWidgetOfExactType<_ControlsScope>()?.notifier;

  static bool visibleOf(BuildContext context) => context.dependOnInheritedWidgetOfExactType<_ControlsScope>()?.notifier?.value ?? true;

  @override
  State<PlayerControlsScope> createState() => _PlayerControlsScopeState();
}

class _PlayerControlsScopeState extends State<PlayerControlsScope> {
  final _controller = PlayerControlsController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => !widget.enabled
      ? widget.child
      : _ControlsScope(
          notifier: _controller,
          child: MouseRegion(
            hitTestBehavior: HitTestBehavior.opaque,
            onHover: (_) => _controller.show(),
            child: Listener(
              behavior: HitTestBehavior.opaque,
              onPointerDown: (_) => _controller.show(),
              child: Focus(
                onKeyEvent: (_, _) {
                  _controller.show();
                  return KeyEventResult.ignored;
                },
                child: widget.child,
              ),
            ),
          ),
        );
}

class _ControlsScope extends InheritedNotifier<PlayerControlsController> {
  const _ControlsScope({required super.notifier, required super.child});
}

class PlayerOverlayControls extends StatelessWidget {
  const PlayerOverlayControls({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final visible = PlayerControlsScope.visibleOf(context);
    return IgnorePointer(
      ignoring: !visible,
      child: ExcludeFocus(
        excluding: !visible,
        child: AnimatedOpacity(opacity: visible ? 1 : 0, duration: const Duration(milliseconds: 200), child: child),
      ),
    );
  }
}
