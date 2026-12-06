import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

import viteConfig, {
  documentedWebPolicy,
  nativeContentSecurityPolicy,
} from "../vite.config";
import capacitorConfig from "../capacitor.config";

import type { HtmlTagDescriptor, Plugin, UserConfig } from "vite";

const read = (relative: string) =>
  readFileSync(new URL(relative, import.meta.url), "utf8");

/**
 * The Xcode "Check bundled web client" phase, as Xcode runs it: the script
 * string from the project file, unescaped, under /bin/sh with SRCROOT set.
 */
const xcodeBundleCheck = (): string => {
  const project = read("../ios/App/App.xcodeproj/project.pbxproj");
  const phase =
    /\/\* Check bundled web client \*\/ = \{[^}]*?shellScript = "((?:[^"\\]|\\.)*)";/.exec(
      project,
    );
  if (phase === null) throw new Error("no Check bundled web client phase");
  return phase[1].replace(/\\(.)/g, (_, character: string) =>
    character === "n" ? "\n" : character === "t" ? "\t" : character,
  );
};

/** A checkout with only what the phase reads, and the phase run against it. */
const runXcodeBundleCheck = (bundle: {
  vendored: string;
  scripts: Record<string, string>;
  index?: string;
  /** The discovery module's provenance file, as the repository has it. */
  discovery?: string;
}) => {
  const root = mkdtempSync(join(tmpdir(), "bundle-check-"));
  try {
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify(
        {
          dependencies: {
            p2party: `file:vendor/p2party-${bundle.vendored}.tgz`,
          },
        },
        null,
        2,
      ),
    );
    if (bundle.discovery !== undefined) {
      mkdirSync(join(root, "vendor", "blind-rendezvous"), { recursive: true });
      writeFileSync(
        join(root, "vendor", "blind-rendezvous", "provenance.json"),
        bundle.discovery,
      );
    }
    const assets = join(root, "ios", "App", "App", "public", "assets");
    mkdirSync(assets, { recursive: true });
    for (const [name, text] of Object.entries(bundle.scripts))
      writeFileSync(join(assets, name), text);
    if (bundle.index !== undefined)
      writeFileSync(join(assets, "..", "index.html"), bundle.index);
    const run = spawnSync("/bin/sh", ["-c", xcodeBundleCheck()], {
      env: { PATH: process.env.PATH, SRCROOT: join(root, "ios", "App") },
      encoding: "utf8",
    });
    return { status: run.status, stderr: run.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const wasmChunk = (version: string) =>
  `const a="/vendor/p2party-${version}/libcrypto.wasm";export{a as S};`;
const nativeIndex =
  '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src &#39;self&#39;"><meta charset="UTF-8" /></head><body></body></html>';
const webIndex =
  '<!doctype html><html><head><meta charset="UTF-8" /></head><body></body></html>';

const buildConfig = (mode: string) =>
  (
    viteConfig as (env: {
      command: "build";
      mode: string;
      isSsrBuild: boolean;
      isPreview: boolean;
    }) => UserConfig
  )({ command: "build", mode, isSsrBuild: false, isPreview: false });

const nativeMetaTags = async (mode: string) => {
  const config = buildConfig(mode);
  const plugin = (config.plugins as Plugin[]).find(
    (candidate) => candidate.name === "native-content-security-policy",
  );
  const transform = plugin?.transformIndexHtml as () =>
    HtmlTagDescriptor[] | Promise<HtmlTagDescriptor[]>;
  return await transform();
};

describe("native Content-Security-Policy", () => {
  test("is the documented web policy plus the iOS app origin", () => {
    // Written out in full so a change to the documented policy, or to how it
    // is carried over, has to change this line too.
    expect(
      nativeContentSecurityPolicy(
        documentedWebPolicy(read("../docs/deployment.md")),
      ),
    ).toBe(
      "default-src 'self' capacitor://localhost; base-uri 'none'; object-src 'none'; form-action 'self' capacitor://localhost; script-src 'self' 'wasm-unsafe-eval' capacitor://localhost; style-src 'self' 'unsafe-inline' capacitor://localhost; img-src 'self' data: blob: capacitor://localhost; media-src 'self' data: blob: capacitor://localhost; connect-src 'self' https: wss: capacitor://localhost; worker-src 'self' blob: capacitor://localhost; manifest-src 'self' capacitor://localhost",
    );

    // frame-ancestors goes; the origin is added only beside 'self'.
    expect(
      nativeContentSecurityPolicy(
        " default-src 'self'; frame-ancestors 'none';img-src data: ;",
      ),
    ).toBe("default-src 'self' capacitor://localhost; img-src data:");
    expect(() => documentedWebPolicy("# Deployment\n")).toThrow(
      "no Content-Security-Policy line",
    );
  });

  test("only the native build carries it", async () => {
    const native = await nativeMetaTags("native");
    expect(native).toHaveLength(1);
    expect(native[0].tag).toBe("meta");
    expect(native[0].injectTo).toBe("head-prepend");
    expect(native[0].attrs).toEqual({
      "http-equiv": "Content-Security-Policy",
      content: nativeContentSecurityPolicy(
        documentedWebPolicy(read("../docs/deployment.md")),
      ),
    });

    // The web gets the policy from the CDN as a header, with frame-ancestors.
    expect(await nativeMetaTags("production")).toEqual([]);
    expect(JSON.parse(read("../package.json")).scripts["build:native"]).toBe(
      "npm run build:wallet && vite build --mode native",
    );
  });
});

describe("native build hygiene", () => {
  // cap sync writes <access origin="*"/> into config.xml unless a list is
  // given. Nothing in these apps reads it, so it is written empty.
  test("Capacitor writes no wildcard Cordova access rule", () => {
    expect(capacitorConfig.cordova?.accessOrigins).toEqual([]);
  });

  test("both native builds check the bundled web client first", () => {
    const gradle = read("../android/app/build.gradle");
    expect(gradle).toContain("tasks.register('checkBundledWebClient')");
    expect(gradle).toContain(
      "tasks.named('preBuild') { dependsOn checkBundledWebClient }",
    );

    const project = read("../ios/App/App.xcodeproj/project.pbxproj");
    const phases = /buildPhases = \(([^)]*)\);/.exec(project)?.[1] ?? "";
    const check = phases.indexOf("/* Check bundled web client */");
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(phases.indexOf("/* Resources */"));
  });

  test("the Xcode check refuses a stale, missing or web-flavoured bundle", () => {
    const stale = runXcodeBundleCheck({
      vendored: "0.15.0",
      scripts: { "wasm-a.js": wasmChunk("0.14.10"), "index-b.js": "x" },
      index: nativeIndex,
    });
    expect(stale.status).not.toBe(0);
    expect(stale.stderr).toContain(
      "loads p2party 0.14.10, but package.json vendors 0.15.0",
    );

    const mixed = runXcodeBundleCheck({
      vendored: "0.15.0",
      scripts: { "a.js": wasmChunk("0.15.0"), "b.js": wasmChunk("0.14.10") },
      index: nativeIndex,
    });
    expect(mixed.status).not.toBe(0);
    expect(mixed.stderr).toContain("loads p2party 0.14.10 0.15.0");

    const noIndex = runXcodeBundleCheck({
      vendored: "0.15.0",
      scripts: { "wasm-a.js": wasmChunk("0.15.0") },
    });
    expect(noIndex.status).not.toBe(0);
    expect(noIndex.stderr).toContain("no Content-Security-Policy meta element");

    const webFlavoured = runXcodeBundleCheck({
      vendored: "0.15.0",
      scripts: { "wasm-a.js": wasmChunk("0.15.0") },
      index: webIndex,
    });
    expect(webFlavoured.status).not.toBe(0);
    expect(webFlavoured.stderr).toContain(
      "no Content-Security-Policy meta element",
    );

    const empty = runXcodeBundleCheck({
      vendored: "0.15.0",
      scripts: {},
      index: nativeIndex,
    });
    expect(empty.status).not.toBe(0);
    expect(empty.stderr).toContain("from no vendor path");
  });

  test("the Xcode check accepts a current native bundle", () => {
    const current = runXcodeBundleCheck({
      vendored: "0.15.0",
      scripts: { "wasm-a.js": wasmChunk("0.15.0"), "index-b.js": "x" },
      index: nativeIndex,
    });
    expect(current).toEqual({ status: 0, stderr: "" });
  });

  test("both checks set aside only the WASM the discovery module pins", () => {
    // The repository's own file: the discovery module loads its WASM from the
    // path its provenance names, which need not be the vendored SDK's.
    const discovery = read("../vendor/blind-rendezvous/provenance.json");
    const pinned = (JSON.parse(discovery) as { wasmPath: string }).wasmPath;
    const pinnedVersion = /^\/vendor\/p2party-([^/]+)\//.exec(pinned)?.[1];
    expect(pinnedVersion).toBeDefined();
    const sdk = JSON.parse(
      read("../package.json"),
    ).dependencies.p2party.replace(
      /^file:vendor\/p2party-(.+)\.tgz$/,
      "$1",
    ) as string;
    const discoveryChunk = `var e=\`${pinned}\`,t=\`sha512-x\`;`;

    expect(
      runXcodeBundleCheck({
        vendored: sdk,
        scripts: { "a.js": wasmChunk(sdk), "provenance-b.js": discoveryChunk },
        index: nativeIndex,
        discovery,
      }),
    ).toEqual({ status: 0, stderr: "" });

    // Another file under the pinned version's directory is still the SDK's.
    const otherFile = runXcodeBundleCheck({
      vendored: "0.15.0",
      scripts: {
        "a.js": wasmChunk("0.15.0"),
        "b.js": `const b="/vendor/p2party-${pinnedVersion}/index.min.js";`,
      },
      index: nativeIndex,
      discovery,
    });
    expect(otherFile.status).not.toBe(0);
    expect(otherFile.stderr).toContain(`loads p2party 0.15.0 ${pinnedVersion}`);

    // Without the provenance file the pinned path counts like any other.
    const unpinned = runXcodeBundleCheck({
      vendored: "0.15.0",
      scripts: { "a.js": wasmChunk("0.15.0"), "b.js": discoveryChunk },
      index: nativeIndex,
    });
    expect(unpinned.status).not.toBe(0);

    const gradle = read("../android/app/build.gradle");
    expect(gradle).toContain(
      "rootProject.file('../vendor/blind-rendezvous/provenance.json')",
    );
    expect(gradle).toContain("script.text.replace(pinned, '')");
  });

  // The apps run the bundle in the platform WebView. iOS's is the WebKit of
  // the installed iOS and Safari N ships with iOS N. The target names the
  // current major of each browser, for Safari the major's first release, and
  // the deployment target is that iOS: not below it, which would run the
  // bundle on an older engine, and not a later point release, which would shut
  // out a phone one update behind. Android System WebView needs a
  // minimum API level that rises with Chromium; the table is what Chromium's
  // build/config/android/config.gni sets as default_min_sdk_version at the
  // release tag. A device below either minimum would install the app and then
  // run a bundle built for a newer engine.
  const webViewMinSdk: Array<[chrome: number, minSdk: number]> = [[158, 29]];

  const targetVersion = (browser: string) => {
    const targets = [buildConfig("native").build?.target ?? []].flat();
    const found = (targets as string[]).filter((target) =>
      target.startsWith(browser),
    );
    expect(found).toHaveLength(1);
    return found[0].slice(browser.length);
  };

  /** Whether dotted version a is at least b, comparing each part as a number. */
  const atLeast = (a: string, b: string) => {
    const [x, y] = [a, b].map((v) => v.split(".").map(Number));
    for (let i = 0; i < Math.max(x.length, y.length); i++)
      if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
    return true;
  };

  test("the web and native builds share one browser target", () => {
    expect(buildConfig("native").build?.target).toEqual(
      buildConfig("production").build?.target,
    );
  });

  test("the iOS deployment target ships the targeted Safari", () => {
    const podfile = /^platform :ios, '(\d+\.\d+)'$/m.exec(
      read("../ios/App/Podfile"),
    )?.[1];
    expect(podfile).toBeDefined();
    const configurations = [
      ...read("../ios/App/App.xcodeproj/project.pbxproj").matchAll(
        /IPHONEOS_DEPLOYMENT_TARGET = ([^;]+);/g,
      ),
    ].map((match) => match[1]);
    expect(configurations).toEqual([podfile, podfile, podfile, podfile]);
    const safari = targetVersion("safari");
    const ios = targetVersion("ios");
    expect(safari).toMatch(/^\d+$/);
    expect(ios).toBe(safari);
    expect(atLeast(podfile ?? "0", ios)).toBe(true);
    expect(podfile).toBe(`${ios}.0`);
  });

  test("the Android minimum SDK runs the targeted Chrome's WebView", () => {
    // A row for exactly the targeted Chrome, so raising the target fails here
    // until someone reads that release's config.gni and adds its row.
    const chrome = Number(targetVersion("chrome"));
    const row = webViewMinSdk.find(([release]) => release === chrome);
    expect(row).toBeDefined();
    const required = row?.[1] ?? Infinity;
    const minSdk = Number(
      /^\s*minSdkVersion = (\d+)$/m.exec(
        read("../android/variables.gradle"),
      )?.[1],
    );
    expect(minSdk).toBeGreaterThanOrEqual(required);
  });

  test("the Android target SDK is set explicitly, at the compile SDK or later", () => {
    // Capacitor 9's template leaves the target out, and AGP then defaults it
    // to compileSdk. Setting it keeps variables.gradle's value the one that
    // counts, so the target cannot move silently with the compile SDK.
    expect(read("../android/app/build.gradle")).toMatch(
      /defaultConfig \{[^}]*\n\s*targetSdk = rootProject\.ext\.targetSdkVersion\n/,
    );
    const variables = read("../android/variables.gradle");
    const level = (name: string) =>
      Number(new RegExp(`^\\s*${name} = (\\d+)$`, "m").exec(variables)?.[1]);
    expect(level("compileSdkVersion")).toBeGreaterThan(0);
    expect(level("targetSdkVersion")).toBeGreaterThanOrEqual(
      level("compileSdkVersion"),
    );
  });
});

// Apps built with the iOS 27 SDK must adopt the scene-based life cycle or they
// fail to launch ("Application failed to launch: UIScene life cycle is
// required for apps built with this SDK" on the iOS 27.0 simulator). The shape
// is Capacitor 9's iOS template: a SwiftUI App owns the one scene and its
// window, hosts CAPBridgeViewController through CapacitorView and hands URL
// opens and user activities (universal links) to SceneDelegateProxy; the UIKit
// delegates only fill the gaps SwiftUI leaves.
describe("iOS scene life cycle", () => {
  test("Info.plist declares one scene and no storyboard", () => {
    const plist = read("../ios/App/App/Info.plist");
    const manifest =
      /<key>UIApplicationSceneManifest<\/key>\s*<dict>([\s\S]*?)<\/dict>/.exec(
        plist,
      )?.[1];
    expect(manifest).toBeDefined();
    expect(manifest).toMatch(
      /^\s*<key>UIApplicationSupportsMultipleScenes<\/key>\s*<false\/>\s*$/,
    );
    expect(plist).not.toContain("UIMainStoryboardFile");
    expect(plist).not.toContain("UISceneStoryboardFile");
  });

  test("the SwiftUI App hosts the bridge and forwards links to Capacitor", () => {
    const app = read("../ios/App/App/App.swift");
    expect(app).toContain("@main\nstruct CapacitorApp: App");
    expect(app).toContain(
      "@UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate",
    );
    expect(app).toContain("CapacitorView()");
    // Custom-scheme opens and universal links reach @capacitor/app's
    // appUrlOpen, which useUniversalLink listens to.
    expect(app).toContain("SceneDelegateProxy.shared.handle(openURL: url)");
    expect(app).toContain(
      ".onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in\n                    SceneDelegateProxy.shared.handle(userActivity: activity)",
    );
    expect(read("../ios/App/App/CapacitorView.swift")).toContain(
      "CAPBridgeViewController()",
    );
  });

  test("SceneDelegate stays empty so SwiftUI receives the links", () => {
    const scene = read("../ios/App/App/SceneDelegate.swift");
    expect(scene).toContain(
      "class SceneDelegate: UIResponder, UIWindowSceneDelegate {}",
    );
    // A scene(_:openURLContexts:) here would take URL delivery from .onOpenURL.
    expect(scene).not.toContain("func scene(");
  });

  test("AppDelegate owns no window and forwards orientation to Capacitor", () => {
    const app = read("../ios/App/App/AppDelegate.swift");
    expect(app).toContain("class AppDelegate: NSObject, UIApplicationDelegate");
    expect(app).not.toContain("@main");
    expect(app).not.toContain("var window");
    expect(app).toContain(
      "UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)",
    );
    expect(app).toContain("configuration.delegateClass = SceneDelegate.self");
    // The bridge is not the window's root view controller under SwiftUI; the
    // proxy finds it, so @capacitor/screen-orientation's lock still applies.
    expect(app).toContain(
      "ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)",
    );
  });

  test("the Swift sources are compiled into the App target and Main.storyboard is gone", () => {
    const project = read("../ios/App/App.xcodeproj/project.pbxproj");
    const sources =
      /\/\* Sources \*\/ = \{\s*isa = PBXSourcesBuildPhase;[\s\S]*?files = \(([^)]*)\)/.exec(
        project,
      )?.[1] ?? "";
    for (const name of [
      "App.swift",
      "CapacitorView.swift",
      "AppDelegate.swift",
      "SceneDelegate.swift",
    ]) {
      const escaped = name.replace(".", "\\.");
      const reference = new RegExp(
        `(\\w{24}) /\\* ${escaped} \\*/ = \\{isa = PBXFileReference;[^}]*path = ${escaped};`,
      ).exec(project)?.[1];
      expect(reference).toBeDefined();
      const buildFile = new RegExp(
        `(\\w{24}) /\\* ${escaped} in Sources \\*/ = \\{isa = PBXBuildFile; fileRef = ${reference} `,
      ).exec(project)?.[1];
      expect(buildFile).toBeDefined();
      expect(sources).toContain(`${buildFile} /* ${name} in Sources */`);
    }
    expect(project).not.toContain("Main.storyboard");
  });
});
