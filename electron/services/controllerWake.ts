import { spawn, type ChildProcess } from 'node:child_process';

/**
 * Lightweight background Windows XInput + DirectInput (WinMM) combo listener.
 * Polls at ~8 Hz while minimized to the system tray (paused during gameplay and
 * when Console Mode is already visible) so holding Back+Start (or Share+Options)
 * or LB+RB+Start for ~0.75s wakes Console Mode cleanly with minimal CPU/RAM.
 */
const CONTROLLER_WAKE_PS = `
$ErrorActionPreference = 'SilentlyContinue'

$code = @'
using System;
using System.Runtime.InteropServices;
using System.Threading;

public class BgPadPoller {
    [StructLayout(LayoutKind.Sequential)]
    public struct XINPUT_GAMEPAD {
        public ushort wButtons;
        public byte bLeftTrigger;
        public byte bRightTrigger;
        public short sThumbLX;
        public short sThumbLY;
        public short sThumbRX;
        public short sThumbRY;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct XINPUT_STATE {
        public uint dwPacketNumber;
        public XINPUT_GAMEPAD Gamepad;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct JOYINFOEX {
        public int dwSize;
        public int dwFlags;
        public int dwXpos;
        public int dwYpos;
        public int dwZpos;
        public int dwRpos;
        public int dwUpos;
        public int dwVpos;
        public int dwButtons;
        public int dwButtonNumber;
        public int dwPOV;
        public int dwReserved1;
        public int dwReserved2;
    }

    [DllImport("xinput1_4.dll", EntryPoint = "#100")]
    private static extern uint XInputGetStateEx(uint dwUserIndex, out XINPUT_STATE pState);

    [DllImport("xinput1_4.dll")]
    private static extern uint XInputGetState(uint dwUserIndex, out XINPUT_STATE pState);

    [DllImport("winmm.dll")]
    private static extern int joyGetPosEx(int uJoyID, ref JOYINFOEX pji);

    private static bool PollXInputCombo() {
        for (uint i = 0; i < 4; i++) {
            XINPUT_STATE st;
            uint res = 1;
            try {
                res = XInputGetStateEx(i, out st);
            } catch {
                try { res = XInputGetState(i, out st); } catch { return false; }
            }
            if (res == 0) {
                ushort b = st.Gamepad.wButtons;
                // Start (0x0010) + Back (0x0020)
                bool startBack = (b & 0x0030) == 0x0030;
                // LB (0x0100) + RB (0x0200) + Start (0x0010)
                bool bumpersStart = (b & 0x0310) == 0x0310;
                // Guide button (0x0400 via XInputGetStateEx)
                bool guide = (b & 0x0400) == 0x0400;
                if (startBack || bumpersStart || guide) return true;
            }
        }
        return false;
    }

    private static bool PollDirectInputCombo() {
        for (int i = 0; i < 4; i++) {
            var info = new JOYINFOEX();
            info.dwSize = Marshal.SizeOf(typeof(JOYINFOEX));
            info.dwFlags = 0x00000080; // JOY_RETURNBUTTONS
            try {
                if (joyGetPosEx(i, ref info) == 0) {
                    int btns = info.dwButtons;
                    // DualSense / DS4 Share+Options (bits 8 & 9 -> 0x300) or PS Button (bit 12 -> 0x1000)
                    bool shareOptions = (btns & 0x0300) == 0x0300;
                    bool psHome = (btns & 0x1000) == 0x1000;
                    if (shareOptions || psHome) return true;
                }
            } catch {
                return false;
            }
        }
        return false;
    }

    public static void RunLoop() {
        int holdTicks = 0;
        bool cooldown = false;
        while (true) {
            bool pressed = PollXInputCombo() || PollDirectInputCombo();
            if (pressed) {
                if (!cooldown) {
                    holdTicks++;
                    if (holdTicks >= 6) { // ~750ms at 125ms interval
                        Console.WriteLine("WAKE");
                        Console.Out.Flush();
                        cooldown = true;
                        holdTicks = 0;
                    }
                }
            } else {
                holdTicks = 0;
                cooldown = false;
            }
            Thread.Sleep(125);
        }
    }
}
'@

try {
    Add-Type -TypeDefinition $code -Language CSharp -ErrorAction Stop
    [BgPadPoller]::RunLoop()
} catch {
    exit 1
}
`;

class ControllerWakeService {
  private proc: ChildProcess | null = null;
  private onWakeCallback: (() => void) | null = null;

  start(onWake: () => void): void {
    if (process.platform !== 'win32') return;
    if (this.proc) return;
    this.onWakeCallback = onWake;

    try {
      const encoded = Buffer.from(CONTROLLER_WAKE_PS, 'utf16le').toString('base64');
      this.proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      );

      this.proc.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf-8');
        if (text.includes('WAKE')) {
          this.onWakeCallback?.();
        }
      });

      this.proc.on('exit', () => {
        this.proc = null;
      });
    } catch (err) {
      console.error('[ControllerWake] Failed to start poller:', err);
      this.proc = null;
    }
  }

  stop(): void {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // Ignore
      }
      this.proc = null;
    }
  }
}

export const controllerWakeService = new ControllerWakeService();
