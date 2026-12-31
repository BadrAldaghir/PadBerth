export interface EmulatorPreset {
  id: string;
  name: string;
  platform: string;
  /** Default executable names to auto-detect on disk */
  exeHints: string[];
  /** Builds the exact launch arguments string with proper quoting around the ROM path */
  buildArgs: (romPath: string) => string;
  /** Friendly preview of the generated flag pattern */
  argPreview: string;
  /** Supported ROM file extensions (without leading dot) */
  romExtensions: string[];
}

export const EMULATOR_PRESETS: EmulatorPreset[] = [
  {
    id: 'eden',
    name: 'Eden',
    platform: 'Switch',
    exeHints: ['eden.exe'],
    buildArgs: (rom) => `-f -g "${rom}"`,
    argPreview: '-f -g "<ROM>"',
    romExtensions: ['nsp', 'xci', 'nca', 'nro'],
  },
  {
    id: 'ryujinx',
    name: 'Ryujinx',
    platform: 'Switch',
    exeHints: ['ryujinx.exe'],
    buildArgs: (rom) => `--fullscreen "${rom}"`,
    argPreview: '--fullscreen "<ROM>"',
    romExtensions: ['nsp', 'xci', 'nca', 'nro'],
  },
  {
    id: 'yuzu',
    name: 'Yuzu / Suyu / Citron',
    platform: 'Switch',
    exeHints: ['yuzu.exe', 'suyu.exe', 'citron.exe'],
    buildArgs: (rom) => `-f -g "${rom}"`,
    argPreview: '-f -g "<ROM>"',
    romExtensions: ['nsp', 'xci', 'nca', 'nro'],
  },
  {
    id: 'dolphin',
    name: 'Dolphin',
    platform: 'Wii / GameCube',
    exeHints: ['dolphin.exe'],
    buildArgs: (rom) => `-b -e "${rom}"`,
    argPreview: '-b -e "<ROM>"',
    romExtensions: ['iso', 'rvz', 'wbfs', 'gcz', 'gcm', 'wad', 'ciso'],
  },
  {
    id: 'pcsx2',
    name: 'PCSX2',
    platform: 'PS2',
    exeHints: ['pcsx2-qt.exe', 'pcsx2.exe'],
    buildArgs: (rom) => `-fullscreen -batch "${rom}"`,
    argPreview: '-fullscreen -batch "<ROM>"',
    romExtensions: ['iso', 'chd', 'cso', 'bin', 'gz'],
  },
  {
    id: 'rpcs3',
    name: 'RPCS3',
    platform: 'PS3',
    exeHints: ['rpcs3.exe'],
    buildArgs: (rom) => `--no-gui "${rom}"`,
    argPreview: '--no-gui "<ROM>"',
    romExtensions: ['bin', 'iso'],
  },
  {
    id: 'cemu',
    name: 'Cemu',
    platform: 'Wii U',
    exeHints: ['cemu.exe'],
    buildArgs: (rom) => `-f -g "${rom}"`,
    argPreview: '-f -g "<ROM>"',
    romExtensions: ['wua', 'wux', 'wud', 'rpx'],
  },
  {
    id: 'ppsspp',
    name: 'PPSSPP',
    platform: 'PSP',
    exeHints: ['ppssppwindows64.exe', 'ppssppwindows.exe'],
    buildArgs: (rom) => `--fullscreen "${rom}"`,
    argPreview: '--fullscreen "<ROM>"',
    romExtensions: ['iso', 'cso', 'chd', 'pbp'],
  },
  {
    id: 'retroarch',
    name: 'RetroArch',
    platform: 'Multi-System',
    exeHints: ['retroarch.exe'],
    buildArgs: (rom) => `-f "${rom}"`,
    argPreview: '-f "<ROM>"',
    romExtensions: ['nes', 'sfc', 'smc', 'gba', 'gbc', 'gb', 'nds', 'n64', 'z64', 'md', 'bin', 'cue', 'chd', 'iso', 'zip'],
  },
  {
    id: 'custom',
    name: 'Other Emulator',
    platform: 'Custom',
    exeHints: [],
    buildArgs: (rom) => `"${rom}"`,
    argPreview: '"<ROM>"',
    romExtensions: ['nsp', 'xci', 'iso', 'rvz', 'wbfs', 'chd', 'bin', 'cue', 'rpx', 'wua', 'cso', 'gba', 'nds', '3ds', 'z64', 'sfc', 'nes', 'zip'],
  },
];

export const ALL_ROM_EXTENSIONS = [
  'nsp',
  'xci',
  'nca',
  'nro',
  'iso',
  'rvz',
  'wbfs',
  'gcz',
  'gcm',
  'chd',
  'cso',
  'bin',
  'cue',
  'wua',
  'wux',
  'wud',
  'rpx',
  'pbp',
  '3ds',
  'cia',
  'nds',
  'gba',
  'gbc',
  'gb',
  'z64',
  'n64',
  'sfc',
  'smc',
  'nes',
  'md',
  'zip',
];

export function getEmulatorPreset(id: string): EmulatorPreset {
  return EMULATOR_PRESETS.find((p) => p.id === id) || EMULATOR_PRESETS[EMULATOR_PRESETS.length - 1];
}
