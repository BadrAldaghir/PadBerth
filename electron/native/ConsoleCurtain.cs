// PadBerth — made by : Badr Al-Daghir
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace ConsoleCurtainApp
{
    static class NativeMethods
    {
        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr SetActiveWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr SetFocus(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool AllowSetForegroundWindow(int dwProcessId);

        [DllImport("user32.dll")]
        public static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("kernel32.dll")]
        public static extern uint GetCurrentThreadId();

        [DllImport("user32.dll")]
        public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();
    }

    sealed class CurtainForm : Form
    {
        private readonly string _gameTitle;
        private readonly System.Windows.Forms.Timer _animTimer;
        private float _sweepPos = -0.35f;

        public CurtainForm(string gameTitle, Rectangle bounds)
        {
            _gameTitle = gameTitle;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            Bounds = bounds;
            BackColor = Color.FromArgb(6, 8, 13);
            TopMost = true;
            ShowInTaskbar = false;
            DoubleBuffered = true;
            Cursor = Cursors.Arrow;

            _animTimer = new System.Windows.Forms.Timer { Interval = 16 };
            _animTimer.Tick += (s, e) =>
            {
                _sweepPos += 0.025f;
                if (_sweepPos > 1.35f) _sweepPos = -0.35f;
                Invalidate(new Rectangle(
                    (Width - 320) / 2,
                    (Height / 2) + 28,
                    320,
                    14
                ));
            };
            _animTimer.Start();
        }

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW (hide from Alt+Tab)
                cp.ExStyle |= 0x00000008; // WS_EX_TOPMOST
                return cp;
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;

            // Subtle ambient radial glow in upper-right matching Console Mode backdrop
            using (var path = new GraphicsPath())
            {
                int glowW = Math.Max(600, Width / 2);
                int glowH = Math.Max(400, Height / 2);
                path.AddEllipse(Width - glowW + 120, -120, glowW, glowH);
                using (var pgb = new PathGradientBrush(path))
                {
                    pgb.CenterColor = Color.FromArgb(32, 56, 189, 248);
                    pgb.SurroundColors = new[] { Color.FromArgb(0, 6, 8, 13) };
                    g.FillPath(pgb, path);
                }
            }

            int cx = Width / 2;
            int cy = Height / 2;

            using (var subtitleFont = new Font("Segoe UI", 10.5f, FontStyle.Bold))
            using (var titleFont = new Font("Segoe UI Semibold", 22f, FontStyle.Regular))
            using (var skyBrush = new SolidBrush(Color.FromArgb(200, 125, 211, 252)))
            using (var whiteBrush = new SolidBrush(Color.FromArgb(245, 248, 250, 252)))
            using (var sf = new StringFormat { Alignment = StringAlignment.Center })
            {
                g.DrawString("RETURNING TO PADBERTH", subtitleFont, skyBrush, cx, cy - 52, sf);
                string heading = string.IsNullOrWhiteSpace(_gameTitle) ? "PadBerth" : _gameTitle;
                g.DrawString(heading, titleFont, whiteBrush, cx, cy - 22, sf);
            }

            // Sleek animated progress sweep bar
            int barW = 280;
            int barH = 5;
            int barX = cx - barW / 2;
            int barY = cy + 32;

            using (var trackBrush = new SolidBrush(Color.FromArgb(38, 255, 255, 255)))
            {
                g.FillRectangle(trackBrush, barX, barY, barW, barH);
            }

            int segW = (int)(barW * 0.38f);
            int segX = barX + (int)(barW * _sweepPos);
            int clipLeft = Math.Max(barX, segX);
            int clipRight = Math.Min(barX + barW, segX + segW);
            if (clipRight > clipLeft)
            {
                using (var grad = new LinearGradientBrush(
                    new Rectangle(clipLeft, barY, Math.Max(2, clipRight - clipLeft), barH),
                    Color.FromArgb(56, 189, 248),
                    Color.White,
                    LinearGradientMode.Horizontal))
                {
                    g.FillRectangle(grad, clipLeft, barY, clipRight - clipLeft, barH);
                }
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                _animTimer.Stop();
                _animTimer.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    static class Program
    {
        private const string READY_EVENT_NAME = "Local\\ConsoleModeCurtainCloseEvent";

        private static Dictionary<string, string> ParseArgs(string[] args)
        {
            var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var raw in args)
            {
                if (!raw.StartsWith("--")) continue;
                int eq = raw.IndexOf('=');
                if (eq > 2)
                {
                    map[raw.Substring(2, eq - 2)] = raw.Substring(eq + 1);
                }
                else
                {
                    map[raw.Substring(2)] = "1";
                }
            }
            return map;
        }

        private static HashSet<string> ParseNames(string raw)
        {
            var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrWhiteSpace(raw)) return set;
            foreach (var part in raw.Split(','))
            {
                var p = part.Trim();
                if (p.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                    p = p.Substring(0, p.Length - 4);
                if (!string.IsNullOrEmpty(p)) set.Add(p);
            }
            return set;
        }

        private static bool FindRunningGame(int targetPid, HashSet<string> names, out IntPtr visibleHwnd)
        {
            visibleHwnd = IntPtr.Zero;
            bool anyAlive = false;

            if (targetPid > 0)
            {
                try
                {
                    using (var p = Process.GetProcessById(targetPid))
                    {
                        if (!p.HasExited)
                        {
                            anyAlive = true;
                            if (p.MainWindowHandle != IntPtr.Zero && NativeMethods.IsWindowVisible(p.MainWindowHandle))
                            {
                                visibleHwnd = p.MainWindowHandle;
                                return true;
                            }
                        }
                    }
                }
                catch { }
            }

            foreach (var name in names)
            {
                Process[] list = null;
                try { list = Process.GetProcessesByName(name); } catch { }
                if (list == null) continue;
                foreach (var p in list)
                {
                    try
                    {
                        if (!p.HasExited)
                        {
                            anyAlive = true;
                            if (visibleHwnd == IntPtr.Zero &&
                                p.MainWindowHandle != IntPtr.Zero &&
                                NativeMethods.IsWindowVisible(p.MainWindowHandle))
                            {
                                visibleHwnd = p.MainWindowHandle;
                            }
                        }
                    }
                    catch { }
                    finally { p.Dispose(); }
                }
            }

            return anyAlive;
        }

        private static IntPtr FindChromiumRenderChild(IntPtr parentHwnd)
        {
            IntPtr found = IntPtr.Zero;
            NativeMethods.EnumChildWindows(parentHwnd, (child, lParam) =>
            {
                var sb = new StringBuilder(128);
                NativeMethods.GetClassName(child, sb, sb.Capacity);
                if (string.Equals(sb.ToString(), "Chrome_RenderWidgetHostHWND", StringComparison.OrdinalIgnoreCase))
                {
                    found = child;
                    return false;
                }
                return true;
            }, IntPtr.Zero);
            return found;
        }

        private static void ForceActivateWindow(IntPtr targetHwnd)
        {
            if (targetHwnd == IntPtr.Zero || !NativeMethods.IsWindow(targetHwnd)) return;

            uint targetPid;
            uint targetThread = NativeMethods.GetWindowThreadProcessId(targetHwnd, out targetPid);
            uint curThread = NativeMethods.GetCurrentThreadId();
            IntPtr fgHwnd = NativeMethods.GetForegroundWindow();
            uint fgPid;
            uint fgThread = fgHwnd != IntPtr.Zero
                ? NativeMethods.GetWindowThreadProcessId(fgHwnd, out fgPid)
                : 0;

            try { NativeMethods.AllowSetForegroundWindow(-1); } catch { }
            if (targetPid > 0)
            {
                try { NativeMethods.AllowSetForegroundWindow((int)targetPid); } catch { }
            }

            bool attachedCur = false;
            bool attachedFg = false;

            if (targetThread != 0 && curThread != targetThread)
                attachedCur = NativeMethods.AttachThreadInput(curThread, targetThread, true);
            if (fgThread != 0 && fgThread != curThread && fgThread != targetThread)
                attachedFg = NativeMethods.AttachThreadInput(fgThread, targetThread, true);

            try
            {
                NativeMethods.ShowWindow(targetHwnd, 5); // SW_SHOW
                NativeMethods.SwitchToThisWindow(targetHwnd, true);
                NativeMethods.BringWindowToTop(targetHwnd);
                NativeMethods.SetForegroundWindow(targetHwnd);
                NativeMethods.SetActiveWindow(targetHwnd);

                IntPtr renderChild = FindChromiumRenderChild(targetHwnd);
                NativeMethods.SetFocus(renderChild != IntPtr.Zero ? renderChild : targetHwnd);
            }
            catch { }
            finally
            {
                if (attachedFg) NativeMethods.AttachThreadInput(fgThread, targetThread, false);
                if (attachedCur) NativeMethods.AttachThreadInput(curThread, targetThread, false);
            }
        }

        private static bool IsSubstantialVisibleWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !NativeMethods.IsWindow(hwnd) || !NativeMethods.IsWindowVisible(hwnd))
                return false;
            NativeMethods.RECT rect;
            if (!NativeMethods.GetWindowRect(hwnd, out rect)) return false;
            return (rect.Right - rect.Left) >= 300 && (rect.Bottom - rect.Top) >= 200;
        }

        private static IntPtr FindConsoleModeWindow(Process launchedProc)
        {
            if (launchedProc != null)
            {
                try
                {
                    launchedProc.Refresh();
                    if (IsSubstantialVisibleWindow(launchedProc.MainWindowHandle))
                    {
                        return launchedProc.MainWindowHandle;
                    }
                }
                catch { }
            }

            var candidatePids = new HashSet<uint>();
            string[] procNames = { "PadBerth", "Console Mode", "electron" };
            foreach (var name in procNames)
            {
                Process[] list = null;
                try { list = Process.GetProcessesByName(name); } catch { }
                if (list == null) continue;
                foreach (var p in list)
                {
                    try
                    {
                        if (!p.HasExited)
                        {
                            candidatePids.Add((uint)p.Id);
                            if (IsSubstantialVisibleWindow(p.MainWindowHandle))
                            {
                                return p.MainWindowHandle;
                            }
                        }
                    }
                    catch { }
                    finally { p.Dispose(); }
                }
            }

            // Fallback: enumerate all visible top-level windows owned by PadBerth/Electron processes
            IntPtr found = IntPtr.Zero;
            if (candidatePids.Count > 0)
            {
                NativeMethods.EnumWindows((hwnd, lParam) =>
                {
                    if (!IsSubstantialVisibleWindow(hwnd)) return true;
                    uint pid;
                    NativeMethods.GetWindowThreadProcessId(hwnd, out pid);
                    if (candidatePids.Contains(pid))
                    {
                        found = hwnd;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);
            }
            return found;
        }

        [STAThread]
        static void Main(string[] args)
        {
            try { NativeMethods.SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            var opts = ParseArgs(args);

            // Fast focus-only mode: forces Win32 foreground + Chromium render widget focus onto PadBerth
            if (opts.ContainsKey("focus-hwnd"))
            {
                long focusLong = 0;
                if (long.TryParse(opts["focus-hwnd"], out focusLong) && focusLong != 0)
                {
                    ForceActivateWindow(new IntPtr(focusLong));
                }
                return;
            }

            // Fast signal-only mode: PadBerth calls `ConsoleCurtain.exe --signal-close` once its UI is painted
            if (opts.ContainsKey("signal-close"))
            {
                try
                {
                    using (var ev = EventWaitHandle.OpenExisting(READY_EVENT_NAME))
                    {
                        ev.Set();
                    }
                }
                catch { }
                return;
            }

            int pid = 0;
            if (opts.ContainsKey("pid")) int.TryParse(opts["pid"], out pid);
            long hwndLong = 0;
            if (opts.ContainsKey("hwnd")) long.TryParse(opts["hwnd"], out hwndLong);
            IntPtr trackedHwnd = new IntPtr(hwndLong);

            var names = ParseNames(opts.ContainsKey("names") ? opts["names"] : "");
            string relaunchExe = opts.ContainsKey("relaunch-exe") ? opts["relaunch-exe"] : "";
            string relaunchAppDir = opts.ContainsKey("relaunch-app") ? opts["relaunch-app"] : "";
            string gameId = opts.ContainsKey("game-id") ? opts["game-id"] : "";
            string gameTitle = opts.ContainsKey("game-title") ? opts["game-title"] : "";
            bool restore = !opts.ContainsKey("restore") || opts["restore"] != "0";

            int bx = 0, by = 0, bw = 0, bh = 0;
            if (opts.ContainsKey("bx")) int.TryParse(opts["bx"], out bx);
            if (opts.ContainsKey("by")) int.TryParse(opts["by"], out by);
            if (opts.ContainsKey("bw")) int.TryParse(opts["bw"], out bw);
            if (opts.ContainsKey("bh")) int.TryParse(opts["bh"], out bh);

            Rectangle curtainBounds = (bw > 0 && bh > 0)
                ? new Rectangle(bx, by, bw, bh)
                : Screen.PrimaryScreen.Bounds;

            var startedAt = DateTime.UtcNow;

            // Phase 1: Wait with near-zero CPU until the game window closes or process exits
            bool seenOnce = trackedHwnd != IntPtr.Zero;
            int startupTicks = 0;

            while (true)
            {
                if (trackedHwnd != IntPtr.Zero &&
                    NativeMethods.IsWindow(trackedHwnd) &&
                    NativeMethods.IsWindowVisible(trackedHwnd))
                {
                    seenOnce = true;
                    Thread.Sleep(75); // Ultra-fast 75ms reaction with ~0.0% CPU!
                    continue;
                }

                // Tracked HWND closed (or was unknown) — check if any matching game process still has a visible window
                IntPtr newVisibleHwnd;
                bool anyAlive = FindRunningGame(pid, names, out newVisibleHwnd);

                if (newVisibleHwnd != IntPtr.Zero)
                {
                    trackedHwnd = newVisibleHwnd;
                    seenOnce = true;
                    Thread.Sleep(75);
                    continue;
                }

                if (!anyAlive)
                {
                    if (seenOnce || startupTicks >= 200)
                    {
                        // Game exited! Break IMMEDIATELY (0ms delay!) to show dark curtain!
                        break;
                    }
                }
                else
                {
                    seenOnce = true;
                    // Game process is alive without a visible window (either quitting & saving, or recreating DX window).
                    // Wait 120ms to see if a new visible window pops up; if not, cover desktop right away!
                    Thread.Sleep(120);
                    IntPtr checkHwnd;
                    bool stillAlive = FindRunningGame(pid, names, out checkHwnd);
                    if (checkHwnd != IntPtr.Zero)
                    {
                        trackedHwnd = checkHwnd;
                        continue;
                    }
                    if (!stillAlive || trackedHwnd != IntPtr.Zero)
                    {
                        break;
                    }
                }

                startupTicks++;
                Thread.Sleep(150);
            }

            if (!restore || string.IsNullOrEmpty(relaunchExe))
            {
                return;
            }

            // Phase 2: INSTANTLY cover screen with sleek dark curtain so Windows Desktop is NEVER seen!
            bool createdNew;
            using (var readyEvent = new EventWaitHandle(false, EventResetMode.ManualReset, READY_EVENT_NAME, out createdNew))
            {
                readyEvent.Reset();

                var form = new CurtainForm(gameTitle, curtainBounds);
                form.Show();
                form.BringToFront();
                ForceActivateWindow(form.Handle);
                Application.DoEvents();

                // Grant any launched PadBerth process permission to take Windows foreground focus
                // so Windows automatically hides the bottom taskbar and accepts controller/keyboard immediately.
                try { NativeMethods.AllowSetForegroundWindow(-1); } catch { }

                // Launch PadBerth immediately while the dark curtain hides the desktop!
                int elapsedMin = Math.Max(0, (int)Math.Round((DateTime.UtcNow - startedAt).TotalMinutes));
                string extraArgs = string.IsNullOrEmpty(relaunchAppDir)
                    ? string.Format("--game-returned=\"{0}\" --elapsed={1}", gameId, elapsedMin)
                    : string.Format("\"{0}\" --game-returned=\"{1}\" --elapsed={2}", relaunchAppDir, gameId, elapsedMin);

                Process launchedProc = null;
                try
                {
                    var psi = new ProcessStartInfo
                    {
                        FileName = relaunchExe,
                        Arguments = extraArgs,
                        UseShellExecute = false
                    };
                    launchedProc = Process.Start(psi);
                    if (launchedProc != null)
                    {
                        try { NativeMethods.AllowSetForegroundWindow(launchedProc.Id); } catch { }
                    }
                }
                catch { }

                // Wait for PadBerth's fullscreen window to finish painting and signal READY_EVENT_NAME
                // (or auto-close after 9 seconds safety cap)
                var waitThread = new Thread(() =>
                {
                    readyEvent.WaitOne(9000);

                    // Wait until PadBerth's real fullscreen window is visible before handing over focus
                    IntPtr targetHwnd = IntPtr.Zero;
                    for (int attempt = 0; attempt < 50; attempt++)
                    {
                        targetHwnd = FindConsoleModeWindow(launchedProc);
                        if (targetHwnd != IntPtr.Zero) break;
                        Thread.Sleep(30);
                    }
                    // Allow Electron's first painted frame to settle
                    Thread.Sleep(80);

                    try
                    {
                        if (!form.IsDisposed)
                        {
                            form.BeginInvoke((Action)(() =>
                            {
                                // Transfer Win32 foreground + Chromium render widget focus directly to PadBerth
                                // so controller & keyboard work on the very first press with ZERO mouse click needed!
                                form.TopMost = false;
                                if (targetHwnd == IntPtr.Zero)
                                {
                                    targetHwnd = FindConsoleModeWindow(launchedProc);
                                }
                                if (targetHwnd != IntPtr.Zero)
                                {
                                    ForceActivateWindow(targetHwnd);
                                }
                                form.Hide();
                            }));
                        }
                    }
                    catch { }

                    // Verify PadBerth kept foreground after the curtain hid; re-assert once if needed
                    Thread.Sleep(110);
                    if (targetHwnd == IntPtr.Zero)
                    {
                        targetHwnd = FindConsoleModeWindow(launchedProc);
                    }
                    if (targetHwnd != IntPtr.Zero)
                    {
                        ForceActivateWindow(targetHwnd);
                    }

                    try
                    {
                        if (!form.IsDisposed)
                        {
                            form.BeginInvoke((Action)(() =>
                            {
                                form.Close();
                                Application.ExitThread();
                            }));
                        }
                    }
                    catch { }
                });
                waitThread.IsBackground = true;
                waitThread.Start();

                Application.Run(form);
            }
        }
    }
}
