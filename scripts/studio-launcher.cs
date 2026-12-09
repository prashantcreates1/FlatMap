using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;

[assembly: AssemblyTitle("FlatMap")]
[assembly: AssemblyProduct("FlatMap")]
[assembly: AssemblyCompany("Prashant Nighojakar")]
[assembly: AssemblyCopyright("Copyright © Prashant Nighojakar")]
[assembly: AssemblyDescription("Interactive property tours, inventory and sales studio")]
[assembly: AssemblyVersion("0.3.4.0")]
[assembly: AssemblyFileVersion("0.3.4.0")]

internal static class StudioLauncher
{
    private const string Product = "FlatMap";

    private static int Main(string[] args)
    {
        bool fresh = Array.IndexOf(args, "--fresh-smoke-test") >= 0;
        bool smoke = fresh || Array.IndexOf(args, "--smoke-test") >= 0;
        string address = fresh ? "http://127.0.0.1:4330" : "http://127.0.0.1:4320";
        string temporaryRoot = Path.GetFullPath(Path.GetTempPath());
        string home = fresh ? Path.Combine(temporaryRoot, "hps-check-" + Guid.NewGuid().ToString("N").Substring(0, 12)) :
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DM Hashtag Interactive");
        string data = Path.Combine(home, "Studio");
        string runtime = null;
        Process server = null;
        using (var mutex = new Mutex(false, fresh ? @"Local\HashtagStudioFirstLaunchCheck" : @"Local\DMHashtagInteractiveDesktop"))
        {
            try
            {
                if (!mutex.WaitOne(0))
                {
                    Console.WriteLine("Studio is already running at " + address);
                    return smoke ? 1 : 0;
                }
            }
            catch (AbandonedMutexException) {}
            try
            {
                Console.WriteLine("Starting " + Product + "...");
                runtime = ExtractRuntime(home);
                Directory.CreateDirectory(data);
                using (var setup = RunNode(runtime, data, Quote(Path.Combine(runtime, "scripts", "database.mjs")), fresh))
                {
                    setup.WaitForExit();
                    if (setup.ExitCode != 0) throw new InvalidOperationException("The local database could not start.");
                }
                server = RunNode(runtime, data, "--env-file=.env " + Quote(Path.Combine(runtime, "server", "index.ts")) + " --serve", fresh);
                WaitForStudio(server, address, fresh);
                Console.WriteLine(Product + " ready at " + address);
                if (smoke) return 0;
                Process.Start(new ProcessStartInfo(address) { UseShellExecute = true });
                Console.WriteLine("Keep this window open while using the studio. Press Ctrl+C to exit.");
                server.WaitForExit();
                return server.ExitCode;
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error.Message);
                if (!smoke && !Console.IsInputRedirected) Console.ReadLine();
                return 1;
            }
            finally
            {
                if (server != null)
                {
                    if (!server.HasExited) { server.Kill(); server.WaitForExit(); }
                    server.Dispose();
                }
                if (fresh) CleanFirstLaunchCheck(temporaryRoot, home, runtime, data);
                mutex.ReleaseMutex();
            }
        }
    }

    private static string ExtractRuntime(string home)
    {
        using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("studio-payload.zip"))
        using (var hash = SHA256.Create())
        {
            if (payload == null) throw new InvalidDataException("Application files are missing.");
            var version = Convert.ToBase64String(hash.ComputeHash(payload)).Replace('/', '_').Replace('+', '-').Substring(0, 16);
            var target = Path.Combine(home, "Runtime", version);
            if (Directory.Exists(target)) return target;
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            var staging = Path.Combine(Path.GetDirectoryName(target), "tmp-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            payload.Position = 0;
            using (var zip = new ZipArchive(payload, ZipArchiveMode.Read)) zip.ExtractToDirectory(staging);
            Directory.Move(staging, target);
            return target;
        }
    }

    private static Process RunNode(string runtime, string data, string arguments, bool fresh)
    {
        var info = new ProcessStartInfo(Path.Combine(runtime, "node.exe"), arguments) {
            WorkingDirectory = data, UseShellExecute = false,
        };
        info.EnvironmentVariables["POSTGRES_BIN"] = Path.Combine(runtime, "postgres", "bin");
        info.EnvironmentVariables["STUDIO_DIST"] = Path.Combine(runtime, "dist");
        info.EnvironmentVariables["STUDIO_DB_PORT"] = fresh ? "55434" : "55433";
        info.EnvironmentVariables["STUDIO_PORT"] = fresh ? "4330" : "4320";
        info.EnvironmentVariables["STUDIO_TOUR_PORT"] = fresh ? "4331" : "4321";
        info.EnvironmentVariables.Remove("DATABASE_URL");
        info.EnvironmentVariables.Remove("POSTGRES_BOOTSTRAP_PASSWORD");
        return Process.Start(info);
    }

    private static void WaitForStudio(Process server, string address, bool fresh)
    {
        for (int attempt = 0; attempt < 100; attempt++)
        {
            if (server.HasExited) throw new InvalidOperationException("The studio server stopped during startup.");
            try
            {
                using (var client = new WebClient { Proxy = null })
                {
                    if (client.DownloadString(address + "/api/health").Contains("\"ready\":true") &&
                        client.DownloadString(address).Contains("<title>" + Product + "</title>") &&
                        client.DownloadData(address + "/brand/flatmap.png").Length > 0 &&
                        (!fresh || client.DownloadString(address + "/api/auth/session").Contains("\"setup\":true"))) return;
                }
            }
            catch (WebException) {}
            Thread.Sleep(250);
        }
        throw new TimeoutException("The studio did not become ready at " + address);
    }

    private static void CleanFirstLaunchCheck(string temporaryRoot, string home, string runtime, string data)
    {
        var fullHome = Path.GetFullPath(home);
        if (!String.Equals(Path.GetDirectoryName(fullHome), temporaryRoot.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase) ||
            !Path.GetFileName(fullHome).StartsWith("hps-check-", StringComparison.Ordinal)) return;
        try
        {
            var cluster = Path.Combine(data, ".local", "postgres");
            if (runtime != null && File.Exists(Path.Combine(cluster, "postmaster.pid")))
            {
                var pgCtl = Path.Combine(runtime, "postgres", "bin", "pg_ctl.exe");
                using (var stop = Process.Start(new ProcessStartInfo(pgCtl,
                    "stop -D " + Quote(cluster) + " -m fast -w") { UseShellExecute = false }))
                {
                    stop.WaitForExit();
                    if (stop.ExitCode != 0) throw new IOException("The verification database could not be stopped.");
                }
            }
            if (Directory.Exists(fullHome)) Directory.Delete(fullHome, true);
        }
        catch (Exception error) { Console.Error.WriteLine("First-launch check cleanup: " + error.Message); }
    }

    private static string Quote(string path) { return "\"" + path + "\""; }
}
