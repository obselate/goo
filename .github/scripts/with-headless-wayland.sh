#!/usr/bin/env bash
set -euo pipefail

if [[ ${1:-} == --help || ${1:-} == -h ]]; then
  printf '%s\n' 'Usage: with-headless-wayland.sh COMMAND [ARGUMENT ...]'
  exit 0
fi

if [[ "$(uname -s)" == Darwin ]]; then
  exec "$@"
fi

if [[ "${GOO_HEADLESS_PRIVATE_BUS:-}" != 1 ]]; then
  exec dbus-run-session -- env GOO_HEADLESS_PRIVATE_BUS=1 "$0" "$@"
fi

runtime_root="$(mktemp -d "${RUNNER_TEMP:-/tmp}/goo-xdg-runtime.XXXXXX")"
export XDG_RUNTIME_DIR="$runtime_root"
export XDG_CACHE_HOME="$runtime_root/cache" XDG_CONFIG_HOME="$runtime_root/config" XDG_DATA_HOME="$runtime_root/data"
mkdir -p -- "$XDG_CACHE_HOME" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME"
export WAYLAND_DISPLAY="${GOO_WAYLAND_DISPLAY:-goo-wayland}"
export GOO_HEADLESS_WAYLAND=1
compositor_log="$runtime_root/compositor.log"

cleanup() {
  status=$?
  if [[ -n "${compositor_target:-}" ]]; then
    kill -- "$compositor_target" 2>/dev/null || true
    wait "$compositor_pid" 2>/dev/null || true
    while [[ "${wait_for_group:-true}" == true ]] && kill -0 -- "$compositor_target" 2>/dev/null; do
      sleep 0.1
    done
  fi
  if (( status != 0 )) && [[ -s "$compositor_log" ]]; then
    if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
      printf '::group::Headless Wayland compositor log (command exit %d)\n' "$status" >&2
      grep -vE "^could not load cursor 'dnd-(move|copy|none)'$" "$compositor_log" >&2 || true
      printf '::endgroup::\n' >&2
    else
      printf '%s\n' "--- Headless Wayland compositor log (command exit $status) ---" >&2
      grep -vE "^could not load cursor 'dnd-(move|copy|none)'$" "$compositor_log" >&2 || true
      printf '%s\n' "--- End Wayland compositor log ---" >&2
    fi
  fi
  rm -rf -- "$runtime_root"
  exit "$status"
}
trap cleanup EXIT

if [[ "${GOO_WAYLAND_COMPOSITOR:-}" == sway ]]; then
  unset WAYLAND_SOCKET DISPLAY SWAYSOCK
  setsid env -u WAYLAND_DISPLAY WLR_BACKENDS=headless WLR_HEADLESS_OUTPUTS=1 \
    WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1 sway -c /dev/null >"$compositor_log" 2>&1 &
  compositor_pid=$!
  compositor_target=-$compositor_pid
elif [[ "${GOO_WAYLAND_COMPOSITOR:-}" != kwin ]] && command -v weston >/dev/null 2>&1; then
  weston_config=()
  if [[ "${GOO_WESTON_SCREENSHOT:-}" == handoff ]]; then
    printf '[shell]\nbackground-image=/dev/null\nbackground-color=0xff000000\nanimation=none\nstartup-animation=none\n' >"$XDG_CONFIG_HOME/weston.ini"
    weston_config=(--config="$XDG_CONFIG_HOME/weston.ini")
  fi
  setsid weston --backend=headless-backend.so --renderer="${GOO_WESTON_RENDERER:-pixman}" ${GOO_WESTON_SCREENSHOT:+--debug} "${weston_config[@]}" \
    ${GOO_HEADLESS_WIDTH:+--width="$GOO_HEADLESS_WIDTH"} ${GOO_HEADLESS_HEIGHT:+--height="$GOO_HEADLESS_HEIGHT"} \
    --socket="$WAYLAND_DISPLAY" --idle-time=0 >"$compositor_log" 2>&1 &
  compositor_pid=$!
  compositor_target=-$compositor_pid
  wait_for_group=false
else
  if [[ -n "${GOO_KWIN_SCREENSHOT_CLIENT:-}" ]]; then
    printf '[KDE]\nAnimationDurationFactor=0\n' >"$XDG_CONFIG_HOME/kdeglobals"
    mkdir -p -- "$XDG_DATA_HOME/applications"
    printf '[Desktop Entry]\nType=Application\nName=Goo renderer gate capture\nExec=%s\nX-KDE-DBUS-Restricted-Interfaces=org.kde.KWin.ScreenShot2\n' \
      "$GOO_KWIN_SCREENSHOT_CLIENT" >"$XDG_DATA_HOME/applications/goo-renderer-gate-capture.desktop"
    if command -v kbuildsycoca6 >/dev/null; then kbuildsycoca6; else kbuildsycoca5; fi
  fi
  setsid kwin_wayland --virtual \
    --width "${GOO_HEADLESS_WIDTH:-1400}" --height "${GOO_HEADLESS_HEIGHT:-900}" --scale 1 --no-global-shortcuts --no-lockscreen --no-kactivities \
    --socket "$WAYLAND_DISPLAY" >"$compositor_log" 2>&1 &
  compositor_pid=$!
  compositor_target=-$compositor_pid
fi
for _ in $(seq 1 50); do
  if [[ "${GOO_WAYLAND_COMPOSITOR:-}" == sway ]]; then
    ipc=("$runtime_root"/sway-ipc.*.sock)
    [[ -S "${ipc[0]}" ]] || { sleep 0.1; continue; }
    for endpoint in "$runtime_root"/wayland-*; do
      if [[ -S "$endpoint" ]]; then
        export WAYLAND_DISPLAY="${endpoint##*/}"
        break
      fi
    done
  fi
  test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" && break
  sleep 0.1
done
test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY"

"$@"
