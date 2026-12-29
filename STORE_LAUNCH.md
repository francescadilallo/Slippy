# Slippy: App Store launch plan

## Done in the web app (live)
- Photos stored in IndexedDB (not localStorage); save failures show an error instead of failing silently
- Persistent-storage request; full JSON backup/restore (photos included, API keys excluded)
- Edit receipt items; pinch-zoom enabled (inputs are 16px so iOS does not auto-zoom)
- Model names centralised in `MODELS` (top of `docs/app.js`)
- Privacy policy at `docs/privacy.html`, linked in Settings

## iOS project (generated, in `ios/`)
Capacitor 7 wraps `docs/` (the web app). Native camera, haptics and budget-alert notifications (80% and 100% of the monthly budget) are used automatically inside the app (falls back to the browser in the PWA).
The original SwiftUI prototype now lives in `legacy-swift/` (no longer maintained).

## Publishing (no Mac needed, same method as Aperto)
One time only:
1. GitHub repo > Settings > Secrets and variables > Actions: add `APPLE_KEY` (full content of the `.p8` file), `APPLE_KEY_ID`, `APPLE_ISSUER_ID`, `APPLE_TEAM_ID`. Same values as Aperto. Never put them in code or chat.
2. Register the identifier `com.francescadilallo.slippy` at developer.apple.com > Identifiers.
3. App Store Connect: create the app with that identifier; texts in `store/LISTING.md`, images in `store/screenshots/`.
4. Check that the privacy page is online. Support goes through GitHub issues, as in Aperto.

For every version: Actions > TestFlight > Run workflow. The build number increases by itself; the version is `MARKETING_VERSION` in the Xcode project.
`App iPhone` runs on every push to `main`: it compiles the store version and opens the app in the simulator.

Before submitting, test on a real iPhone via TestFlight: camera, photo library, CSV export, backup/restore, budget alert.

## Free launch (chosen path)
- No backend, payments or StoreKit needed. The iPhone app has no AI services and works offline with no account; only the web version keeps optional AI with the user's own Claude/Gemini key.
- Cheapest first step: ship as a PWA (free, no fees). iPhone: Safari > Share > Add to Home Screen. Android: Install app.
- App Store: still needs the Apple Developer account ($99/yr) even for a free app. Google Play is a one-time $25.
- Store review risk is the same for free apps: add native features (step 5) so it is not just a wrapped website.
- If you want donations later: Apple requires in-app tips to use In-App Purchase; external donation links are only allowed for registered non-profits. Simplest is a link on the website or GitHub page, not inside the iOS app.
- Revisit AI on iPhone (with a backend, possibly paid) only if users ask for it.
