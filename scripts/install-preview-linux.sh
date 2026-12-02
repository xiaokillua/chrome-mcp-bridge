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
    xdotool windowfocus "$picker"
    xdotool key --clearmodifiers ctrl+l
    sleep 0.2
    xdotool key --clearmodifiers ctrl+a
    xdotool type --clearmodifiers --delay 1 "$directory"
    xdotool key --clearmodifiers Return
    break
  fi
  sleep 0.2
done

if [[ -z $picker ]]; then
  echo 'Chrome did not open the extension folder picker.' >&2
  exit 1
fi

deadline=$((SECONDS + 5))
while ((SECONDS < deadline)); do
  if ! xdotool search --onlyvisible --name "$picker_title" >/dev/null; then
    exit 0
  fi
  sleep 0.2
done

echo 'Chrome did not accept the selected extension folder.' >&2
exit 1
