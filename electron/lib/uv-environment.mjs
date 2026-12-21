import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { parse } from "smol-toml";

function readConfig(path) {
  try {
    return parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function enabled(value) {
  return value !== undefined && !/^(false|0|no|off)$/i.test(value);
}

/** Default desktop downloads to macOS trust only when uv has no explicit policy. */
export function configureDesktopUvEnvironment(
  env,
  platform = process.platform,
) {
  if (platform !== "darwin") return;
  if (
    env.UV_SYSTEM_CERTS !== undefined ||
    env.UV_NATIVE_TLS !== undefined ||
    env.SSL_CERT_FILE ||
    env.SSL_CERT_DIR ||
    enabled(env.UV_NO_CONFIG) ||
    enabled(env.UV_NO_SYSTEM_CONFIG)
  )
    return;

  try {
    let configs;
    if (env.UV_CONFIG_FILE !== undefined) {
      // Relative selections belong to each backend's working directory,
      // which can differ from Electron's. Leave that explicit policy to uv.
      if (!isAbsolute(env.UV_CONFIG_FILE)) return;
      configs = [readConfig(env.UV_CONFIG_FILE)];
    } else {
      const userConfig = join(
        env.XDG_CONFIG_HOME || join(homedir(), ".config"),
        "uv",
        "uv.toml",
      );
      // Match uv tool/uvx discovery: user config plus the FIRST system file.
      const systemPaths = (env.XDG_CONFIG_DIRS || "/etc/xdg")
        .split(":")
        .filter(isAbsolute)
        .map((directory) => join(directory, "uv", "uv.toml"));
      systemPaths.push("/etc/uv/uv.toml");
      const user = readConfig(userConfig);
      let system = null;
      for (const path of systemPaths) {
        system = readConfig(path);
        if (system !== null) break;
      }
      configs = [user, system];
    }
    if (
      configs.some(
        (config) =>
          config &&
          (Object.hasOwn(config, "system-certs") ||
            Object.hasOwn(config, "native-tls")),
      )
    )
      return;
  } catch {
    // Let uv report malformed or unreadable configuration through startup logs.
    return;
  }

  env.UV_SYSTEM_CERTS = "true";
}
