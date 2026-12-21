// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureDesktopUvEnvironment } from "./uv-environment.mjs";

// Opt in with the actual packaged uv binary. The regular unit suite needs
// neither an installed desktop app nor a Python runtime or network access.
const uvBinary = process.env.OPENHANDS_TEST_UV;

describe.skipIf(!uvBinary || process.platform !== "darwin")(
  "bundled uv certificate configuration",
  () => {
    let scratch;
    let env;
    let stderr;

    beforeEach(() => {
      scratch = mkdtempSync(join(tmpdir(), "desktop-uv-config-"));
      env = {
        PATH: process.env.PATH,
        XDG_CONFIG_HOME: join(scratch, "user"),
        XDG_CONFIG_DIRS: join(scratch, "system"),
        UV_CACHE_DIR: join(scratch, "cache"),
      };
    });

    afterEach(() => {
      rmSync(scratch, { recursive: true, force: true });
    });

    function writeConfig(directory, contents) {
      mkdirSync(join(directory, "uv"), { recursive: true });
      const path = join(directory, "uv", "uv.toml");
      writeFileSync(path, contents);
      return path;
    }

    function systemCertificatesEnabled() {
      const result = spawnSync(
        uvBinary,
        ["--show-settings", "--offline", "tool", "dir"],
        { cwd: scratch, env, encoding: "utf8", timeout: 10_000 },
      );
      expect(result.status, result.error?.message || result.stderr).toBe(0);
      stderr = result.stderr;
      const setting = result.stdout.match(/\bsystem_certs: (true|false),/);
      expect(
        setting,
        "uv must report its resolved certificate setting",
      ).not.toBeNull();
      return setting[1] === "true";
    }

    it("enables system trust for desktop without a shell certificate override", () => {
      expect(systemCertificatesEnabled()).toBe(false);

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(true);
      expect(stderr).not.toContain("deprecated");
    });

    it("merges unrelated user settings and honors an explicit user opt-out", () => {
      writeConfig(env.XDG_CONFIG_HOME, "offline = true\n");
      configureDesktopUvEnvironment(env);
      expect(systemCertificatesEnabled()).toBe(true);

      writeConfig(env.XDG_CONFIG_HOME, "system-certs = false\n");
      delete env.UV_SYSTEM_CERTS;
      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(false);
    });

    it("preserves an existing system configuration", () => {
      writeConfig(env.XDG_CONFIG_DIRS, "system-certs = false\n");

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(false);
    });

    it("enables system trust alongside unrelated system settings", () => {
      writeConfig(env.XDG_CONFIG_DIRS, 'index-strategy = "first-index"\n');

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(true);
    });

    it("honors a legacy user certificate opt-out", () => {
      writeConfig(env.XDG_CONFIG_HOME, "native-tls = false\n");

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(false);
    });

    it.each(["UV_SYSTEM_CERTS", "UV_NATIVE_TLS"])("honors %s=false", (key) => {
      env[key] = "false";

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(false);
    });

    it("honors an explicitly selected configuration file", () => {
      env.UV_CONFIG_FILE = writeConfig(scratch, "system-certs = false\n");

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(false);
    });

    it("uses only the first system config and keeps its unrelated settings", () => {
      const first = join(scratch, "first");
      const second = join(scratch, "second");
      writeConfig(first, 'index-strategy = "first-index"\n');
      writeConfig(second, "system-certs = false\n");
      env.XDG_CONFIG_DIRS = `${first}:${second}`;

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(true);
    });

    it("uses an explicit config file instead of discovered user settings", () => {
      writeConfig(env.XDG_CONFIG_HOME, "system-certs = false\n");
      env.UV_CONFIG_FILE = writeConfig(
        join(scratch, "selected"),
        'index-strategy = "first-index"\n',
      );

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(true);
    });

    it("preserves a config file relative to the backend working directory", () => {
      writeConfig(scratch, "system-certs = false\n");
      env.UV_CONFIG_FILE = "uv/uv.toml";

      configureDesktopUvEnvironment(env);

      expect(systemCertificatesEnabled()).toBe(false);
    });

    it.each(["UV_NO_CONFIG", "UV_NO_SYSTEM_CONFIG"])(
      "honors %s=true",
      (key) => {
        env[key] = "true";

        configureDesktopUvEnvironment(env);

        expect(systemCertificatesEnabled()).toBe(false);
      },
    );
  },
);
