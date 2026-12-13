FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium chromium-sandbox pulseaudio pulseaudio-utils xvfb x11vnc novnc websockify socat fonts-thai-tlwg ca-certificates dbus-x11 \
    && rm -rf /var/lib/apt/lists/* && useradd -m bot
COPY start.sh /usr/local/bin/start-bot
USER bot
ENV DISPLAY=:99 XDG_RUNTIME_DIR=/tmp/velo-runtime PULSE_SINK=velo_meet
CMD ["sh", "/usr/local/bin/start-bot"]
