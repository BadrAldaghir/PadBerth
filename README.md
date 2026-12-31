<p align="center">
  <img src="build-resources/icon.png" alt="PadBerth Logo" width="128" height="128" />
</p>

<h1 align="center">PadBerth</h1>

<p align="center">
  <strong>Transform any Windows laptop or PC into a sleek, living-room gaming console.</strong>
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%2010%2F11%20(x64)-0ea5e9?style=for-the-badge&logo=windows" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-33-47848F?style=for-the-badge&logo=electron&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Privacy" src="https://img.shields.io/badge/Accounts%20%2F%20API%20Keys-None%20Required-10b981?style=for-the-badge" />
</p>

<p align="center">
  <img src="assets/padberth-preview.jpg" alt="PadBerth — Turn Any Windows PC Into a Living-Room Gaming Console" width="100%" />
</p>

---

## Overview

**PadBerth** is a high-performance, controller-first Windows desktop application that turns your laptop into a true plug-and-play living-room gaming console. Built for TVs and gamepads, PadBerth unifies all your PC games and emulators into one ultra-clean dark glassmorphic interface—complete with smart HDMI startup detection, automatic cover art & descriptions, zero-RAM gameplay handoff, and instant desktop-free transitions.

No accounts, no subscriptions, no telemetry, and no API keys required. Everything is stored locally on your machine.

---

## Key Features

### Console-Grade Living-Room Interface
- **Dark Glassmorphic UI:** Minimalist, crisp typography, smooth 60 FPS GPU-accelerated horizontal carousel, and crossfading 16:9 full-screen hero wallpapers.
- **Full 4-Way Controller Navigation:** Browse smoothly across the Top HUD, Game Carousel, Hero Actions, Quick Menu, and Settings using **Up / Down / Left / Right**.
- **Calm Ambient Audio:** Built-in serene living-room ambient soundtrack on startup (automatically ducks during gameplay) plus subtle Web Audio UI navigation sound effects.
- **Auto-Hiding Mouse Cursor:** Automatically hides the mouse cursor the moment a controller connects so your TV screen stays completely clean.

### Zero-Desktop-Flash & 0 MB Gameplay RAM
- **In-App Game Loading Screen:** Displays a sleek full-screen launch overlay inside PadBerth until your game's actual window appears—no jarring desktop flashes before gameplay.
- **0 MB RAM During Gameplay:** Once your game launches, PadBerth releases 100% of its Chromium/GPU memory and hands off monitoring to a tiny (~12 KB) native Win32 watcher (`ConsoleCurtain.exe`).
- **Instant Return Without Taskbar Glitches:** The moment you quit a game, the native curtain covers the screen within milliseconds and smoothly restores PadBerth into true borderless fullscreen—automatically hiding the Windows taskbar with no extra clicks required.

### Unified Game & Emulator Library
- **Automatic Multi-Store Detection:** Automatically scans and detects games from:
  - **Steam** (`libraryfolders.vdf` & `appmanifest_*.acf`)
  - **Epic Games Store** (`.item` manifests)
  - **GOG Galaxy**
  - **Xbox / Microsoft Store** (`MicrosoftGame.config`)
  - **Custom Local Folders & Shortcuts** (recursive `.exe` & `.lnk` scanning with OneDrive support and automatic duplicate prevention)
- **One-Click Emulator & ROM Presets:** Select a ROM and pick your emulator (**Yuzu, Ryujinx, Cemu, Dolphin, PCSX2, RPCS3, DuckStation, PPSSPP, RetroArch**, and more)—PadBerth automatically detects installed emulators and fills in the proper fullscreen launch arguments and quotes.
- **Automatic Cover Art, Wallpapers & Metadata:** Automatically cleans messy filenames (e.g., removing `- Shortcut` or version tags), fetches official titles, high-res vertical covers, 16:9 hero wallpapers, descriptions, developers, and genres from the internet, and caches everything locally for instant offline browsing.
- **Full Metadata Editor:** Customize any game's title, description, developer, genre, executable, launch arguments, cover poster, or hero wallpaper—including uploading your own local `.png`, `.jpg`, or `.webp` images.

### Plug-and-Play Controller Support
- **Universal Auto-Detection:** Works out of the box over USB or Bluetooth with **DualSense, DualShock 4, Xbox Wireless/Wired, and generic XInput/DirectInput controllers**—no third-party mapping software needed.
- **Hot-Plug Notifications & Adaptive Prompts:** Instant sleek connection toasts and automatic PlayStation/Xbox button glyph switching.
- **Background Controller Wake:** When minimized to the system tray, hold **Back + Start (Share + Options)**, **LB + RB + Start**, or the **Guide/Home** button to wake PadBerth straight into fullscreen.
- **Keyboard & Mouse Fallback:** Full support for Arrow keys, `Enter`, `Esc`, `E`/`F2` (Edit), `Tab`/`M` (Quick Menu), and global toggle shortcut (`Ctrl+Alt+G`).

### Smart Windows HDMI Startup & Game Boost
- **True Internal vs. External HDMI Detection:** Uses native Windows `QueryDisplayConfig` (with WMI fallback) to strictly distinguish your laptop's internal display from an external HDMI TV/monitor.
- **3 Flexible Startup Modes:**
  1. **Always open Fullscreen on Windows startup**
  2. **Auto-enter Fullscreen ONLY if an external HDMI display is connected** (otherwise stay silently in the System Tray)
  3. **Start silently in System Tray**
- **HDMI Hot-Plug Auto-Launch:** Plugging your laptop into an HDMI TV while PadBerth is idling in the tray can automatically launch fullscreen Console Mode onto the TV.
- **Built-In Live Display Diagnostics:** Verify detected monitors, connection types (`HDMI`, `eDP`, `DisplayPort`), and startup predictions directly inside Settings.
- **Optional Game Boost:** Safely closes heavy background desktop apps (browsers, Office, editors, cloud sync) on startup or on demand while strictly protecting Windows OS services, drivers, audio, controller utilities, and game stores (with an option to keep Discord/voice chat open).

### Multi-Language Support (9 Languages)
Switch languages anytime in Settings (with full automatic **RTL layout** for Arabic):
- English (`en`)
- العربية / Arabic (`ar` — RTL)
- Polski / Polish (`pl`)
- Français / French (`fr`)
- Deutsch / German (`de`)
- Português / Portuguese (`pt`)
- Čeština / Czech (`cs`)
- Italiano / Italian (`it`)
- Español / Spanish (`es`)

---

## Controls

| Action | Xbox Controller | PlayStation Controller | Keyboard |
| :--- | :--- | :--- | :--- |
| **Navigate** | D-Pad / Left Stick | D-Pad / Left Stick | Arrow Keys |
| **Play / Select** | `A` | `Cross (×)` | `Enter` |
| **Back / Cancel** | `B` | `Circle (○)` | `Esc` |
| **Edit Game Info** | `X` | `Square (□)` | `E` / `F2` |
| **Quick Menu** | `Menu (Start)` | `Options` | `Tab` / `M` |
| **Switch Settings Tabs** | `LB` / `RB` | `L1` / `R1` | Arrow Keys |
| **Global Wake / Toggle** | `Back + Start` (in tray) | `Share + Options` (in tray) | `Ctrl + Alt + G` |

---

## Installation (Windows 64-bit)

1. Go to the **[Releases](../../releases)** page.
2. Download **`PadBerth-1.0.0-win64-setup.exe`**.
3. Run the installer, choose your install folder, and launch **PadBerth**.
4. On first run, PadBerth automatically scans your installed games and downloads missing covers and descriptions.

> **System Requirements:** Windows 10 or Windows 11 (64-bit).

---

## Tech Stack

- **Desktop Shell:** Electron 33
- **Frontend UI:** React 18, TypeScript 5, Vite 6, TailwindCSS 3, Framer Motion 11, Lucide Icons
- **Native Windows Integration:** Win32 `QueryDisplayConfig` / WMI HDMI detector, `ShellExecute` launcher, and a custom C# Win32 native transition curtain (`ConsoleCurtain.exe`)
- **Storage:** Atomic local JSON database with automatic backups and SHA-256 cached local media (`console-media://` protocol)

---

## Building from Source

### Prerequisites
- **Node.js 18+** (with `npm`)
- **Windows 10 / 11 (64-bit)** (includes the .NET Framework `csc.exe` compiler used to compile the lightweight native `ConsoleCurtain.exe`)

### Commands

```powershell
# 1. Clone the repository
git clone https://github.com/BadrAldaghir/PadBerth.git
cd PadBerth

# 2. Install dependencies
npm install

# 3. Run in development mode (Vite HMR + Electron)
npm run dev

# 4. Run TypeScript typecheck
npm run typecheck

# 5. Build the Windows 64-bit Setup Installer (output in ./release)
npm run build:win
```

The packaged installer will be generated at:
`release/PadBerth-1.0.0-win64-setup.exe`

---

## Privacy & Local-First Design

- **100% Local Library:** Your game database, custom artwork, and preferences stay strictly on your PC inside `%APPDATA%/padberth/`.
- **Zero API Keys or Accounts:** Cover art and metadata fetching uses public game metadata endpoints directly without requiring user logins, `.env` secrets, or API keys.
- **No Telemetry:** PadBerth does not collect analytics or track usage.

---

## Author

Created by **Badr Al-Daghir**.
