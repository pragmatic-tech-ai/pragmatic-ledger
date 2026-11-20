#!/usr/bin/env sh
# Builds the pragmatic-ledger image locally for one platform (default the host's) and loads it as pragmatic-ledger:local.
# Needs the repository built (npm run build) for the component digest, and NPMRC_FILE naming an .npmrc with a
# read:packages token for GitHub Packages (default ~/.npmrc).
set -eu
cd "$(dirname "$0")/.."
digest="$(node server/dist/bin/pragmatic-ledger-component.js digest)"
platform="${PLATFORM:-}"
set -- --load -t "${TAG:-pragmatic-ledger:local}" --secret "id=npmrc,src=${NPMRC_FILE:-$HOME/.npmrc}" --build-arg "COMPONENT_DIGEST=$digest"
if [ -n "$platform" ]; then set -- "$@" --platform "$platform"; fi
docker buildx build "$@" .
echo "pragmatic-ledger component digest $digest"
