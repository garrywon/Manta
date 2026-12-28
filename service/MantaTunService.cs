// Manta privileged TUN helper. Runs as a Windows service (LocalSystem, DemandStart)
// and exposes a narrow named-pipe protocol to the Manta Electron main process.
// Build with scripts/build-service.cjs (Windows built-in .NET Framework csc.exe).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace Manta.TunService
{
    internal static class Program
    {
        internal const string CoreSha256 = "91252a65f22b21fe9185872f38b58e793c994bd2a3749df2327612c827eef292";

        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                if (args.Length > 0 && args[0] == "install")
                    return Installer.Install(args);
                if (args.Length > 0 && args[0] == "uninstall")
                    return Installer.Uninstall(args);
                if (args.Length > 0 && args[0] == "run-standalone")
                    return Standalone.Run(args);

                var options = ServiceOptions.Parse(args);
                if (options.ServiceName == null || options.PipeName == null || options.ExpectedExe == null || options.OwnerSid == null)
                {
                    Log("service start arguments are incomplete");
                    return 1;
                }
                options.ResolveCorePath();
                options.Validate();
                ServiceBase.Run(new MantaService(options));
                return 0;
            }
            catch (Exception error)
            {
                Log("fatal: " + error);
                return 1;
            }
        }

        internal static void Log(string message)
        {
            try
            {
                string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Manta");
                Directory.CreateDirectory(dir);
                string file = Path.Combine(dir, "tun-service.log");
                lock (LogLock)
                {
                    var info = new FileInfo(file);
                    if (info.Exists && info.Length > 524288) File.WriteAllText(file, "");
                    File.AppendAllText(file, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) + " " + message + Environment.NewLine);
                }
            }
            catch
            {
                // Logging must never interfere with the service.
            }
        }

        private static readonly object LogLock = new object();
        internal static bool IsElevated()
        {
            using (var identity = WindowsIdentity.GetCurrent())
            {
                return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
            }
        }
    }

    internal sealed class ServiceOptions
    {
        public string ServiceName;
        public string OwnerSid;
        public string ExpectedExe;
        public string PipeName;
        public string CorePath;
        public string CoreSource;

        public static ServiceOptions Parse(string[] args)
        {
            var options = new ServiceOptions();
            for (int i = 0; i < args.Length; i++)
            {
                string key = args[i];
                if (!key.StartsWith("--", StringComparison.Ordinal)) continue;
                if (i + 1 >= args.Length) throw new ArgumentException("Missing value for " + key);
                string value = args[++i];
                switch (key)
                {
                    case "--service-name": options.ServiceName = value; break;
                    case "--owner-sid": options.OwnerSid = value; break;
                    case "--expected-exe": options.ExpectedExe = value; break;
                    case "--pipe-name": options.PipeName = value; break;
                    case "--core-path": options.CorePath = value; break;
                    case "--core-source": options.CoreSource = value; break;
                    default: throw new ArgumentException("Unknown option " + key);
                }
            }
            return options;
        }

        public void ResolveCorePath()
        {
            if (!String.IsNullOrEmpty(CorePath)) return;
            string exe = System.Reflection.Assembly.GetExecutingAssembly().Location;
            CorePath = Path.Combine(Path.GetDirectoryName(exe), "mihomo.exe");
        }

        public void Validate()
        {
            if (!String.IsNullOrEmpty(ServiceName) && !Regex.IsMatch(ServiceName, "^MantaTun-[a-f0-9]{8}$"))
                throw new ArgumentException("Invalid service name");
            if (!String.IsNullOrEmpty(PipeName) && !Regex.IsMatch(PipeName, "^MantaTunCtl-[a-f0-9]{16}$"))
                throw new ArgumentException("Invalid pipe name");
            if (!String.IsNullOrEmpty(OwnerSid)) new SecurityIdentifier(OwnerSid);
            if (!String.IsNullOrEmpty(ExpectedExe))
            {
                if (ExpectedExe.IndexOf('"') >= 0 || !Path.IsPathRooted(ExpectedExe))
                    throw new ArgumentException("Invalid client executable path");
            }
            if (!String.IsNullOrEmpty(CorePath))
            {
                if (CorePath.IndexOf('"') >= 0 || !Path.IsPathRooted(CorePath))
                    throw new ArgumentException("Invalid core path");
            }
            if (!String.IsNullOrEmpty(CoreSource))
            {
                if (CoreSource.IndexOf('"') >= 0 || !Path.IsPathRooted(CoreSource))
                    throw new ArgumentException("Invalid core source path");
            }
        }
    }

    internal sealed class MantaService : ServiceBase
    {
        private readonly ServiceOptions options;
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private Thread workerThread;

        public MantaService(ServiceOptions options)
        {
            this.options = options;
            ServiceName = options.ServiceName;
            CanStop = true;
            CanShutdown = true;
            AutoLog = false;
        }

        protected override void OnStart(string[] args)
        {
            var worker = new Worker(options, stopEvent, RequestStop);
            workerThread = new Thread(delegate()
            {
                try { worker.Run(); }
                catch (Exception error) { Program.Log("worker failed: " + error); }
            });
            workerThread.IsBackground = true;
            workerThread.Start();
        }

        public void RequestStop()
        {
            // Do not call Stop() directly from the worker thread: OnStop joins it.
            ThreadPool.QueueUserWorkItem(delegate(object state)
            {
                try { Stop(); }
                catch (Exception error) { Program.Log("self stop failed: " + error.Message); }
            });
        }

        protected override void OnStop()
        {
            stopEvent.Set();
            try { if (workerThread != null) workerThread.Join(5000); }
            catch { }
        }

        protected override void OnShutdown()
        {
            OnStop();
            base.OnShutdown();
        }
    }

    internal static class Standalone
    {
        public static int Run(string[] args)
        {
            var options = ServiceOptions.Parse(args);
            if (String.IsNullOrEmpty(options.OwnerSid))
            {
                using (var identity = WindowsIdentity.GetCurrent())
                    options.OwnerSid = identity.User.Value;
            }
            if (String.IsNullOrEmpty(options.ExpectedExe))
                throw new ArgumentException("Standalone mode requires --expected-exe");
            if (String.IsNullOrEmpty(options.PipeName))
                throw new ArgumentException("Standalone mode requires --pipe-name");
            if (String.IsNullOrEmpty(options.CorePath))
                throw new ArgumentException("Standalone mode requires --core-path");
            options.Validate();
            var stopEvent = new ManualResetEvent(false);
            var worker = new Worker(options, stopEvent, delegate() { stopEvent.Set(); });
            worker.Run();
            return 0;
        }
    }

    internal sealed class Worker
    {
        private readonly ServiceOptions options;
        private readonly ManualResetEvent stopEvent;
        private readonly Action requestStop;
        private DateTime lastActivity = DateTime.UtcNow;

        public Worker(ServiceOptions options, ManualResetEvent stopEvent, Action requestStop)
        {
            this.options = options;
            this.stopEvent = stopEvent;
            this.requestStop = requestStop;
        }

        public void Run()
        {
            PipeSecurity security = BuildPipeSecurity(options.OwnerSid);
            while (!stopEvent.WaitOne(0))
            {
                NamedPipeServerStream pipe = null;
                try
                {
                    pipe = new NamedPipeServerStream(
                        options.PipeName, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                        PipeOptions.Asynchronous, 65536, 65536, security);
                    var wait = pipe.WaitForConnectionAsync();
                    while (!wait.Wait(150))
                    {
                        if (stopEvent.WaitOne(0) || IsIdleExpired()) return;
                    }
                    if (stopEvent.WaitOne(0)) return;
                    if (!wait.IsCompleted || wait.IsFaulted || !pipe.IsConnected) continue;
                    HandleConnection(pipe);
                    lastActivity = DateTime.UtcNow;
                }
                catch (Exception error)
                {
                    if (!stopEvent.WaitOne(0)) Program.Log("pipe loop: " + error.Message);
                }
                finally
                {
                    if (pipe != null) pipe.Dispose();
                }
            }
        }

        private bool IsIdleExpired()
        {
            if ((DateTime.UtcNow - lastActivity).TotalMilliseconds <= IdleTimeoutMs) return false;
            stopEvent.Set();
            if (requestStop != null) requestStop();
            return true;
        }

        private const int IdleTimeoutMs = 300000;

        private static PipeSecurity BuildPipeSecurity(string ownerSid)
        {
            var security = new PipeSecurity();
            security.AddAccessRule(new PipeAccessRule(
                new SecurityIdentifier(ownerSid), PipeAccessRights.FullControl, AccessControlType.Allow));
            security.AddAccessRule(new PipeAccessRule(
                new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
            security.AddAccessRule(new PipeAccessRule(
                new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
            return security;
        }

        private void HandleConnection(NamedPipeServerStream pipe)
        {
            uint clientPid;
            if (!Native.GetNamedPipeClientProcessId(pipe.SafePipeHandle, out clientPid)) return;
            string image;
            try
            {
                using (var client = Process.GetProcessById((int)clientPid))
                    image = Path.GetFullPath(client.MainModule.FileName);
            }
            catch { return; }
            if (!String.Equals(image, Path.GetFullPath(options.ExpectedExe), StringComparison.OrdinalIgnoreCase)) return;

            string line = ReadLine(pipe, 5000);
            if (String.IsNullOrEmpty(line)) return;
            if (line == "PING")
            {
                WriteAscii(pipe, "PONG\n");
                return;
            }
            if (line == "SHUTDOWN")
            {
                WriteAscii(pipe, "OK\n");
                stopEvent.Set();
                if (requestStop != null) requestStop();
                return;
            }
            if (!line.StartsWith("START ", StringComparison.Ordinal))
            {
                WriteAscii(pipe, "ERR\n");
                return;
            }
            string[] parts = line.Split(' ');
            if (parts.Length != 4)
            {
                WriteAscii(pipe, "ERR\n");
                return;
            }
            int control, port;
            if (!Int32.TryParse(parts[2], NumberStyles.None, CultureInfo.InvariantCulture, out control) ||
                !Int32.TryParse(parts[3], NumberStyles.None, CultureInfo.InvariantCulture, out port) ||
                control < 1 || control > 65535 || port < 1 || port > 65535)
            {
                WriteAscii(pipe, "ERR\n");
                return;
            }
            string homePath;
            try
            {
                homePath = Encoding.UTF8.GetString(Convert.FromBase64String(parts[1]));
                if (homePath.IndexOf('"') >= 0 || !Path.IsPathRooted(homePath)) throw new FormatException();
                homePath = Path.GetFullPath(homePath);
            }
            catch
            {
                WriteAscii(pipe, "ERR\n");
                return;
            }
            if (!String.Equals(Path.GetFileName(homePath), "proxy-core", StringComparison.OrdinalIgnoreCase) ||
                !Directory.Exists(homePath))
            {
                WriteAscii(pipe, "ERR\n");
                return;
            }
            RunCoreSession(pipe, homePath, control, port);
        }

        private void RunCoreSession(NamedPipeServerStream pipe, string homePath, int control, int port)
        {
            IntPtr job = IntPtr.Zero;
            Process core = null;
            try
            {
                VerifyCore();
                string secret = RandomSecret();
                job = Native.CreateJob();
                if (job == IntPtr.Zero) throw new InvalidOperationException("Cannot create TUN job");

                string config = "{\"external-controller\":\"127.0.0.1:" + control.ToString(CultureInfo.InvariantCulture) +
                    "\",\"secret\":\"" + secret + "\",\"allow-lan\":false,\"mixed-port\":" + port.ToString(CultureInfo.InvariantCulture) +
                    ",\"bind-address\":\"127.0.0.1\",\"log-level\":\"silent\",\"geo-auto-update\":false,\"mode\":\"rule\"," +
                    "\"rules\":[\"MATCH,REJECT\"],\"tun\":{\"enable\":false}}";
                var start = new ProcessStartInfo();
                start.FileName = options.CorePath;
                start.Arguments = "-d \"" + homePath + "\"";
                start.WorkingDirectory = Path.GetDirectoryName(options.CorePath);
                start.UseShellExecute = false;
                start.CreateNoWindow = true;
                var keys = new List<string>();
                foreach (string key in start.EnvironmentVariables.Keys) keys.Add(key);
                foreach (string key in keys)
                {
                    if (Regex.IsMatch(key, "^(CLASH_|MIHOMO_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|GODEBUG$)", RegexOptions.IgnoreCase))
                        start.EnvironmentVariables.Remove(key);
                }
                start.EnvironmentVariables["CLASH_CONFIG_STRING"] =
                    Convert.ToBase64String(Encoding.UTF8.GetBytes(config));
                core = Process.Start(start);
                if (core == null) throw new InvalidOperationException("Cannot start core");
                if (!Native.AssignProcessToJobObject(job, core.Handle))
                    throw new InvalidOperationException("Cannot monitor core process");

                WriteAscii(pipe, core.Id.ToString(CultureInfo.InvariantCulture) + " " + secret + "\n");

                var buffer = new byte[1];
                var readTask = pipe.ReadAsync(buffer, 0, 1);
                while (!core.HasExited && !stopEvent.WaitOne(0))
                {
                    try
                    {
                        if (readTask.Wait(100)) break;
                    }
                    catch { break; }
                }
            }
            catch (Exception error)
            {
                Program.Log("core session: " + error.Message);
                try { WriteAscii(pipe, "ERR\n"); } catch { }
            }
            finally
            {
                try
                {
                    if (core != null)
                    {
                        try { if (!core.HasExited) { core.Kill(); core.WaitForExit(4000); } }
                        catch { }
                        core.Dispose();
                    }
                }
                finally
                {
                    if (job != IntPtr.Zero) Native.CloseHandle(job);
                }
            }
        }

        private void VerifyCore()
        {
            using (var sha = SHA256.Create())
            using (var stream = File.OpenRead(options.CorePath))
            {
                byte[] digest = sha.ComputeHash(stream);
                string text = BitConverter.ToString(digest).Replace("-", "").ToLowerInvariant();
                if (!String.Equals(text, Program.CoreSha256, StringComparison.Ordinal))
                    throw new InvalidOperationException("Core checksum mismatch");
            }
        }

        private static string RandomSecret()
        {
            byte[] bytes = new byte[32];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        }

        private static string ReadLine(NamedPipeServerStream pipe, int timeoutMs)
        {
            var builder = new StringBuilder();
            var buffer = new byte[4096];
            var deadline = Environment.TickCount + timeoutMs;
            while (builder.ToString().IndexOf('\n') < 0)
            {
                int remaining = deadline - Environment.TickCount;
                if (remaining <= 0) return null;
                var task = pipe.ReadAsync(buffer, 0, buffer.Length);
                try { if (!task.Wait(remaining)) return null; }
                catch { return null; }
                int count = task.Result;
                if (count <= 0) return null;
                builder.Append(Encoding.UTF8.GetString(buffer, 0, count));
                if (builder.Length > 4096) return null;
            }
            string text = builder.ToString();
            return text.Substring(0, text.IndexOf('\n')).Trim();
        }

        private static void WriteAscii(NamedPipeServerStream pipe, string text)
        {
            byte[] bytes = Encoding.ASCII.GetBytes(text);
            pipe.Write(bytes, 0, bytes.Length);
            pipe.Flush();
        }
    }

    internal static class Native
    {
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr CreateJobObject(IntPtr attributes, string name);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(IntPtr job, int infoClass, byte[] info, int length);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CloseHandle(IntPtr handle);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint clientProcessId);

        public static IntPtr CreateJob()
        {
            IntPtr job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) return IntPtr.Zero;
            byte[] data = new byte[IntPtr.Size == 8 ? 144 : 112];
            BitConverter.GetBytes((uint)0x2000).CopyTo(data, 16); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            if (!SetInformationJobObject(job, 9, data, data.Length))
            {
                CloseHandle(job);
                return IntPtr.Zero;
            }
            return job;
        }
    }

    internal static class Elevation
    {
        public static int Run(string[] args)
        {
            try
            {
                string exe = Process.GetCurrentProcess().MainModule.FileName;
                var list = new List<string>(args);
                bool hasOwner = false;
                for (int i = 0; i < list.Count; i++)
                {
                    if (list[i] == "--owner-sid") hasOwner = true;
                    if (list[i].IndexOf('"') >= 0) return 3;
                }
                if (!hasOwner && args.Length > 0 && args[0] == "install")
                {
                    using (var identity = WindowsIdentity.GetCurrent())
                    {
                        list.Add("--owner-sid");
                        list.Add(identity.User.Value);
                    }
                }
                var builder = new StringBuilder();
                for (int i = 0; i < list.Count; i++)
                {
                    if (i > 0) builder.Append(' ');
                    builder.Append('"').Append(list[i]).Append('"');
                }
                var start = new ProcessStartInfo();
                start.FileName = exe;
                start.Arguments = builder.ToString();
                start.UseShellExecute = true;
                start.Verb = "runas";
                start.WindowStyle = ProcessWindowStyle.Hidden;
                using (var child = Process.Start(start))
                {
                    if (child == null) return 2;
                    child.WaitForExit();
                    return child.ExitCode;
                }
            }
            catch (System.ComponentModel.Win32Exception error)
            {
                return error.NativeErrorCode == 1223 ? 1223 : 2;
            }
        }
    }

    internal static class InstallerPaths
    {
        public static string InstallDir(string serviceName)
        {
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            return Path.Combine(Path.Combine(Path.Combine(programFiles, "Manta"), "TunService"), serviceName);
        }
    }

    internal static class Installer
    {
        public static int Install(string[] args)
        {
            if (!Program.IsElevated()) return Elevation.Run(args);
            ServiceOptions options;
            try { options = ServiceOptions.Parse(args); }
            catch (Exception error) { Program.Log("install arguments: " + error.Message); return 3; }
            if (String.IsNullOrEmpty(options.OwnerSid))
            {
                using (var identity = WindowsIdentity.GetCurrent()) options.OwnerSid = identity.User.Value;
            }
            if (String.IsNullOrEmpty(options.ServiceName) || String.IsNullOrEmpty(options.OwnerSid) ||
                String.IsNullOrEmpty(options.ExpectedExe) || String.IsNullOrEmpty(options.PipeName) ||
                String.IsNullOrEmpty(options.CoreSource))
            {
                Program.Log("install arguments are incomplete");
                return 3;
            }
            try { options.Validate(); }
            catch (Exception error) { Program.Log("install validation: " + error.Message); return 3; }

            string sourceExe = System.Reflection.Assembly.GetExecutingAssembly().Location;
            string installDir = InstallerPaths.InstallDir(options.ServiceName);
            string targetExe = Path.Combine(installDir, "manta-tun-service.exe");
            string targetCore = Path.Combine(installDir, "mihomo.exe");
            try
            {
                if (!File.Exists(options.CoreSource) || !MatchesHash(options.CoreSource, Program.CoreSha256))
                {
                    Program.Log("install core source is missing or invalid");
                    return 4;
                }
                if (!File.Exists(sourceExe)) return 4;

                ServiceControl.StopAndDelete(options.ServiceName);
                if (Directory.Exists(installDir)) DeleteDirectoryWithRetry(installDir);
                Directory.CreateDirectory(installDir);
                SecureDirectory(installDir);
                if (!String.Equals(Path.GetFullPath(sourceExe), Path.GetFullPath(targetExe), StringComparison.OrdinalIgnoreCase))
                    File.Copy(sourceExe, targetExe, true);
                File.Copy(options.CoreSource, targetCore, true);
                if (!MatchesHash(targetExe, Sha256Of(sourceExe)) || !MatchesHash(targetCore, Program.CoreSha256))
                    throw new InvalidOperationException("Installed files checksum mismatch");

                string binaryPath = "\"" + targetExe + "\" --service-name " + options.ServiceName +
                    " --owner-sid " + options.OwnerSid + " --expected-exe \"" + options.ExpectedExe +
                    "\" --pipe-name " + options.PipeName;
                ServiceControl.CreateAndStart(options.ServiceName, binaryPath, options.OwnerSid);
                return 0;
            }
            catch (Exception error)
            {
                Program.Log("install failed: " + error);
                return 5;
            }
        }

        public static int Uninstall(string[] args)
        {
            if (!Program.IsElevated()) return Elevation.Run(args);
            ServiceOptions options;
            try { options = ServiceOptions.Parse(args); }
            catch (Exception error) { Program.Log("uninstall arguments: " + error.Message); return 3; }
            if (String.IsNullOrEmpty(options.ServiceName))
            {
                Program.Log("uninstall service name is missing");
                return 3;
            }
            try { options.Validate(); }
            catch (Exception error) { Program.Log("uninstall validation: " + error.Message); return 3; }
            try
            {
                ServiceControl.StopAndDelete(options.ServiceName);
                string installDir = InstallerPaths.InstallDir(options.ServiceName);
                if (Directory.Exists(installDir)) DeleteDirectoryWithRetry(installDir);
                return 0;
            }
            catch (Exception error)
            {
                Program.Log("uninstall failed: " + error);
                return 5;
            }
        }

        private static void SecureDirectory(string directory)
        {
            var inherit = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
            DirectorySecurity security = Directory.GetAccessControl(directory);
            security.SetAccessRuleProtection(true, false);
            security.AddAccessRule(new FileSystemAccessRule(
                new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null),
                FileSystemRights.FullControl, inherit, PropagationFlags.None, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(
                new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null),
                FileSystemRights.FullControl, inherit, PropagationFlags.None, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(
                new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null),
                FileSystemRights.ReadAndExecute, inherit, PropagationFlags.None, AccessControlType.Allow));
            Directory.SetAccessControl(directory, security);
        }

        private static void DeleteDirectoryWithRetry(string directory)
        {
            Exception last = null;
            for (int i = 0; i < 20; i++)
            {
                try
                {
                    if (Directory.Exists(directory)) Directory.Delete(directory, true);
                    return;
                }
                catch (Exception error)
                {
                    last = error;
                    Thread.Sleep(200);
                }
            }
            if (last != null) throw last;
        }

        private static bool MatchesHash(string path, string expected)
        {
            try { return String.Equals(Sha256Of(path), expected, StringComparison.OrdinalIgnoreCase); }
            catch { return false; }
        }

        private static string Sha256Of(string path)
        {
            using (var sha = SHA256.Create())
            using (var stream = File.OpenRead(path))
                return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }
    }

    internal static class ServiceControl
    {
        private const uint SC_MANAGER_CONNECT = 0x0001;
        private const uint SC_MANAGER_CREATE_SERVICE = 0x0002;
        private const uint SERVICE_QUERY_STATUS = 0x0004;
        private const uint SERVICE_START = 0x0010;
        private const uint SERVICE_STOP = 0x0020;
        private const uint SERVICE_DELETE = 0x10000;
        private const uint SERVICE_ALL_ACCESS = 0xF01FF;
        private const uint SERVICE_WIN32_OWN_PROCESS = 0x10;
        private const uint SERVICE_DEMAND_START = 0x3;
        private const uint SERVICE_ERROR_NORMAL = 0x1;
        private const uint SERVICE_CONTROL_STOP = 0x1;
        private const uint DACL_SECURITY_INFORMATION = 0x4;
        private const int ERROR_SERVICE_DOES_NOT_EXIST = 1060;
        private const int ERROR_SERVICE_ALREADY_RUNNING = 1056;
        private const int ERROR_SERVICE_MARKED_FOR_DELETE = 1072;
        private const uint SERVICE_STOPPED = 1;
        private const uint SERVICE_RUNNING = 4;

        [StructLayout(LayoutKind.Sequential)]
        private struct SERVICE_STATUS
        {
            public uint dwServiceType;
            public uint dwCurrentState;
            public uint dwControlsAccepted;
            public uint dwWin32ExitCode;
            public uint dwServiceSpecificExitCode;
            public uint dwCheckPoint;
            public uint dwWaitHint;
        }

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr OpenSCManager(string machineName, string databaseName, uint desiredAccess);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr OpenService(IntPtr manager, string serviceName, uint desiredAccess);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateService(IntPtr manager, string serviceName, string displayName,
            uint desiredAccess, uint serviceType, uint startType, uint errorControl, string binaryPathName,
            string loadOrderGroup, IntPtr tagId, string dependencies, string startName, string password);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool StartService(IntPtr service, int numArgs, IntPtr argVectors);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool ControlService(IntPtr service, uint control, out SERVICE_STATUS status);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool QueryServiceStatus(IntPtr service, out SERVICE_STATUS status);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool DeleteService(IntPtr service);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool CloseServiceHandle(IntPtr service);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool SetServiceObjectSecurity(IntPtr service, uint securityInformation, IntPtr descriptor);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl,
            uint revision, out IntPtr descriptor, out uint size);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr LocalFree(IntPtr memory);

        public static bool StopAndDelete(string name)
        {
            IntPtr manager = OpenSCManager(null, null, SC_MANAGER_CONNECT);
            if (manager == IntPtr.Zero) throw Win32("OpenSCManager");
            try
            {
                IntPtr service = OpenService(manager, name, SERVICE_STOP | SERVICE_QUERY_STATUS | SERVICE_DELETE);
                if (service == IntPtr.Zero)
                {
                    int code = Marshal.GetLastWin32Error();
                    if (code == ERROR_SERVICE_DOES_NOT_EXIST) return false;
                    throw new System.ComponentModel.Win32Exception(code, "OpenService");
                }
                try
                {
                    SERVICE_STATUS status;
                    if (QueryServiceStatus(service, out status) && status.dwCurrentState != SERVICE_STOPPED)
                    {
                        SERVICE_STATUS ignored;
                        if (!ControlService(service, SERVICE_CONTROL_STOP, out ignored))
                        {
                            int code = Marshal.GetLastWin32Error();
                            if (code != ERROR_SERVICE_DOES_NOT_EXIST && code != 1062)
                                throw new System.ComponentModel.Win32Exception(code, "ControlService");
                        }
                        WaitState(service, SERVICE_STOPPED, 10000);
                    }
                    if (!DeleteService(service))
                    {
                        int code = Marshal.GetLastWin32Error();
                        if (code != ERROR_SERVICE_DOES_NOT_EXIST && code != ERROR_SERVICE_MARKED_FOR_DELETE)
                            throw new System.ComponentModel.Win32Exception(code, "DeleteService");
                    }
                }
                finally { CloseServiceHandle(service); }
            }
            finally { CloseServiceHandle(manager); }
            WaitDeleted(name, 5000);
            return true;
        }

        public static void CreateAndStart(string name, string binaryPath, string ownerSid)
        {
            IntPtr manager = OpenSCManager(null, null, SC_MANAGER_CONNECT | SC_MANAGER_CREATE_SERVICE);
            if (manager == IntPtr.Zero) throw Win32("OpenSCManager");
            try
            {
                IntPtr service = IntPtr.Zero;
                int deadline = Environment.TickCount + 5000;
                while (true)
                {
                    service = CreateService(manager, name, "Manta TUN Service", SERVICE_ALL_ACCESS,
                        SERVICE_WIN32_OWN_PROCESS, SERVICE_DEMAND_START, SERVICE_ERROR_NORMAL,
                        binaryPath, null, IntPtr.Zero, null, null, null);
                    if (service != IntPtr.Zero) break;
                    int code = Marshal.GetLastWin32Error();
                    if (code == ERROR_SERVICE_MARKED_FOR_DELETE && Environment.TickCount < deadline)
                    {
                        Thread.Sleep(100);
                        continue;
                    }
                    throw new System.ComponentModel.Win32Exception(code, "CreateService");
                }
                try
                {
                    SetDacl(service, ownerSid);
                    if (!StartService(service, 0, IntPtr.Zero))
                    {
                        int code = Marshal.GetLastWin32Error();
                        if (code != ERROR_SERVICE_ALREADY_RUNNING)
                            throw new System.ComponentModel.Win32Exception(code, "StartService");
                    }
                    WaitState(service, SERVICE_RUNNING, 5000);
                }
                finally { CloseServiceHandle(service); }
            }
            finally { CloseServiceHandle(manager); }
        }

        private static void SetDacl(IntPtr service, string ownerSid)
        {
            string sddl = "D:(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;RPWPCRLCLOCCSWRC;;;" + ownerSid + ")";
            IntPtr descriptor;
            uint size;
            if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, out descriptor, out size))
                throw Win32("ConvertStringSecurityDescriptor");
            try
            {
                if (!SetServiceObjectSecurity(service, DACL_SECURITY_INFORMATION, descriptor))
                    throw Win32("SetServiceObjectSecurity");
            }
            finally { LocalFree(descriptor); }
        }

        private static void WaitState(IntPtr service, uint target, int timeoutMs)
        {
            int deadline = Environment.TickCount + timeoutMs;
            while (true)
            {
                SERVICE_STATUS status;
                if (!QueryServiceStatus(service, out status)) throw Win32("QueryServiceStatus");
                if (status.dwCurrentState == target) return;
                if (Environment.TickCount >= deadline) throw new System.TimeoutException("Service state timeout");
                Thread.Sleep(100);
            }
        }

        private static void WaitDeleted(string name, int timeoutMs)
        {
            int deadline = Environment.TickCount + timeoutMs;
            while (Environment.TickCount < deadline)
            {
                IntPtr manager = OpenSCManager(null, null, SC_MANAGER_CONNECT);
                if (manager == IntPtr.Zero) return;
                try
                {
                    IntPtr service = OpenService(manager, name, SERVICE_QUERY_STATUS);
                    if (service == IntPtr.Zero)
                    {
                        if (Marshal.GetLastWin32Error() == ERROR_SERVICE_DOES_NOT_EXIST) return;
                    }
                    else CloseServiceHandle(service);
                }
                finally { CloseServiceHandle(manager); }
                Thread.Sleep(100);
            }
        }

        private static System.ComponentModel.Win32Exception Win32(string operation)
        {
            return new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), operation);
        }
    }
}
