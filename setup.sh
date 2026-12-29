#!/bin/bash
# Gets Nexus at the commit this was made on, applies the two patches and builds the app.
#   ./setup.sh           the panel. It needs Node 22.12+, git, and `gh` signed in to GitHub.
#   ./setup.sh --engine  also builds the engine with the agent's tools. It needs Rust, and takes a while.
set -euo pipefail
cd "$(dirname "$0")"
BASE=82d70aa7b
if [ ! -d nexus ]; then
  git clone --filter=blob:none --no-checkout https://github.com/nexus-xyz/nexus nexus
  git -C nexus checkout -q -b device-panel "$BASE"
  git -C nexus -c user.name=setup -c user.email=setup@example.com am -q "$PWD"/patches/*.patch
fi
cd nexus/apps/desktop-next
[ -d node_modules ] || npm ci
if [ "${1:-}" = --engine ]; then
  (cd ../../ && CARGO_TARGET_DIR="$PWD/../rust/target" cargo build --locked -p nexus-host -p nexus-workbench --bins)
  mkdir -p resources/bin
  cp ../../../rust/target/debug/nexus-host resources/bin/nexus-host
  # Without this mark, the app takes the engine as one that was built here, and keeps it.
  rm -f resources/bin/nexus-host.version
fi
npm run get
npm run build
