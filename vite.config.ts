import { defineConfig, loadEnv } from "vite";
import { resolveInviteOrigin } from "./src/lib/resolveInviteOrigin";
import { faviconUrl, logoUrl } from "./scripts/siteLogo.mts";
import { colorMixFallbacks } from "./scripts/colorMixFallbacks.mjs";
import { resolve } from "path";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";
import { siteArticles } from "./scripts/siteArticles.mjs";

import type { Plugin } from "vite";

/**
 * The web Content-Security-Policy, as docs/deployment.md specifies it for the
 * CDN. Read from that document so the native policy below cannot drift from it.
 */
export const documentedWebPolicy = (deploymentDoc: string): string => {
  const line = /^Content-Security-Policy: (.+)$/m.exec(deploymentDoc);
  if (line === null)
    throw new Error("docs/deployment.md has no Content-Security-Policy line");
  return line[1].trim();
};

/**
 * The iOS app's page origin. Android's is https://localhost, which 'self'
 * matches. capacitor: is not a special URL scheme, so under the URL standard
 * its origin is opaque and a CSP 'self' is not guaranteed to match it; the
 * origin is listed explicitly wherever the web policy allows 'self'.
 */
const CAPACITOR_IOS_ORIGIN = "capacitor://localhost";

/**
 * One browser target for the web and native builds: the current major of each
 * browser; for Safari the major's first release, because the iOS deployment
 * target follows it. Majors as MDN's browser-compat-data 8.1.11 listed them as
 * current on 2026-11-26. Nothing older gets lowered syntax, CSS fallbacks or
 * vendor prefixes. Raise these as new majors ship. As in Vite's own default
 * target, iOS is listed beside Safari: Safari on iOS is the iOS release.
 *
 * The apps run the bundle in the platform WebView, so their minimums follow:
 * "Safari 27 is available for iOS 27, iPadOS 27, ..." (Apple's Safari 27
 * release notes), so the deployment target in ios/App/Podfile is 27.0, and
 * Chromium 158 builds Android System WebView with min_sdk_version 29
 * (build/config/android/config.gni at 158.0.8127.102), so minSdkVersion in
 * android/variables.gradle is 29. tests/nativeBuild.test.ts fails if either
 * falls below what this target needs.
 */
const BROWSER_TARGET = [
  "chrome158",
  "edge158",
  "firefox161",
  "safari27",
  "ios27",
];

/**
 * The web policy for a document meta element in the Android and iOS apps,
 * which have no response headers to carry one. frame-ancestors is dropped:
 * browsers ignore it in a meta element and log an error.
 */
export const nativeContentSecurityPolicy = (webPolicy: string): string =>
  webPolicy
    .split(";")
    .map((directive) => directive.trim())
    .filter(
      (directive) =>
        directive.length > 0 && !directive.startsWith("frame-ancestors"),
    )
    .map((directive) =>
      directive.split(/\s+/).includes("'self'")
        ? `${directive} ${CAPACITOR_IOS_ORIGIN}`
        : directive,
    )
    .join("; ");

/**
 * Put the native policy in index.html for `vite build --mode native` only. The
 * web build gets its policy as a response header from the CDN instead, where
 * frame-ancestors works.
 */
const nativeContentSecurityPolicyMeta = (mode: string): Plugin => ({
  name: "native-content-security-policy",
  transformIndexHtml() {
    if (mode !== "native") return [];
    const policy = nativeContentSecurityPolicy(
      documentedWebPolicy(
        readFileSync(
          resolve(import.meta.dirname, "docs", "deployment.md"),
          "utf8",
        ),
      ),
    );
    return [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: policy },
        // Before every script and stylesheet the policy has to govern.
        injectTo: "head-prepend",
      },
    ];
  },
});

/**
 * Make `vite preview` answer like the bucket does.
 *
 * Two behaviours have to match, because preview is what this project verifies
 * against before deploying and a preview that answers differently produces
 * bugs that do not exist. `appType: "mpa"` below covers the first: serve
 * dist/<route>/index.html instead of falling back to the landing page. This
 * plugin covers the second: S3 answers a directory path with no trailing slash
 * with a 302 to the slashed form, while Vite's static handler just 404s.
 *
 * Files are left alone -- a request carrying an extension is an asset, not a
 * route -- and anything without a prerendered index.html falls through, so a
 * genuine 404 stays a 404.
 */
const previewLikeTheBucket = () => ({
  name: "preview-like-the-bucket",
  configurePreviewServer(server: {
    middlewares: {
      use: (
        fn: (
          req: { url?: string },
          res: {
            statusCode: number;
            setHeader: (k: string, v: string) => void;
            end: () => void;
          },
          next: () => void,
        ) => void,
      ) => void;
    };
  }) {
    server.middlewares.use((req, res, next) => {
      const [pathname = "/", query] = (req.url ?? "/").split("?");
      if (pathname.endsWith("/") || pathname.split("/").pop()?.includes(".")) {
        next();
        return;
      }
      if (
        !existsSync(
          resolve(import.meta.dirname, "dist", pathname.slice(1), "index.html"),
        )
      ) {
        next();
        return;
      }
      res.statusCode = 302;
      res.setHeader(
        "Location",
        `${pathname}/${query === undefined ? "" : `?${query}`}`,
      );
      res.end();
    });
  },
});

/**
 * dist/.vite/chunk-modules.json: the source modules in each emitted chunk,
 * beside Vite's manifest, for the tests that check what a page downloads (the
 * manifest names chunks and their imports, not what is inside them). Written
 * by the web build only; the uploader skips .vite/.
 */
const chunkModules = (enabled: boolean): Plugin => ({
  name: "chunk-modules",
  generateBundle(_, bundle) {
    if (!enabled) return;
    const root = import.meta.dirname + "/";
    const modules = Object.fromEntries(
      Object.values(bundle)
        .filter((output) => output.type === "chunk")
        .map((chunk) => [
          chunk.fileName,
          Object.keys(chunk.modules)
            .map((id) =>
              id.startsWith(root)
                ? id.slice(root.length)
                : id.replace(/^\0/u, ""),
            )
            .sort(),
        ]),
    );
    this.emitFile({
      type: "asset",
      fileName: ".vite/chunk-modules.json",
      source: JSON.stringify(modules, null, 1),
    });
  },
});

// Public HTML normally falls through to Vite's SPA transform. The wallet
// must serve its actual signing document without development or React scripts.
const walletDevelopmentPage = (): Plugin => ({
  name: "wallet-development-page",
  configureServer(server) {
    const root = server.config.root;
    const build = promisify(execFile);
    let compiled: Promise<unknown> | undefined;
    server.watcher.on("change", (file) => {
      if (
        file.startsWith(resolve(root, "wallet") + "/") ||
        file === resolve(root, "src/pages/site.css") ||
        file === resolve(root, "scripts/buildWallet.mjs") ||
        file === resolve(root, "public/wallet/snapshot/checkpoint.json")
      )
        compiled = undefined;
    });
    server.middlewares.use((req, res, next) => {
      const [path, query] = (req.url ?? "/").split("?");
      if (path === "/wallet") {
        res.writeHead(302, {
          Location: "/wallet/" + (query === undefined ? "" : "?" + query),
        });
        res.end();
        return;
      }
      if (
        ![
          "/wallet/",
          "/wallet/index.html",
          "/wallet/restore-wallet.html",
        ].includes(path)
      )
        return next();
      compiled ??= build(process.execPath, ["scripts/buildWallet.mjs"], {
        cwd: root,
      }).catch((e) => {
        compiled = undefined;
        throw e;
      });
      void compiled
        .then(async () => {
          const file = path.endsWith("/")
            ? "index.html"
            : path.split("/").pop()!;
          const document = await readFile(resolve(root, "public/wallet", file));
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
          });
          res.end(document);
        })
        .catch(next);
    });
  },
});

// https://vitejs.dev/config/
export default defineConfig((configEnv) => {
  const isDevelopment = configEnv.mode === "development";
  resolveInviteOrigin(
    loadEnv(configEnv.mode, process.cwd(), "VITE_INVITE_ORIGIN")
      .VITE_INVITE_ORIGIN,
  );

  return {
    plugins: [
      {
        name: "site-favicon",
        transformIndexHtml: {
          order: "post",
          handler: (html) =>
            html.replace('href="/favicon.svg"', 'href="' + faviconUrl + '"'),
        },
      },
      walletDevelopmentPage(),
      react(),
      tailwindcss(),
      previewLikeTheBucket(),
      nativeContentSecurityPolicyMeta(configEnv.mode),
      siteArticles({ native: configEnv.mode === "native" }),
      chunkModules(
        configEnv.isSsrBuild !== true && configEnv.mode !== "native",
      ),
    ],
    // `vite preview` is this project's stand-in for the real origin, and by
    // default it is a liar: with the SPA fallback on, every prerendered route
    // is answered with dist/index.html, so /r/ serves the landing page's
    // markup and React reports a hydration mismatch (error #418) that does not
    // exist in production. S3 serves dist/<route>/index.html, and so must this.
    //
    // Scoped to preview on purpose: the dev server has no prerendered output to
    // serve and still needs the fallback for client-side routes.
    appType: configEnv.isPreview === true ? "mpa" : "spa",
    // src/lib/nativeShell.ts: a literal, so the web build drops the apps'
    // branches and the Capacitor code they import.
    define: {
      __SITE_LOGO_URL__: JSON.stringify(logoUrl),
      __NATIVE_BUILD__: JSON.stringify(configEnv.mode === "native"),
    },
    resolve: {
      alias: {
        app: resolve(import.meta.dirname, "src"),
        components: resolve(import.meta.dirname, "src", "pages"),
        hooks: resolve(import.meta.dirname, "src", "hooks"),
      },
    },
    css: {
      postcss: { plugins: [colorMixFallbacks] },
      modules: {
        generateScopedName: isDevelopment
          ? "[name]__[local]__[hash:base64:5]"
          : "[hash:base64:5]",
      },
    },
    server: {
      port: 3000,
    },
    optimizeDeps: {
      // Pick up a newly vendored SDK without retaining its previous bundle.
      exclude: [
        "@p2party/rooms",
        "@p2party/session",
        "@p2party/net",
        "@p2party/crypto",
        "@p2party/protocol",
      ],
    },
    build: {
      // The server build renders HTML and is never served, so it has no use
      // for a copy of public/ -- which includes the WASM module and every logo.
      copyPublicDir: !configEnv.isSsrBuild,
      // dist/.vite/manifest.json: which chunks each module needs. The
      // prerenderer preloads a route's chunks from it; the uploader skips it.
      // The apps' bundles are not prerendered and need none.
      manifest: configEnv.isSsrBuild !== true && configEnv.mode !== "native",
      target: BROWSER_TARGET,
      rolldownOptions: {
        output: {
          // Room views share file handling, connection choices and identity verification.
          // Keep related modules in one request. The initial group keeps React and
          // its consumers together and includes only the original static entry graph.
          // Lazy SDKs, media and UI libraries retain their own loading boundaries.
          ...(!configEnv.isSsrBuild &&
            configEnv.mode !== "native" && {
              codeSplitting: {
                includeDependenciesRecursively: false,
                groups: [
                  { name: "index", tags: ["$initial"] },
                  {
                    // The room and its saved-seat loader both need these
                    // identity checks. Keep them out of the initial page.
                    name: "room-identity",
                    test: /\/node_modules\/@p2party\/rooms\/lib\/(?:groupReload|groupSigningIdentity|signing|cryptoPolicy|services)\.mjs$/u,
                  },
                  {
                    name: "room-policy",
                    test: /\/src\/(?:components\/alerts\/ServerNotice\.tsx|lib\/inviteProblems\.ts)$/u,
                  },
                  {
                    // A room invitation always needs the URL and byte codecs together.
                    name: "room-invitation",
                    test: /\/(?:src\/lib\/(?:roomRoutes|roomByteEncoding|compactInvitation)\.ts|node_modules\/@noble\/hashes\/utils\.js)$/u,
                  },
                  {
                    name: "contact-signatures",
                    test: /\/(?:node_modules\/@p2party\/session\/lib\/contact(?:(?:Signature|Verifier)-[^/]+|-verifier)\.mjs|src\/protocol\/contactSigning\.ts)$/u,
                  },
                  {
                    name: "file-actions",
                    test: /\/src\/(?:lib\/roomAttachment|protocol\/nativeFiles)\.ts$/u,
                  },
                  {
                    name: "room-preferences",
                    test: /\/src\/(?:lib\/(?:roomConnection|volunteerPreference|rememberRoom)\.ts|content\/server-directory\.json)$/u,
                  },
                ],
              },
            }),
        },
      },
    },
  };
});
