# ASTY X Visual Lab media library

Upload reviewed bundles as `unlockr-library.zip`, `arbstrategy-library.zip`, `asty-library.zip` and `arbitrage-library.zip` in this directory. The bot reads the ZIP directly, without extraction. It contains manifest.json and images/<filename>. Only approved, reusable, evergreen images with matching topic, category and SHA-256 are eligible. The bundles are isolated by category. Original media remains in the source export.

For a real media test, run Marketing Preview with topic unlockr, arbstrategy, asty or arbitrage and mode buffer-draft. Preview mode never uploads media or publishes. Inspect the resulting draft in Buffer; then set the Actions variable MARKETING_MEDIA_ENABLED to true to allow media on automatic and manual live posts. Missing or failed media on live posts falls back to the existing text-only behavior. Topics without an available approved library remain text-only. Do not retry an uncertain createPost request.

Buffer image uploads require the assets:write scope; an existing key may need replacement if it lacks that scope. No token belongs in Git.