<p align="center">
  <img src="docs/fanfare-icon.png" alt="Fanfare Reactions icon" width="112">
</p>

# Fanfare Reactions

A small tray app for making virtual presentations feel a little less flat.
Press a global hotkey and send confetti, applause, fireworks, a “Correct!”
banner, or one of several other reactions over whatever is on screen.

```text
███████╗ █████╗ ███╗   ██╗███████╗ █████╗ ██████╗ ███████╗
██╔════╝██╔══██╗████╗  ██║██╔════╝██╔══██╗██╔══██╗██╔════╝
█████╗  ███████║██╔██╗ ██║█████╗  ███████║██████╔╝█████╗
██╔══╝  ██╔══██║██║╚██╗██║██╔══╝  ██╔══██║██╔══██╗██╔══╝
██║     ██║  ██║██║ ╚████║██║     ██║  ██║██║  ██║███████╗
╚═╝     ╚═╝  ╚═╝╚═╝  ╚═══╝╚═╝     ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝
```

![Fanfare Reactions in action](docs/fanfare-gif.gif)

I made this for trainers, teachers, facilitators, and anyone else who spends a
lot of time on calls. It runs out of the way in the tray, then shows up for a
few seconds when you need to celebrate an answer, reward participation, or
simply wake the room up.

## Get it

### Windows

Install **[Fanfare Reactions from the Microsoft Store](https://apps.microsoft.com/detail/9PLK8DM59NLJ)**.
It is free, Microsoft-signed, and updates automatically. The Store package
supports x64 Windows 10 version 1809 or newer, and Windows 11.

### macOS

Download the current `.dmg` from
**[GitHub Releases](https://github.com/burntsouup/fanfare/releases/latest)**.
Drag it to Applications. The first time, macOS will refuse to open it because
it is not notarised. Right-click the app in Finder, choose **Open**, then
choose **Open** in the dialog. After that it launches normally.

### From source

```bash
git clone https://github.com/burntsouup/fanfare
cd fanfare
npm install
npm run dev
```

## What it can do

- Trigger reactions from anywhere with global hotkeys
- Fire a reaction from the tray menu when a shortcut is not convenient
- Pick which monitor should show the animation
- Test reactions before going live
- Adjust duration, position, and enabled/disabled state
- Write custom praise phrases for Applause
- Use Random to choose from the enabled reactions
- Pause every reaction hotkey with one master shortcut
- Respect reduced-motion preferences with static reaction frames

## Default hotkeys

On macOS, use Command + Option instead of Ctrl + Alt.

| Reaction | Default shortcut | On at first launch |
| --- | --- | --- |
| 👏 Applause | Ctrl + Alt + A | yes |
| 🎊 Confetti | Ctrl + Alt + C | yes |
| 🎆 Fireworks | Ctrl + Alt + F | yes |
| 🎲 Randomizer | Ctrl + Alt + R | yes |
| 💖 Pixel Hearts | Ctrl + Alt + H | no |
| ✅ “Correct!” Popup | Ctrl + Alt + Q | no |
| ⭐ Gold Stars | Ctrl + Alt + G | no |
| 🕹️ Retro Success | Ctrl + Alt + S | no |
| 🥳 Emoji Burst | Ctrl + Alt + E | no |
| 🙋 Pixel Crowd | Ctrl + Alt + P | no |

Every hotkey is editable. The app shows whether a shortcut is ready, conflicts
with another Fanfare shortcut, or is unavailable because Windows or another
application already owns it.

**Ctrl + Alt + 0** pauses or resumes all reaction hotkeys. That is editable too.

## A few useful details

- Closing Settings hides it to the tray; it does not quit the app.
- Use **Open Fanfare** from the tray when you need the Settings window again.
- Settings opens on first use; after you dismiss the welcome card, later
  launches stay in the tray.
- Reactions can follow the cursor's display, use the primary display, or stay on
  one selected display.
- Settings are saved locally. There are no accounts, analytics, or cloud sync.

The Microsoft Store version has no network dependency. The GitHub/macOS version
checks this repository for app updates.

## Development

The app is Electron + electron-vite, React, TypeScript, and Tailwind. Animations
are plain CSS and React components; there is no animation service or graphics
dependency to pay for.

Useful commands:

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app with hot reload |
| `npm run typecheck` | Check the main and renderer TypeScript |
| `npm run build` | Build production assets |
| `npm run package:store` | Build the Microsoft Store `.appx` |
| `npm run package:mac` | Build a local macOS `.dmg` |
| `npm run check:release` | Check version, Store identity, and download/release wiring |
| `npm run gen:icons` | Regenerate tray, app, web, and Store icons |

### Adding a reaction

1. Add it to `DEFAULT_SETTINGS.reactions` in
   [src/shared/types.ts](src/shared/types.ts).
2. Add the animation under
   [src/renderer/src/components/animations](src/renderer/src/components/animations).
3. Add its animation key to
   [src/renderer/src/components/OverlayApp.tsx](src/renderer/src/components/OverlayApp.tsx).
   If it fills the whole display, add the key to the `fullScreen` list too.

The settings UI, tray menu, shortcut registration, and Randomizer are driven by
the reaction list, so most additions do not need UI-specific wiring.

### Releases

Windows is distributed through the Microsoft Store. macOS is built through
GitHub Actions.

The release guard and workflow keep a tag, package version, draft GitHub
release, and Store submission in step. The draft is published only after the
matching Store package is approved.

Older Windows installers from before the Store migration remain at v0.2.5 and
are not updated.

## Project layout

```text
build/       packaging artwork and Microsoft Store tiles
docs/        GitHub Pages site and demo recordings
resources/   app and tray icons
scripts/     icon generation and release checks
src/
├── main/      Electron main process, windows, hotkeys, tray, IPC
├── preload/   narrow contextBridge APIs
├── renderer/  Settings UI and screen overlay
└── shared/    shared types and IPC channel names
```

## Privacy and support

No account is needed for Fanfare itself. Read the
[privacy policy](https://burntsouup.github.io/fanfare/privacy.html) or report a
problem in [GitHub Issues](https://github.com/burntsouup/fanfare/issues).

## License

[MIT](LICENSE)
