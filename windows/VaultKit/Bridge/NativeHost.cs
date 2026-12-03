// Browser native messaging host registration on Windows (SPEC §12.1). The
// manifest holds no secrets; the app rewrites it at launch so it follows the
// install folder if it moves. Chrome (and Edge) find it through a per-user
// registry key whose default value is the manifest's path.

using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace NinetyNine.VaultKit.Bridge;

public static class NativeHost
{
    public const string HostName = "app.99passwords.bridge";
    public const string FirefoxExtensionId = "99passwords@phillipmcmahon.github.io";
    public const string FirefoxRegistryRoot = @"Software\Mozilla\NativeMessagingHosts";

    /// Browsers that read HKCU\Software\<vendor>\NativeMessagingHosts.
    public static readonly string[] RegistryRoots =
    {
        @"Software\Google\Chrome\NativeMessagingHosts",
        @"Software\Microsoft\Edge\NativeMessagingHosts",
    };

    public static string DefaultDirectory =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "99Passwords");

    /// The bridge installed next to the app.
    public static string BundledBridgePath => Path.Combine(AppContext.BaseDirectory, "99p-bridge.exe");

    public static string Json(string bridgePath, IEnumerable<string> extensionIds)
    {
        var origins = new JsonArray(extensionIds.Order(StringComparer.Ordinal)
            .Select(id => (JsonNode)$"chrome-extension://{id}/").ToArray());
        return Json(bridgePath, "allowed_origins", origins);
    }

    static string Json(string bridgePath, string allowKey, JsonArray allowList)
    {
        var m = new JsonObject
        {
            [allowKey] = allowList,
            ["description"] = "99passwords bridge",
            ["name"] = HostName,
            ["path"] = bridgePath,
            ["type"] = "stdio",
        };
        return m.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
    }

    /// Writes the manifest if it is missing or different and points the
    /// browsers at it. Returns the manifest's path.
    public static string Install(IEnumerable<string> extensionIds, string? bridgePath = null, string? directory = null,
        string[]? registryRoots = null)
    {
        return InstallManifest(directory ?? DefaultDirectory,
            Json(bridgePath ?? BundledBridgePath, extensionIds), registryRoots ?? RegistryRoots);
    }

    public static string InstallFirefox(string? bridgePath = null, string? directory = null, string? registryRoot = null)
    {
        var dir = Path.Combine(directory ?? DefaultDirectory, "firefox");
        var json = Json(bridgePath ?? BundledBridgePath, "allowed_extensions", new JsonArray((JsonNode)FirefoxExtensionId));
        return InstallManifest(dir, json, new[] { registryRoot ?? FirefoxRegistryRoot });
    }

    static string InstallManifest(string dir, string json, IEnumerable<string> registryRoots)
    {
        var path = Path.Combine(dir, $"{HostName}.json");
        Directory.CreateDirectory(dir);
        if (!File.Exists(path) || File.ReadAllText(path) != json)
        {
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, json);
            File.Move(tmp, path, overwrite: true);
        }
        foreach (var root in registryRoots)
        {
            using var key = Registry.CurrentUser.CreateSubKey($@"{root}\{HostName}");
            if (key.GetValue(null) as string != path) key.SetValue(null, path);
        }
        return path;
    }
}
