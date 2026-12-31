import { screen } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { DisplayDeviceInfo, HdmiDetectionReport } from '../../shared/types';

const execFileAsync = promisify(execFile);

interface RawWinDisplay {
  friendlyName: string;
  devicePath: string;
  outputTechnology: number;
  isActive: boolean;
  isPrimary: boolean;
  width: number;
  height: number;
  refreshRate: number;
  source: 'QueryDisplayConfig' | 'WMI';
}

/**
 * Maps Windows DISPLAYCONFIG_VIDEO_OUTPUT_TECHNOLOGY integer codes
 * to human-readable connection types and explicit internal vs. external flags.
 */
function classifyVideoOutputTechnology(rawCode: number): {
  connectionType: DisplayDeviceInfo['connectionType'];
  isInternal: boolean;
  isExternal: boolean;
  isHdmi: boolean;
} {
  // Handle unsigned 32-bit representation of 0x80000000 (-2147483648)
  const signedCode = rawCode | 0;
  const unsignedCode = rawCode >>> 0;

  if (unsignedCode === 0x80000000 || signedCode === -2147483648) {
    return {
      connectionType: 'Internal (eDP/LVDS)',
      isInternal: true,
      isExternal: false,
      isHdmi: false,
    };
  }

  switch (signedCode) {
    case 5: // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HDMI
      return {
        connectionType: 'HDMI',
        isInternal: false,
        isExternal: true,
        isHdmi: true,
      };
    case 6: // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS
    case 11: // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED (eDP)
    case 13: // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED
      return {
        connectionType: 'Internal (eDP/LVDS)',
        isInternal: true,
        isExternal: false,
        isHdmi: false,
      };
    case 10: // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EXTERNAL
    case 12: // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EXTERNAL
      return {
        connectionType: 'DisplayPort (External)',
        isInternal: false,
        isExternal: true,
        isHdmi: false,
      };
    case 4: // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DVI
      return {
        connectionType: 'DVI',
        isInternal: false,
        isExternal: true,
        isHdmi: false,
      };
    case 0: // DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HD15 (VGA)
      return {
        connectionType: 'VGA',
        isInternal: false,
        isExternal: true,
        isHdmi: false,
      };
    case 1: // SVIDEO
    case 2: // COMPOSITE_VIDEO
    case 3: // COMPONENT_VIDEO
    case 8: // D_JPN
    case 9: // SDI
    case 14: // SDTVDONGLE
      return {
        connectionType: 'Composite/S-Video',
        isInternal: false,
        isExternal: true,
        isHdmi: false,
      };
    case 15: // MIRACAST
      return {
        connectionType: 'Miracast/Wireless',
        isInternal: false,
        isExternal: true,
        isHdmi: false,
      };
    default:
      return {
        connectionType: 'Unknown',
        isInternal: false,
        isExternal: false,
        isHdmi: false,
      };
  }
}

/**
 * PowerShell script invoking Win32 QueryDisplayConfig (CCD API) with automatic WMI fallback.
 * Accurately reads DISPLAYCONFIG_VIDEO_OUTPUT_TECHNOLOGY and monitor friendly EDID names
 * so laptop eDP/LVDS panels are strictly separated from external HDMI/TV displays.
 */
const WINDOWS_DISPLAY_QUERY_PS = `
$ErrorActionPreference = 'SilentlyContinue'

$csharp = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class WinDisplayInspector {
    public const uint QDC_ONLY_ACTIVE_PATHS = 0x00000002;
    public const int DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME = 2;
    public const uint DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE = 1;
    public const uint DISPLAYCONFIG_MODE_INFO_TYPE_TARGET = 2;

    [StructLayout(LayoutKind.Sequential)]
    public struct LUID {
        public uint LowPart;
        public int HighPart;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_RATIONAL {
        public uint Numerator;
        public uint Denominator;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_PATH_SOURCE_INFO {
        public LUID adapterId;
        public uint id;
        public uint modeInfoIdx;
        public uint statusFlags;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_PATH_TARGET_INFO {
        public LUID adapterId;
        public uint id;
        public uint modeInfoIdx;
        public uint outputTechnology;
        public uint rotation;
        public uint scaling;
        public DISPLAYCONFIG_RATIONAL refreshRate;
        public uint scanLineOrdering;
        [MarshalAs(UnmanagedType.Bool)]
        public bool targetAvailable;
        public uint statusFlags;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_PATH_INFO {
        public DISPLAYCONFIG_PATH_SOURCE_INFO sourceInfo;
        public DISPLAYCONFIG_PATH_TARGET_INFO targetInfo;
        public uint flags;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_2DREGION {
        public uint cx;
        public uint cy;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_VIDEO_SIGNAL_INFO {
        public ulong pixelRate;
        public DISPLAYCONFIG_RATIONAL hSyncFreq;
        public DISPLAYCONFIG_RATIONAL vSyncFreq;
        public DISPLAYCONFIG_2DREGION activeSize;
        public DISPLAYCONFIG_2DREGION totalSize;
        public uint videoStandard;
        public uint scanLineOrdering;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_TARGET_MODE {
        public DISPLAYCONFIG_VIDEO_SIGNAL_INFO targetVideoSignalInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINTL {
        public int x;
        public int y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_SOURCE_MODE {
        public uint width;
        public uint height;
        public uint pixelFormat;
        public POINTL position;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct DISPLAYCONFIG_MODE_INFO_UNION {
        [FieldOffset(0)]
        public DISPLAYCONFIG_TARGET_MODE targetMode;
        [FieldOffset(0)]
        public DISPLAYCONFIG_SOURCE_MODE sourceMode;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_MODE_INFO {
        public uint infoType;
        public uint id;
        public LUID adapterId;
        public DISPLAYCONFIG_MODE_INFO_UNION modeInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct DISPLAYCONFIG_DEVICE_INFO_HEADER {
        public int type;
        public uint size;
        public LUID adapterId;
        public uint id;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DISPLAYCONFIG_TARGET_DEVICE_NAME {
        public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
        public uint flags;
        public uint outputTechnology;
        public ushort edidManufactureId;
        public ushort edidProductCodeId;
        public uint connectorInstance;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)]
        public string monitorFriendlyDeviceName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string monitorDevicePath;
    }

    [DllImport("user32.dll")]
    public static extern int GetDisplayConfigBufferSizes(
        uint flags, out uint numPathArrayElements, out uint numModeInfoArrayElements);

    [DllImport("user32.dll")]
    public static extern int QueryDisplayConfig(
        uint flags,
        ref uint numPathArrayElements,
        [Out] DISPLAYCONFIG_PATH_INFO[] pathArray,
        ref uint numModeInfoArrayElements,
        [Out] DISPLAYCONFIG_MODE_INFO[] modeInfoArray,
        IntPtr currentTopologyId);

    [DllImport("user32.dll")]
    public static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_TARGET_DEVICE_NAME deviceName);

    public class DisplayResult {
        public string friendlyName;
        public string devicePath;
        public int outputTechnology;
        public bool isActive;
        public bool isPrimary;
        public int width;
        public int height;
        public int refreshRate;
        public string source;
    }

    public static List<DisplayResult> GetActiveDisplays() {
        var results = new List<DisplayResult>();
        uint pathCount = 0;
        uint modeCount = 0;
        int err = GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, out pathCount, out modeCount);
        if (err != 0 || pathCount == 0) return results;

        var paths = new DISPLAYCONFIG_PATH_INFO[pathCount];
        var modes = new DISPLAYCONFIG_MODE_INFO[modeCount];
        err = QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, ref pathCount, paths, ref modeCount, modes, IntPtr.Zero);
        if (err != 0) return results;

        for (int i = 0; i < pathCount; i++) {
            var p = paths[i];
            var targetName = new DISPLAYCONFIG_TARGET_DEVICE_NAME();
            targetName.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
            targetName.header.size = (uint)Marshal.SizeOf(typeof(DISPLAYCONFIG_TARGET_DEVICE_NAME));
            targetName.header.adapterId = p.targetInfo.adapterId;
            targetName.header.id = p.targetInfo.id;

            string friendly = "";
            string devPath = "";
            uint tech = p.targetInfo.outputTechnology;

            if (DisplayConfigGetDeviceInfo(ref targetName) == 0) {
                friendly = targetName.monitorFriendlyDeviceName ?? "";
                devPath = targetName.monitorDevicePath ?? "";
                if (targetName.outputTechnology != 0 || tech == 0) {
                    tech = targetName.outputTechnology;
                }
            }

            int width = 0;
            int height = 0;
            bool isPrimary = false;
            if (p.sourceInfo.modeInfoIdx < modeCount) {
                var srcMode = modes[p.sourceInfo.modeInfoIdx];
                if (srcMode.infoType == DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE) {
                    width = (int)srcMode.modeInfo.sourceMode.width;
                    height = (int)srcMode.modeInfo.sourceMode.height;
                    isPrimary = (srcMode.modeInfo.sourceMode.position.x == 0 && srcMode.modeInfo.sourceMode.position.y == 0);
                }
            }

            int hz = 0;
            if (p.targetInfo.refreshRate.Denominator > 0) {
                hz = (int)Math.Round((double)p.targetInfo.refreshRate.Numerator / (double)p.targetInfo.refreshRate.Denominator);
            }

            results.Add(new DisplayResult {
                friendlyName = string.IsNullOrWhiteSpace(friendly) ? ("Display " + (i + 1)) : friendly.Trim(),
                devicePath = devPath,
                outputTechnology = unchecked((int)tech),
                isActive = p.targetInfo.targetAvailable,
                isPrimary = isPrimary,
                width = width,
                height = height,
                refreshRate = hz,
                source = "QueryDisplayConfig"
            });
        }
        return results;
    }
}
'@

$output = @()
try {
    Add-Type -TypeDefinition $csharp -Language CSharp -ErrorAction Stop
    $ccd = [WinDisplayInspector]::GetActiveDisplays()
    if ($ccd -and $ccd.Count -gt 0) {
        $output = $ccd
    }
} catch {
    # Fallback to WMI below
}

if ($output.Count -eq 0) {
    try {
        $params = Get-CimInstance -Namespace root\\wmi -ClassName WmiMonitorConnectionParams -ErrorAction Stop
        $ids = Get-CimInstance -Namespace root\\wmi -ClassName WmiMonitorID -ErrorAction SilentlyContinue
        foreach ($p in $params) {
            $matchId = $ids | Where-Object { $_.InstanceName -eq $p.InstanceName } | Select-Object -First 1
            $name = "Monitor"
            if ($matchId -and $matchId.UserFriendlyName) {
                $chars = $matchId.UserFriendlyName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }
                $decoded = (-join $chars).Trim()
                if ($decoded) { $name = $decoded }
            }
            $output += [PSCustomObject]@{
                friendlyName = $name
                devicePath = [string]$p.InstanceName
                outputTechnology = [int]$p.VideoOutputTechnology
                isActive = [bool]$p.Active
                isPrimary = $false
                width = 0
                height = 0
                refreshRate = 0
                source = "WMI"
            }
        }
    } catch {
    }
}

$output | ConvertTo-Json -Depth 4 -Compress
`;

async function queryWindowsDisplaysNative(): Promise<{
  displays: RawWinDisplay[];
  note: string;
}> {
  if (process.platform !== 'win32') {
    return { displays: [], note: 'Non-Windows platform: using Electron screen API only.' };
  }

  try {
    const encoded = Buffer.from(WINDOWS_DISPLAY_QUERY_PS, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: 6000, windowsHide: true }
    );

    const trimmed = stdout.trim();
    if (!trimmed) {
      return { displays: [], note: 'Win32 QueryDisplayConfig/WMI returned empty output.' };
    }

    const parsed = JSON.parse(trimmed);
    const list: RawWinDisplay[] = Array.isArray(parsed) ? parsed : [parsed];
    const sourceUsed = list[0]?.source || 'QueryDisplayConfig';
    return {
      displays: list,
      note: `Detected ${list.length} active display path(s) via Windows ${sourceUsed}.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      displays: [],
      note: `Native Windows display query fell back to Electron Screen API (${msg}).`,
    };
  }
}

export async function detectHdmiAndDisplays(): Promise<HdmiDetectionReport> {
  const diagnosticNotes: string[] = [];
  const primaryScreen = screen.getPrimaryDisplay();
  const electronScreens = screen.getAllDisplays().map((d) => ({
    id: d.id,
    label: d.label || (d.internal ? 'Internal Laptop Panel' : 'External Display'),
    bounds: d.bounds,
    internal: Boolean(d.internal),
    scaleFactor: d.scaleFactor,
    isPrimary: d.id === primaryScreen.id,
  }));

  const { displays: nativeDisplays, note } = await queryWindowsDisplaysNative();
  diagnosticNotes.push(note);

  let displays: DisplayDeviceInfo[] = [];

  if (nativeDisplays.length > 0) {
    displays = nativeDisplays.map((d, idx) => {
      const classified = classifyVideoOutputTechnology(d.outputTechnology);
      // Extra safeguard: if friendly name explicitly indicates internal display & code is unknown
      const lowerName = (d.friendlyName || '').toLowerCase();
      const looksInternalName =
        lowerName.includes('internal') ||
        lowerName.includes('integrated') ||
        lowerName.includes('built-in');

      const isInternal = classified.isInternal || (!classified.isExternal && looksInternalName);
      const isExternal = classified.isExternal && !isInternal;

      return {
        id: `win-display-${idx}`,
        friendlyName:
          d.friendlyName && d.friendlyName !== `Display ${idx + 1}`
            ? d.friendlyName
            : isInternal
              ? 'Built-in Laptop Display'
              : classified.isHdmi
                ? 'External HDMI Display'
                : `External Display ${idx + 1}`,
        devicePath: d.devicePath,
        connectionType: classified.connectionType,
        rawTechnologyCode: d.outputTechnology,
        isInternal,
        isExternal,
        isHdmi: classified.isHdmi,
        isActive: d.isActive !== false,
        isPrimary: Boolean(d.isPrimary),
        resolution: d.width && d.height ? `${d.width}×${d.height}` : undefined,
        refreshRateHz: d.refreshRate || undefined,
        source: d.source,
      };
    });
  } else {
    // Fallback to Electron's screen.getAllDisplays() internal/external flags
    displays = electronScreens.map((d) => ({
      id: `electron-display-${d.id}`,
      friendlyName: d.label,
      connectionType: d.internal ? 'Internal (eDP/LVDS)' : 'Unknown',
      rawTechnologyCode: d.internal ? 11 : -1,
      isInternal: d.internal,
      isExternal: !d.internal,
      isHdmi: false,
      isActive: true,
      isPrimary: d.isPrimary,
      resolution: `${d.bounds.width}×${d.bounds.height}`,
      source: 'ElectronScreen',
    }));
  }

  const activeDisplays = displays.filter((d) => d.isActive);
  const hasExternalHdmi = activeDisplays.some((d) => d.isHdmi && !d.isInternal);
  const hasAnyExternalDisplay =
    activeDisplays.some((d) => d.isExternal && !d.isInternal) ||
    electronScreens.some((d) => !d.internal);

  const internalDisplayCount = activeDisplays.filter((d) => d.isInternal).length;
  const externalDisplayCount = activeDisplays.filter((d) => d.isExternal).length;

  if (hasExternalHdmi) {
    const hdmiNames = activeDisplays
      .filter((d) => d.isHdmi)
      .map((d) => d.friendlyName)
      .join(', ');
    diagnosticNotes.push(`External HDMI display confirmed: ${hdmiNames}.`);
  } else if (hasAnyExternalDisplay) {
    diagnosticNotes.push(
      'External display detected (non-HDMI, e.g., DisplayPort/USB-C). Enable "Treat any external display as TV" if you want auto-launch on it.'
    );
  } else {
    diagnosticNotes.push('Only built-in laptop panel detected. No external HDMI/TV connected.');
  }

  // Pick recommended Electron display ID for Console Mode window placement
  const externalElectronScreen = electronScreens.find((d) => !d.internal);
  const recommendedConsoleDisplayId = externalElectronScreen
    ? externalElectronScreen.id
    : primaryScreen.id;

  return {
    timestamp: new Date().toISOString(),
    hasExternalHdmi,
    hasAnyExternalDisplay,
    internalDisplayCount,
    externalDisplayCount,
    recommendedConsoleDisplayId,
    displays,
    electronDisplays: electronScreens,
    diagnosticNotes,
  };
}
