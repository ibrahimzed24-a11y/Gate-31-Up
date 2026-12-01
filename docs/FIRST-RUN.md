# First run on macOS (unsigned app)
1. Open the .dmg, drag Gate 31 to Applications.
2. In Applications, right-click Gate 31, choose Open, then Open again in the dialog.
3. If macOS still says the app is damaged, run in Terminal: `xattr -dr com.apple.quarantine "/Applications/Gate 31.app"` and open it again.
Build is Intel (x64). Not signed or notarized.
