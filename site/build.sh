#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -f benchmark-results/local-52386385925/report.json
cp benchmark-results/local-52386385925/{report.json,trials.csv,manifest.json} site/
node --check site/app.js
node -e 'const r=require("./site/report.json");if(!r.complete||r.completedTrials!==100||r.pairedCases!==50)process.exit(1)'
