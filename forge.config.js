const fs = require("node:fs");
const path = require("node:path");
const { FusesPlugin } = require("@electron-forge/plugin-fuses");
const { FuseV1Options, FuseVersion } = require("@electron/fuses");

const sshFeatureEnabled = isSshFeatureEnabled();
const disabledFeatureModules = sshFeatureEnabled
  ? new Set()
  : new Set(["node-pty", "ssh2", "cpu-features", "asn1", "bcrypt-pbkdf", "tweetnacl", "nan", "buildcheck"]);
const devOnlyPackages = readDevOnlyPackages();
const assetPath = (...parts) =>
  path.join(__dirname, "src", "renderer", "src", "assets", ...parts);
const appIconBasePath = assetPath("icon");
const optionalExtraResources = [path.join(__dirname, ".env")].filter((filePath) =>
  fs.existsSync(filePath),
);

const packageIgnorePatterns = [
  /^\/(?:src|dummy|installer|tools|scripts|out|dist|tests|updateNotes)(?:\/|$)/,
  /^\/(?:\.git|\.github|\.vscode)(?:\/|$)/,
  /^\/(?:\.gitignore|\.npmignore)$/,
  /^\/node_modules\/\.bin(?:\/|$)/,
  /^\/node_modules\/\.vite(?:\/|$)/,
  /^\/node_modules\/\.package-lock\.json$/,
  /^\/(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/,
  /^\/node_gyp_bins(?:\/|$)/,
  /^\/(?:electron\.vite\.config(?:\.[^/]*)?\.(?:ts|mjs|js)|playwright\.config\.ts|tsconfig(?:\.[^/]*)?\.json|forge\.config\.js)$/,
  /\.o(?:bj)?$/,
  /\.pdb$/i,
  /^\/.*\.tsbuildinfo$/,
  /^\/(?:README(?:\.[^/]*)?|\.env(?:\..*)?|build\.(?:bat|sh))$/,
];

function isSshFeatureEnabled() {
  const featuresPath = path.join(__dirname, "src", "shared", "appFeatures.ts");
  if (!fs.existsSync(featuresPath)) {
    return true;
  }

  const source = fs.readFileSync(featuresPath, "utf8");
  const match = source.match(/\bssh\s*:\s*(true|false)\b/);
  return match ? match[1] === "true" : true;
}

function ignoreDevelopmentFiles(filePath) {
  const normalized = filePath.replace(/\\/g, "/");
  const scopeName = scopeNameFromNodeModulePath(normalized);
  if (scopeName && devOnlyPackages.scopes.has(scopeName)) {
    return true;
  }

  const moduleName = moduleNameFromNodeModulePath(normalized);
  if (
    moduleName &&
    (devOnlyPackages.modules.has(moduleName) ||
      disabledFeatureModules.has(moduleName))
  ) {
    return true;
  }

  return packageIgnorePatterns.some((pattern) => pattern.test(normalized));
}

function readDevOnlyPackages() {
  const lockPath = path.join(__dirname, "package-lock.json");
  if (!fs.existsSync(lockPath)) {
    return { modules: new Set(), scopes: new Set() };
  }

  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const devModules = new Set();
  const prodModules = new Set();
  const devScopes = new Set();
  const prodScopes = new Set();

  for (const [packagePath, metadata] of Object.entries(lock.packages || {})) {
    if (!packagePath.startsWith("node_modules/")) {
      continue;
    }

    const moduleName = moduleNameFromLockPackagePath(packagePath);
    if (!moduleName) {
      continue;
    }

    const scopeName = moduleName.startsWith("@")
      ? moduleName.split("/")[0]
      : null;

    if (metadata.dev) {
      devModules.add(moduleName);
      if (scopeName) {
        devScopes.add(scopeName);
      }
    } else {
      prodModules.add(moduleName);
      if (scopeName) {
        prodScopes.add(scopeName);
      }
    }
  }

  return {
    modules: new Set([...devModules].filter((name) => !prodModules.has(name))),
    scopes: new Set([...devScopes].filter((name) => !prodScopes.has(name))),
  };
}

function moduleNameFromLockPackagePath(packagePath) {
  return moduleNameFromParts(packagePath.split("node_modules/").pop().split("/"));
}

function moduleNameFromNodeModulePath(filePath) {
  if (!filePath.startsWith("/node_modules/")) {
    return null;
  }

  return moduleNameFromParts(filePath.slice("/node_modules/".length).split("/"));
}

function scopeNameFromNodeModulePath(filePath) {
  if (!filePath.startsWith("/node_modules/@")) {
    return null;
  }

  const parts = filePath.slice("/node_modules/".length).split("/");
  return parts.length === 1 && parts[0].startsWith("@") ? parts[0] : null;
}

function moduleNameFromParts(parts) {
  if (!parts[0]) {
    return null;
  }

  if (parts[0].startsWith("@")) {
    return parts[1] ? `${parts[0]}/${parts[1]}` : null;
  }

  return parts[0];
}

function removePathIfExists(targetPath) {
  if (fs.existsSync(targetPath)) {
    fs.rmSync(targetPath, { recursive: true, force: true });
  }
}

function removeMatchingFiles(dirPath, predicate) {
  if (!fs.existsSync(dirPath)) {
    return;
  }

  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const entryPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      removeMatchingFiles(entryPath, predicate);
    } else if (predicate(entry.name, entryPath)) {
      fs.rmSync(entryPath, { force: true });
    }
  }
}

function pruneNativeArtifacts(buildPath, platform, arch) {
  const nodeModulesPath = path.join(buildPath, "node_modules");
  if (!fs.existsSync(nodeModulesPath)) {
    return;
  }

  // Never ship Windows PDB debug symbol files in any target distribution.
  removeMatchingFiles(nodeModulesPath, (name) => /\.pdb$/i.test(name));

  // better-sqlite3: remove bundled SQLite C sources and build intermediates
  // (runs in packageAfterPrune, after native rebuild has produced .node).
  const betterSqlitePath = path.join(nodeModulesPath, "better-sqlite3");
  removePathIfExists(path.join(betterSqlitePath, "deps"));
  removePathIfExists(path.join(betterSqlitePath, "src"));
  removePathIfExists(path.join(betterSqlitePath, "binding.gyp"));
  removePathIfExists(path.join(betterSqlitePath, "build", "Release", "obj.target"));

  // oracledb: keep only the target platform/arch N-API binary and remove examples.
  const oracledbPath = path.join(nodeModulesPath, "oracledb");
  removePathIfExists(path.join(oracledbPath, "examples"));
  const oracledbReleasePath = path.join(oracledbPath, "build", "Release");
  if (fs.existsSync(oracledbReleasePath)) {
    const targetSuffix = `-${platform}-${arch}.node`;
    for (const entry of fs.readdirSync(oracledbReleasePath)) {
      if (entry.endsWith("-js-buildinfo.txt")) {
        continue;
      }
      if (
        entry.endsWith(targetSuffix) ||
        entry.endsWith(`${targetSuffix}-buildinfo.txt`)
      ) {
        continue;
      }
      removePathIfExists(path.join(oracledbReleasePath, entry));
    }
  }

  // node-pty: if included (SSH enabled), keep only target platform/arch prebuilds
  // and drop C++ sources/headers.
  const nodePtyPath = path.join(nodeModulesPath, "node-pty");
  if (fs.existsSync(nodePtyPath)) {
    removePathIfExists(path.join(nodePtyPath, "deps"));
    removePathIfExists(path.join(nodePtyPath, "third_party"));
    removePathIfExists(path.join(nodePtyPath, "src"));
    removePathIfExists(path.join(nodePtyPath, "binding.gyp"));
    removePathIfExists(path.join(nodePtyPath, "typings"));

    const prebuildsPath = path.join(nodePtyPath, "prebuilds");
    if (fs.existsSync(prebuildsPath)) {
      const targetDir = `${platform}-${arch}`;
      for (const entry of fs.readdirSync(prebuildsPath)) {
        if (entry !== targetDir) {
          removePathIfExists(path.join(prebuildsPath, entry));
        }
      }
    }
  }
}

module.exports = {
  packagerConfig: {
    asar: sshFeatureEnabled
      ? {
          unpack: "**/node_modules/node-pty/{prebuilds,build/Release}/**/*",
        }
      : true,
    prune: true,
    icon: appIconBasePath,
    extraResource: [
      assetPath("icon.ico"),
      assetPath("icon.icns"),
      assetPath("icon.png"),
      ...optionalExtraResources,
    ],
    ignore: ignoreDevelopmentFiles,
  },
  rebuildConfig: {
    force: false,
    onlyModules: sshFeatureEnabled
      ? ["better-sqlite3", "node-pty"]
      : ["better-sqlite3"],
  },
  hooks: {
    packageAfterPrune: async (
      _forgeConfig,
      buildPath,
      _electronVersion,
      platform,
      arch,
    ) => {
      pruneNativeArtifacts(buildPath, platform, arch);
    },
  },
  makers: [
    {
      name: "@electron-forge/maker-zip",
      platforms: ["darwin"],
    },
    {
      name: "@electron-forge/maker-deb",
      config: {},
    },
    {
      name: "@electron-forge/maker-rpm",
      config: {},
    },
    {
      name: "@electron-forge/maker-squirrel",
      platforms: ["win32"],
      config: {
        name: "devdock",
        authors: "yaty",
        description: "DevDock",

        setupExe: "DevDock-Setup.exe",
        noMsi: true,

        setupIcon: assetPath("icon.ico"),

        // Windows shortcuts
        createStartMenuShortcut: true,
        createDesktopShortcut: true,

        // Display name shown in Start Menu / desktop shortcut
        shortcutName: "DevDock",

        // Optional: Start Menu folder name
        shortcutFolderName: "DevDock",
      },
    },
  ],
  plugins: [
    {
      name: "@electron-forge/plugin-auto-unpack-natives",
      config: {},
    },
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
