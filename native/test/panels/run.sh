#!/bin/sh
# bundles the arranger's tests with the vitest shim and the vendored Library, then runs them in node
cd "$(dirname "$0")/../.." && npx esbuild test/panels/panels-edit.test.ts --bundle --platform=node --outfile=/tmp/panels-edit.test.js --alias:vitest=./test/panels/vitest-shim.js --log-level=error && node /tmp/panels-edit.test.js
