# Killcraft on Steam: the desktop app

The Steam version is the same game as https://killcraft.games, wrapped in an Electron window
(`desktop/`). The web version is unchanged and keeps deploying from `main` as before.

## Why Electron (not Tauri)

- **Same renderer everywhere.** Electron ships its own Chromium, so three.js/WebGL behaves exactly as
  it does in Chrome on every platform. Tauri uses the system web view: WebKitGTK on Linux and the
  Steam Deck (slow, patchy WebGL) and Safari's WebKit on macOS, so the game would render and perform
  differently on each.
- **Steam works from Node.** Achievements and the overlay come from `steamworks-ffi-node` in the main
  process; Tauri would need a Rust Steamworks binding and our own bridge.
- **Cost:** a bigger download (~100 MB compressed, ~290 MB installed on Linux). For a Steam game
  that's normal.

## How it fits together

| Piece | What it does |
| --- | --- |
| `desktop/main.mjs` | Opens the window, serves the built game (`dist/`, shipped inside the app as `resources/game`) on `app://killcraft/`, F11 / Alt+Enter fullscreen, single instance, links open in the player's browser |
| `desktop/serve.mjs` | The `app://` file server. `/lobby` and `/status` are passed on to the online server |
| `desktop/preload.cjs` | Puts `window.killcraftDesktop` on the page: `server`, `platform`, `achieve()`, `quit()`, `toggleFullscreen()` |
| `desktop/steam.mjs` | Starts Steam when there's an app id; unlocks achievements. Without Steam the game runs the same |
| `src/desktop/desktop.ts` | The web side of the bridge: `serverOrigin()`, `serverSocketUrl()`, `achieve()`. All no-ops in a browser |
| `src/desktop/achievements.ts` | Which achievements a finished game earns (called from the end-of-game screen) |
| `desktop/steam/achievements.json` | The achievement list to enter in Steamworks (API names must match) |

- **Offline:** every game file ships with the app, so solo games and the campaign need no
  connection. The service worker is off in the app (nothing to cache, and Steam does the updating).
- **Online:** the lobby and matches connect to `https://killcraft.games` (`wss://killcraft.games/ws`).
  Set `KILLCRAFT_SERVER` to point a build at another server. Steam players and browser players
  meet in the same lobby. Invite links point at killcraft.games, so a friend without the game can
  join from a browser.
- **Saves** live in the app's own storage (IndexedDB under the `app://killcraft` origin), separate
  from the browser's.
- **Quit:** the main menu shows a Quit button in the app only.

## Build and run

```sh
cd desktop
npm install
npm run dev          # builds the web game (../dist) and opens it in Electron
npm run dist:linux   # release/linux-unpacked/killcraft
npm run dist:win     # release/win-unpacked/Killcraft.exe (build on Windows, or Linux with Wine)
npm run dist:mac     # release/mac-universal/Killcraft.app (must build on a Mac)
npm run check        # syntax check + tests for the file server
```

Every target is a plain folder (`--dir`): Steam installs and updates the files, so there's no installer.

GitHub Actions builds all three: **Actions > Desktop builds > Run workflow**
(`.github/workflows/desktop.yml`). The builds are kept as downloadable artifacts for 14 days.

## Steam setup (once Killcraft has an app id)

1. **App id:** put it in `SHIPPED_APP_ID` in `desktop/steam.mjs`. For local testing without
   changing code, `STEAM_APP_ID=480 npm start` uses Valve's test app (Spacewar), or put the id in
   `desktop/steam_appid.txt` (git-ignored; never ship it).
2. **Steamworks SDK:** download it from partner.steamgames.com (Steamworks SDK), copy its
   `redistributable_bin` folder to `desktop/steamworks_sdk/redistributable_bin`. It's git-ignored
   (Valve's license). For CI, zip the `steamworks_sdk` folder, base64 it and save it as repository
   secret `STEAMWORKS_SDK_ZIP`.
3. **Depots:** Steamworks > SteamPipe > Depots: one per platform, app id + 1 Windows, + 2 macOS,
   + 3 Linux.
4. **Launch options** (Steamworks > Installation > General):
   - Windows: `Killcraft.exe`
   - macOS: `Killcraft.app`
   - Linux + SteamOS: `killcraft`, arguments `--no-sandbox` (Steam doesn't keep Chromium's setuid
     sandbox helper; the app only loads its own files)
5. **Achievements:** Stats & Achievements: add each entry of `desktop/steam/achievements.json`
   (API name = `id`), with a 256×256 icon and a grey locked icon each, then Publish.
6. **Overlay:** Steam's overlay hooks into Electron unreliably. `steamworks-ffi-node` has an
   experimental Electron overlay; until it's tested on Windows, leave the overlay as a "nice to have"
   and don't list it as a feature.

### Uploading builds

Either:

- **GitHub:** add secrets `STEAM_APP_ID`, `STEAM_USERNAME`, `STEAM_PASSWORD` and `STEAM_CONFIG_VDF`
  (a dedicated Steam build account with Steam Guard; see game-ci/steam-deploy for making the
  config.vdf), then run **Desktop builds** with "Upload to Steam" ticked. It goes to the `beta`
  branch; set it live in Steamworks > SteamPipe > Builds.
- **By hand:** fill in the ids in `desktop/steam/app_build.vdf` and run
  `steamcmd +login <account> +run_app_build "$PWD/desktop/steam/app_build.vdf" +quit`.

## Not done yet

- macOS signing and notarization (needs an Apple Developer account, $99/year). Unsigned Mac apps
  launched from Steam usually run, but Gatekeeper can warn. Windows + Linux/Steam Deck first is fine.
- Steam Cloud saves (saves are in IndexedDB, not files; would need an export to a file).
- Controller support for Steam Deck "Verified" (the Deck's touchscreen and trackpads work as a mouse now).
- Steam friends invites / rich presence.
