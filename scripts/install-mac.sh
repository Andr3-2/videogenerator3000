#!/bin/bash
# The old Mac command, kept so it keeps working (also for updates): the installer is now scripts/install.sh, for macOS
# and Linux. VG_DIR and VG_BRANCH are passed on.
set -euo pipefail
curl -fsSL "https://raw.githubusercontent.com/Andr3-2/videogenerator3000/${VG_BRANCH:-main}/scripts/install.sh" | bash
