using System;
using System.Runtime.InteropServices;

static class WidgetCorners
{
    const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
    const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
    const int DWMWCP_ROUND = 2;
    const int WCA_ACCENT_POLICY = 19;
    const int ACCENT_ENABLE_ACRYLICBLURBEHIND = 4;

    [StructLayout(LayoutKind.Sequential)]
    struct CompositionAttribute
    {
        public int Attribute;
        public IntPtr Data;
        public UIntPtr Size;
    }

    [DllImport("user32.dll")]
    static extern bool SetWindowCompositionAttribute(IntPtr hwnd, ref CompositionAttribute attribute);

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    static int Main(string[] args)
    {
        long handle;
        uint owner, pid;
        if (args.Length != 3 || !long.TryParse(args[0], out handle) ||
            !uint.TryParse(args[1], out owner)) return 1;

        var hwnd = new IntPtr(handle);
        if (GetWindowThreadProcessId(hwnd, out pid) == 0 || pid != owner) return 1;
        // Let DWM clip both the glass and its native border to one 8 DIP
        // curve. A second rounded layer would expose acrylic at the corners.
        int darkFrame = 0;
        DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref darkFrame, sizeof(int));
        int preference = DWMWCP_ROUND;
        int result = DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref preference, sizeof(int));
        if (result != 0) return result;

        // DWM mixes in the tint even at minimum alpha.
        int tint = args[2] == "--dark" ? 0x01191919 : 0x01ffffff;
        int[] policy = { ACCENT_ENABLE_ACRYLICBLURBEHIND, 0, tint, 0 };
        int bytes = policy.Length * sizeof(int);
        var accent = new CompositionAttribute {
            Attribute = WCA_ACCENT_POLICY, Data = Marshal.AllocHGlobal(bytes), Size = (UIntPtr)bytes
        };
        try {
            Marshal.Copy(policy, 0, accent.Data, policy.Length);
            return SetWindowCompositionAttribute(hwnd, ref accent) ? 0 : 1;
        } catch (EntryPointNotFoundException) { return 1; }
        finally { Marshal.FreeHGlobal(accent.Data); }
    }
}
