#!/bin/sh
# pkg-config for the headless Linux core. Tauri's GTK and WebKit bindings are compiled into it, but nothing calls them:
# the "at least version" part of a request is dropped, and WebKit is said to be there without being linked.
# scripts/linux-build.sh checks that the finished core needs no WebKit.
for a in "$@"; do
  shift
  a="${a%% >= *}"
  case "$a" in
    webkit2gtk-4.1 | webkit2gtk-web-extension-4.1 | javascriptcoregtk-4.1 | libsoup-3.0) stub=1 ;;
  esac
  set -- "$@" "$a"
done
if [ -n "$stub" ]; then
  case " $* " in *" --modversion "*) echo 2.99.0 ;; esac
  exit 0
fi
exec pkg-config "$@"
