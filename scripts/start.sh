# Shared by deploy.sh and restore.sh, not meant to be run on its own.

whisper_image=mundwerk-whisper:local

# Whisper starts together with the app. Without its image, for example after a failed
# download, Compose would refuse to start both, so the app starts alone.
start_app() {
  local alone=()
  docker image inspect "$whisper_image" > /dev/null 2>&1 || alone=(--no-deps)
  docker compose up -d --no-build --wait "${alone[@]}" app
}

# Asks the way the app does. Whisper has to answer at once, the model is not needed for that.
whisper_answers() {
  docker compose exec -T app node -e '
    const ask = async (left) => {
      const ok = await fetch(process.env.WHISPER_URL + "/health", { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
      if (ok || left === 0) process.exit(ok ? 0 : 1);
      setTimeout(ask, 1000, left - 1);
    };
    ask(15);'
}
