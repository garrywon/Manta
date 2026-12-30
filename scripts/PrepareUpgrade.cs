using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;

// Runs from the installer's temporary directory, never from the tree being replaced.
static class PrepareUpgrade
{
    const uint WM_QUERYENDSESSION = 0x11, ENDSESSION_CLOSEAPP = 1;
    const uint SMTO_ABORTIFHUNG = 2, WM_KEYDOWN = 0x100;
    const int GWL_EXSTYLE = -20, WS_EX_TOPMOST = 8, VK_CONTROL = 0x11, VK_LCONTROL = 0xA2;
    delegate bool WindowCallback(IntPtr hwnd, IntPtr state);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback, IntPtr state);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint message, IntPtr w, IntPtr l,
        uint flags, uint timeout, out IntPtr result);

    // MainWindowHandle overlooks windows hidden in the notification area.
    static IntPtr FindWindow(int processId)
    {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hwnd, IntPtr unused) {
            int pid;
            GetWindowThreadProcessId(hwnd, out pid);
            // Always-on-top traffic windows share the main window's title.
            if (pid != processId || (GetWindowLong(hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0) return true;
            var name = new StringBuilder(128);
            GetClassName(hwnd, name, name.Capacity);
            if (!name.ToString().StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal)) return true;
            GetWindowText(hwnd, name, name.Capacity);
            if (name.ToString() != "Manta") return true;
            found = hwnd;
            return false;
        }, IntPtr.Zero);
        return found;
    }

    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
    [DllImport("user32.dll")] static extern bool GetKeyboardState([Out] byte[] state);
    [DllImport("user32.dll")] static extern bool SetKeyboardState(byte[] state);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

    // 1.2 only handles Ctrl+Q. Address that shortcut directly to Manta's
    // window. Electron ignores keyboard messages while hidden in the tray.
    static void LegacyQuit(IntPtr hwnd, Process process, string executable)
    {
        // Use 1.2's single-instance activation to restore its hidden renderer.
        // Never launch an existing install with elevated installer privileges.
        if (!IsWindowVisible(hwnd) || GetForegroundWindow() != hwnd) {
            if (new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator)
                || process.HasExited) return;
            using (var activation = Process.Start(new ProcessStartInfo(executable) {
                WorkingDirectory = Path.GetDirectoryName(executable), UseShellExecute = false
            })) {
                if (!activation.WaitForExit(5000)) return;
            }
        }
        int owner;
        uint target = GetWindowThreadProcessId(hwnd, out owner);
        uint current = GetCurrentThreadId();
        if (process.HasExited || owner != process.Id || !IsWindowVisible(hwnd) ||
            !AttachThreadInput(current, target, true)) return;
        try {
            var saved = new byte[256];
            if (!GetKeyboardState(saved)) return;
            var keys = new byte[256];
            keys[VK_CONTROL] = keys[VK_LCONTROL] = 0x80;
            if (!SetKeyboardState(keys)) return;
            try {
                PostMessage(hwnd, WM_KEYDOWN, (IntPtr)'Q', (IntPtr)0x00100001);
                Thread.Sleep(120);
            } finally { SetKeyboardState(saved); }
        } finally { AttachThreadInput(current, target, false); }
    }

    static void RequestQuit(IntPtr hwnd, Process process, string executable)
    {
        var version = FileVersionInfo.GetVersionInfo(executable);
        if (version.ProductName == "Manta" && version.FileMajorPart == 1 && version.FileMinorPart < 3) {
            LegacyQuit(hwnd, process, executable);
            return;
        }
        // Manta's query-session-end handler calls app.quit(), which awaits
        // vpn.shutdown() and the TUN helper before allowing Electron to exit.
        IntPtr ignored;
        SendMessageTimeout(hwnd, WM_QUERYENDSESSION, IntPtr.Zero, (IntPtr)ENDSESSION_CLOSEAPP,
            SMTO_ABORTIFHUNG, 2000, out ignored);
    }

    static bool InUse(string filename)
    {
        if (!File.Exists(filename)) return false;
        try {
            using (File.Open(filename, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) {}
            return false;
        } catch (IOException) { return true; }
    }

    static int Prepare(string directory)
    {
        string executable = Path.GetFullPath(Path.Combine(directory, "Manta.exe"));
        if (!File.Exists(executable)) return 0;
        int session = Process.GetCurrentProcess().SessionId;
        bool requested = false;
        var clock = Stopwatch.StartNew();
        do {
            bool running = false;
            foreach (var process in Process.GetProcessesByName("Manta")) {
                using (process) {
                    try {
                        if (process.SessionId != session ||
                            !String.Equals(process.MainModule.FileName, executable, StringComparison.OrdinalIgnoreCase))
                            continue;
                        running = true;
                        if (requested) continue;
                        var hwnd = FindWindow(process.Id);
                        if (hwnd == IntPtr.Zero || process.HasExited) continue;
                        requested = true;
                        RequestQuit(hwnd, process, executable);
                    } catch (InvalidOperationException) { /* Process exited during enumeration. */ }
                      catch (System.ComponentModel.Win32Exception) { /* Check file access below. */ }
                }
            }
            if (!running && !InUse(executable) &&
                !InUse(Path.Combine(directory, "d3dcompiler_47.dll")) &&
                !InUse(Path.Combine(directory, @"resources\app\core\mihomo.exe")) &&
                !InUse(Path.Combine(directory, @"resources\app\electron\native\manta-tun-service.exe")))
                return 0;
            Thread.Sleep(200);
        } while (clock.ElapsedMilliseconds < 30000);
        return 1;
    }

    static int Main(string[] args)
    {
        if (args.Length != 1) return 2;
        try { return Prepare(args[0]); }
        catch (UnauthorizedAccessException) { return 3; }
        catch (Exception) { return 2; }
    }
}
