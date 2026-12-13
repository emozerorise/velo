#!/bin/sh
set -eu
mkdir -p -m 700 "$XDG_RUNTIME_DIR"
pulseaudio --daemonize=yes --exit-idle-time=-1 -n \
  -L module-native-protocol-unix -L "module-null-sink sink_name=velo_meet rate=48000 channels=2" \
  -L "module-null-sink sink_name=unused rate=48000 channels=1"
pactl set-default-sink velo_meet
pactl set-default-source unused.monitor
Xvfb :99 -screen 0 1366x850x24 -nolisten tcp &
while [ ! -S /tmp/.X11-unix/X99 ]; do sleep 0.1; done
x11vnc -display :99 -localhost -forever -nopw -quiet -rfbport 5900 &
websockify --web /usr/share/novnc 6080 127.0.0.1:5900 &
socat TCP-LISTEN:47820,reuseaddr,fork TCP:127.0.0.1:9222 &
exec chromium --user-data-dir=/tmp/bot-profile --remote-debugging-port=9222 \
  --disable-extensions --no-first-run --no-default-browser-check --window-size=1366,850 about:blank
