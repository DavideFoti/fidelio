# Fidelio

Fidelio is an offline-first loyalty card wallet for iPhone, Android and desktop browsers. It stores cards in the browser's IndexedDB database and works as an installable Progressive Web App (PWA). It starts with an empty wallet and requires no account, backend, subscription, advertising or analytics.

## Features

- Add a card by scanning its barcode, selecting a photo or entering its value manually.
- Choose from a bundled catalog of Italian merchants or create a custom card with a color, image and notes.
- Search instantly, favorite cards, sort by merchant name, date added or last used, and switch between grid and list views.
- Present a genuine linear or QR barcode with its original value, white background, quiet zones and an expanded checkout view.
- Use English or Italian with system, light and dark themes. Preferences persist locally.
- Export a versioned JSON backup, merge imported cards, or explicitly replace the entire wallet.
- Install locally and continue using all core features offline once precaching completes.

## Getting started

You need Node.js 24 LTS (or a compatible Node.js version supported by pnpm and Vite) and pnpm 11.25.0. On a system with Corepack, enable it and use the version specified in `package.json`. You can also install pnpm following its official installation procedure. The dependency lockfile is included in the project.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local address reported by Vite, normally `http://localhost:5173`. Development mode is useful for changing code. Use the production preview to test installation, service workers and offline features.

```sh
pnpm build
pnpm preview
```

Open `http://localhost:4173`. To access the preview from an actual phone, use an HTTPS-enabled static hosting environment or a trusted HTTPS local setup. Ordinary HTTP over a LAN IP is insufficient for camera and service worker features.

## Technology and architecture

| Area        | Implementation                                                                      |
| ----------- | ----------------------------------------------------------------------------------- |
| Interface   | Svelte 5 runes, strict TypeScript, Vite, Tailwind CSS and Lucide icons              |
| Design      | Semantic CSS variables, system typography, responsive components, safe-area padding |
| Persistence | IndexedDB via Dexie, versioned schema and transactional repository                  |
| Encoding    | JsBarcode, QRCode, BWIP-JS (Code 93) and ZXing WASM (Unicode QR)                    |
| Decoding    | ZXing-C++ WebAssembly (zxing-wasm), camera and imported images                      |
| Offline     | Vite Plugin PWA, Workbox precaching and prompt-based updates                        |
| Tests       | Vitest, fake-indexeddb and Playwright                                               |
| Tooling     | ESLint, Prettier, Svelte Check and TypeScript                                       |

```text
src/
  App.svelte                    App state and screen navigation
  main.ts                       Application startup
  sw.ts                         Versioned, integrity-checked Workbox service worker
  components/
    cards/                      Wallet tiles, barcode presentation
    navigation/                 Navigation and screen headers
    scanner/                    Camera lifecycle and scanning UI
    ui/                         Shared barcode renderer and confirmation dialog
  features/
    wallet/                     Card search, sorting and responsive layouts
    card-editor/                Add methods, merchant catalog picker, editing
    settings/                   Preferences, privacy, install and data actions
    backup/                     Versioned backup parsing and file export
  domain/
    models/                     Cards, preferences, catalog and sorting logic
    repositories/               Typed asynchronous wallet repository
  infrastructure/
    database/                   Dexie tables, indexes and schema migrations
    barcode/                    Format validation, generation and decoding
    pwa/                        Service worker status and update control
  i18n/                         English and Italian message dictionaries
  styles/                       Semantic design tokens and components
  utils/                        Image normalization, contrast and wake lock
public/icons/                   Local favicon and install icons
tests/unit/                     Domain, migration and persistence tests
tests/e2e/                      Mobile browser and update test fixtures
.github/workflows/pages.yml     Validation and GitHub Pages deployment
```

Cards are records with UUIDs, names, colors, exact barcode strings, symbology, favorite status, notes, creation timestamps and last-used timestamps. Merchant images have their own table and are normalized to small PNGs. Preferences and application configuration have separate tables. Schema 2 adds an index and fills missing last-used timestamps and notes, preserving existing values. Future schema changes belong in `WalletDatabase` with explicit migration functions. The wallet repository uses transactions for writes, observes changes from other tabs, and checks for conflicts before applying stale edits, deletion or a confirmed full replacement. Failed or blocked database operations are reported without resetting the database.

Barcode logic and backup parsing are independent of Svelte components. The app uses system fonts and locally bundled modules and icons. Merchant starter colors and initials are original text-based templates.

## Barcode support

| Format   | Validation                                                                               |
| -------- | ---------------------------------------------------------------------------------------- |
| Code 128 | ASCII characters, maximum 120 characters                                                 |
| Code 39  | Standard Code 39 uppercase, digits, approved punctuation and space                       |
| Code 93  | ASCII, including Code 93 extended with mandatory check symbols                           |
| EAN-13   | Exactly 13 digits including the check digit                                              |
| EAN-8    | Exactly 8 digits including the check digit                                               |
| UPC-A    | Exactly 12 digits including the check digit                                              |
| UPC-E    | Exactly 8 digits including number system and check digit, validated using expanded UPC-A |
| ITF      | Even number of digits, maximum 120 digits                                                |
| QR Code  | UTF-8 text up to 1,200 bytes                                                             |

Values are strings throughout. The original captured value and detected symbology are retained unless explicitly changed in the editor. EAN-13 beginning with zero and UPC-A are optically equivalent. ZXing may identify that physical symbol as UPC-A, and the format can be selected manually if the merchant specifies its symbology. Non-ASCII QR text uses UTF-8 bytes with an explicit ECI assignment. GS1/FNC variants, binary QR content and QR structured append are rejected where the textual card model cannot faithfully reproduce the symbol. Camera detection of nonstandard ITF lengths depends on ZXing support.

The preview and detail views render using actual encoders, with high contrast and reserved quiet zones. The expanded presentation occupies the available display and requests a Screen Wake Lock when supported. Extremely dense symbols may need a larger screen or landscape orientation. Physical retail readers vary in supported symbologies and ability to read screens.

## Install on iPhone

1. Open a deployed HTTPS version of Fidelio in Safari.
2. Wait for the offline-ready notification or check offline availability in Settings.
3. Tap **Share**, then **Add to Home Screen**. Confirm the name and tap **Add**.
4. Open Fidelio from the Home Screen. The installed app uses standalone display mode and respects the iOS safe areas.
5. Add a card or restore a backup from Settings.

On Android, use the browser's install or add-to-home-screen action. Installation support varies on desktop browsers.

## Offline behavior and updates

Workbox precaches the complete production shell, including the lazy-loaded ZXing reader and writer, Code 93 generation, CSS and application icons. Each deployment has a build-specific cache and an integrity manifest. After installation, card CRUD, scanning, generation, search, backup and settings operate without network access. Settings verifies the cached assets and reports incomplete offline availability if any are missing or damaged. The service worker attempts repair from the matching release while online. A brand-new installation must load successfully online once.

The service worker registers using the prompt update strategy. A new fully precached version waits until the user chooses **Update now**. **Later** keeps the current version active and the action remains available in Settings. Prompts are deferred while editing, scanning, presenting a card or restoring a backup. During activation, the initiating tab reloads while other tabs retain their current screens and can continue loading assets from their original release. Superseded caches are removed when no controlled client reports needing them. A failed or partial deployment leaves the working release available. IndexedDB is independent of the application cache and survives updates. For releases, bump the version in `package.json` and use schema migrations for storage changes. See [Workbox service worker lifecycle](https://developer.chrome.com/docs/workbox/service-worker-lifecycle).

## Backup and restore

Open Settings and select **Export backup**, then tap the displayed **Save backup file** link to save `fidelio-YYYY-MM-DD.json`. The backup contains a format version, export date, cards, custom images and preferences. The separate save action gives Safari a direct user gesture for the download. Large wallets are exported as numbered version-2 files bounded to 25 MB per part. Save every part together. If damaged or missing stored images must be omitted for recovery, Fidelio shows a warning and preserves the card values in the export. The files are unencrypted and may contain private loyalty identifiers. Keep them in a trusted location.

Select **Import backup** to choose one file or all numbered files from the same backup. Fidelio validates UTF-8, format version, fields, barcode values/check digits, identifiers, PNG checksums, image decoding and image references before modifying the database. Choose **Merge cards** to add new IDs, leaving existing cards and preferences intact, or **Replace all data** to restore the complete backup after confirming. A single part of a multipart backup can be merged. Full replacement requires the complete set. Imports and deletion are transactional. A rejected file leaves the wallet untouched. If another tab changes the wallet after destructive confirmation, Fidelio asks the user to confirm again against the refreshed data.

Browser-managed storage can be evicted by the operating system, cleared by a browser setting, or become inaccessible after changing browser profile, domain, or installation context. Settings displays the storage persistence status and offers to request persistent storage where supported. The browser decides whether to grant the request. Export backups regularly, especially before migration to another device. Fidelio does not synchronize data between devices or browser profiles. See [WebKit storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/).

## Testing and quality checks

```sh
pnpm lint           # ESLint and formatting checks
pnpm check          # Svelte and strict TypeScript, including tests
pnpm test           # Vitest domain and persistence tests
pnpm build          # Production bundle and precache manifest
pnpm exec playwright install --with-deps chromium webkit
pnpm test:e2e       # Builds root, update and repository-path versions and runs mobile tests
```

The browser suite uses mobile viewports in Chromium and WebKit. It exercises card creation, editing and deletion, favorites, search, preferences, offline reload and creation, all nine symbologies including extended Unicode QR round trips, camera recognition using a controlled canvas stream, backup/restore, concurrent editors, invalid backups, damaged precache repair and real service worker updates between two builds. Unit tests cover transactional rollback, migration, cross-connection conflict detection, image validation and multipart backups. The controlled camera test uses a fixture stream. The update fixture uses two isolated releases in `dist/` and `dist-update/`, with a test-only HTTP server to switch releases. The suite also builds and verifies a repository-subpath version with the locally bundled ZXing WASM decoder. The fixture server and test data are excluded from the deployed site.

To use a locally installed Chromium-compatible browser, set `CHROME_PATH` to its executable before running the browser suite. The Playwright default uses its bundled Chromium.

## GitHub Pages deployment

The included workflow validates dependencies, lint, type checks, unit tests, mobile Chromium and WebKit tests and production compilation. On a push to main, it queries GitHub Pages for the deployment base path, rebuilds with that path and deploys `dist/`.

1. Create your own repository and add this workspace to it.
2. Enable GitHub Pages under **Settings → Pages**, selecting **GitHub Actions** as the source.
3. Push your reviewed code to main. The workflow runs automatically.

For a custom domain or root project, build with `BASE_PATH=/ pnpm build`. For a project repository manually, use `BASE_PATH=/repository-name/ pnpm build`. Vite adjusts the base for JS/CSS, manifest and service worker registration. The manifest's relative start URL, scope and icon paths work from either location. When testing a subpath build, host the output at that same subpath.

No deployment has been performed by the implementation itself.

## Browser and device limitations

- Camera access and service workers require a secure context, typically HTTPS or localhost. Permissions can be denied or revoked. Manual entry remains available.
- Screen Wake Lock is optional. Some browsers or iOS versions do not support it, and the operating system may release it on visibility or power changes. Fidelio reacquires it when returning to the visible card screen where possible.
- Apple and other browsers may separate installed-PWA storage from browser-tab storage. Export/import handles a transfer between contexts if needed.
- Image uploads accept PNG, JPEG and WebP. Barcode photos are limited to 10 MB and custom card images to 2 MB. Images are limited to 25 million pixels and 8,192 pixels per dimension before decoding. Custom images are normalized to PNG with a maximum dimension of 512 pixels. Browser decoding and camera quality vary. For HEIC photos, obtain a JPEG/PNG/WebP copy first if the browser does not support conversion during file selection.
- The UI is keyboard accessible and respects reduced-motion preference. The app uses the system theme automatically by default.
- Installation, caching and camera compatibility with individual iOS versions and physical scanner compatibility require real-device checks.

## Manual iPhone testing checklist

- [ ] Install from Safari and launch the Home Screen app. Check icon, standalone display, top/bottom safe areas, orientation and status bar in light and dark mode.
- [ ] Verify first-time online cache completion, then enable airplane mode and cold-launch from the Home Screen. Search, add, edit and delete cards offline.
- [ ] Grant camera access, verify rear-camera preference and scan real cards in all required formats, in both Safari and the installed PWA. Try low light, glare and different distances.
- [ ] Deny or revoke camera permission. Confirm the error and manual fallback. Navigate away or background the app while scanning or while permission is pending, verify the camera indicator disappears, and reopen scanning.
- [ ] Import a barcode from the Photos/Files picker, add a custom image, check large/unsupported files, and verify leading zeros are preserved.
- [ ] Display large linear barcodes and QR codes at checkout with compatible physical scanners. Check high contrast, quiet zones, portrait/landscape, and scanner-readable sizing in dark mode.
- [ ] Leave a card open long enough to verify Wake Lock behavior. Background and foreground the app, and verify graceful handling if wake lock is unavailable or released.
- [ ] Export backup to Files, restore with merge/replace, reject an invalid backup, and verify data is unchanged after canceling deletion or replacement. Try multipart save and selection from Files, and check storage persistence status.
- [ ] Deploy a new release to a test origin, verify update postponement and activation while the wallet is idle, check no interruptions during scanning or editing, and confirm the cards and preferences survive the reload.
- [ ] Verify VoiceOver labels, keyboard navigation where available, increased system text size, reduced motion and left-to-right navigation in both languages.

## Privacy

All card identification, barcode generation/decoding and backup processing happens locally. Fidelio does not send loyalty information to any backend. The only required network activity is fetching application assets and checking for updates from its hosting origin. You can delete cards individually or erase all application data in Settings.
