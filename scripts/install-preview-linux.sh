#!/usr/bin/env bash
set -euo pipefail

directory=${1:?Pass the absolute path to the extracted extension.}
if [[ $directory != /* || ! -f $directory/manifest.json ]]; then
  echo 'The extension directory must be an absolute path containing manifest.json.' >&2
  exit 1
fi

# Chrome opens a native GTK dialog for Load unpacked. Match its English title
# so input goes to the picker in the test display, not the browser window.
picker_title='^Select the extension directory[.]?$'
picker=''
deadline=$((SECONDS + 15))
while ((SECONDS < deadline)); do
  if picker=$(xdotool search --onlyvisible --limit 1 --name "$picker_title"); then
    break
  fi
  sleep 0.2
done

if [[ -z $picker ]]; then
  echo 'Chrome did not open the extension folder picker.' >&2
  exit 1
fi

clipboard_process=''
trap 'if [[ -n $clipboard_process ]]; then kill "$clipboard_process" 2>/dev/null || true; fi' EXIT

get_clipboard() {
  timeout 1 xclip -selection clipboard -out 2>/dev/null || true
}

set_clipboard() {
  printf '%s' "$1" | xclip -selection clipboard -in -quiet >/dev/null 2>&1 &
  clipboard_process=$!
  for attempt in {1..5}; do
    if [[ $(get_clipboard) == "$1" ]]; then
      return 0
    fi
    sleep 0.1
  done
  return 1
}

paste_directory() {
  xdotool key --clearmodifiers "$1"
  sleep 0.3
  set_clipboard "$directory" || return 1
  xdotool key --clearmodifiers --delay 100 ctrl+a ctrl+v
  sleep 0.3
  # Verify the focused input contains the full directory before accepting it.
  set_clipboard 'preview install picker check' || return 1
  xdotool key --clearmodifiers --delay 100 ctrl+a ctrl+c
  [[ $(get_clipboard) == "$directory" ]]
}

wait_for_close() {
  local deadline=$((SECONDS + 3))
  while ((SECONDS < deadline)); do
    if ! xdotool search --onlyvisible --name "$picker_title" >/dev/null; then
      return 0
    fi
    sleep 0.2
  done
  return 1
}

report_picker() {
  printf 'Picker window %s, focused window %s\n' "$picker" "$(xdotool getwindowfocus 2>/dev/null || true)" >&2
  xdotool getwindowgeometry "$picker" >&2 || true
  if [[ -n ${RUNNER_TEMP:-} ]] && command -v import >/dev/null; then
    # This is before running setup, when no credentials exist yet.
    timeout 3 import -window "$picker" "$RUNNER_TEMP/install-check/linux-folder-picker.png" || true
  fi
}

xdotool windowfocus "$picker"
if ! paste_directory ctrl+l && ! paste_directory slash; then
  echo 'Chrome did not put the extension path into the folder picker.' >&2
  report_picker
  exit 1
fi

xdotool key --clearmodifiers --delay 100 End Return
if wait_for_close; then
  exit 0
fi

xdotool key --clearmodifiers alt+o
if wait_for_close; then
  exit 0
fi

echo 'Chrome did not accept the selected extension folder.' >&2
report_picker
exit 1
