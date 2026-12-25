#!/usr/bin/env bash
# Builds MarkFlow for Linux (x64): AppImage, deb and rpm in electron/out. Run it on Linux; Ubuntu 20.04 gives packages
# that also run on older distributions. The page (dist/) must be built first, on any system: npm run build
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f dist/index.html ] || { echo "dist/ is missing: run 'npm run build' first" >&2; exit 1; }

target=${CARGO_TARGET_DIR:-$PWD/src-tauri/target}
PKG_CONFIG="$PWD/scripts/linux-pkg-config.sh" CARGO_TARGET_DIR="$target" \
  cargo build --release --locked --manifest-path src-tauri/Cargo.toml --bin markflow-core \
  --no-default-features --features headless,tauri/custom-protocol
core=$target/release/markflow-core

# The build stubs WebKit's pkg-config files, so this is the proof that the core does without it.
if ldd "$core" | grep -iE 'webkit|javascriptcore|soup|not found'; then
  echo "markflow-core needs a library that is not there or must not be needed" >&2
  exit 1
fi
echo "needs glibc $(objdump -T "$core" | grep -oE 'GLIBC_[0-9.]+' | sort -V | tail -1)"

mkdir -p electron/bin
install -m 755 "$core" electron/bin/markflow-core
# Packages keep the modes of what goes in, and a checkout on a Windows drive has every file writable by all.
umask 022
find dist electron/*.cjs electron/package.json LICENSE src-tauri/tauri.conf.json src-tauri/icons -type f -exec chmod 644 {} +
find dist -type d -exec chmod 755 {} +
cd electron
npm ci
npm test
rm -rf out
npm run dist
ls -l out/*.AppImage out/*.deb out/*.rpm
