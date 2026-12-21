// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureDesktopUvEnvironment } from "./uv-environment.mjs";

let scratch;
let env;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "desktop-uv-env-"));
  env = {
    XDG_CONFIG_HOME: join(scratch, "user"),
    XDG_CONFIG_DIRS: join(scratch, "system"),
  };
});
afterEach(() => rmSync(scratch, { recursive: true, force: true }));
function writeUserConfig(contents) {
  mkdirSync(join(env.XDG_CONFIG_HOME, "uv"), { recursive: true });
  writeFileSync(join(env.XDG_CONFIG_HOME, "uv/uv.toml"), contents);
}

describe("desktop uv certificate defaults", () => {
  it("adds only the trust default and is idempotent", () => {
    const original = { ...env };
    configureDesktopUvEnvironment(env, "darwin");
    configureDesktopUvEnvironment(env, "darwin");
    expect(env).toEqual({ ...original, UV_SYSTEM_CERTS: "true" });
  });

  it.each([
    ["UV_SYSTEM_CERTS", "false"],
    ["UV_NATIVE_TLS", "false"],
    ["SSL_CERT_FILE", "/company/certificates.pem"],
    ["SSL_CERT_DIR", "/company/certificates"],
    ["UV_NO_CONFIG", "true"],
    ["UV_NO_SYSTEM_CONFIG", "true"],
  ])("preserves explicit %s", (key, value) => {
    env[key] = value;
    const original = { ...env };
    configureDesktopUvEnvironment(env, "darwin");
    expect(env).toEqual(original);
  });

  it.each(["linux", "win32"])("leaves %s unchanged", (platform) => {
    const original = { ...env };
    configureDesktopUvEnvironment(env, platform);
    expect(env).toEqual(original);
  });

  it("does not interpret text inside a TOML string as certificate policy", () => {
    writeUserConfig('index-url = "https://example.com/native-tls=false"\n');
    configureDesktopUvEnvironment(env, "darwin");
    expect(env.UV_SYSTEM_CERTS).toBe("true");
  });

  it("honors quoted TOML certificate keys", () => {
    writeUserConfig('"system-certs" = false\n');
    configureDesktopUvEnvironment(env, "darwin");
    expect(env.UV_SYSTEM_CERTS).toBeUndefined();
  });

  it("leaves malformed configuration for uv to diagnose", () => {
    writeUserConfig("system-certs = [\n");
    configureDesktopUvEnvironment(env, "darwin");
    expect(env.UV_SYSTEM_CERTS).toBeUndefined();
  });

  it("applies the default when configuration-disabling flags are false", () => {
    env.UV_NO_CONFIG = "false";
    env.UV_NO_SYSTEM_CONFIG = "0";
    configureDesktopUvEnvironment(env, "darwin");
    expect(env.UV_SYSTEM_CERTS).toBe("true");
  });
});
