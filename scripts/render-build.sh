#!/usr/bin/env bash
set -euo pipefail
npm ci --include=dev --ignore-scripts
curl --fail --location --retry 3 --remote-name https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip
python3 scripts/prepare_data.py
python3 scripts/prepare_data.py --check
npm run build
