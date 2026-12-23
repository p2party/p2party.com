#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzipSync } from "node:zlib";
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

import { getMimeTypeFromExtension } from "./getMimeTypeFromExtension.mjs";
import { builtFile, stampedPrecache } from "./serviceWorkerManifest.mjs";
import { ROOM_PATH, routeOf } from "../src/pages/routeTable.ts";

const buildDir = path.resolve("dist");
const offlineDownloads = new Set([
  "wallet/restore-wallet.html",
  "downloads/volunteer-invitation.html",
  "downloads/private-group.html",
]);
const walletAsset =
  /^wallet\/assets\/(?:signer-[a-f0-9]{20}\.js|wallet-[a-f0-9]{20}\.css|(?:cat|favicon)-[a-f0-9]{20}\.svg)$/u;

// Publish dependencies before pages linking to them, then switch the landing page.
function uploadOrder(key) {
  if (key === "index.html") return 3;
  if (key === "wallet/index.html") return 1;
  if (key.endsWith("/index.html")) return 2;
  return 0;
}
const expectedAppleAppId = "Y4UAPYWG26.com.p2party.app";
const protectedRemoteKeys = new Set([
  "robots.txt",
  "apple-developer-merchantid-domain-association",
  ".well-known/apple-developer-merchantid-domain-association",
]);

const requiredEnvironment = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required deployment variable ${name}`);
  return value;
};

const environmentBoolean = (name, fallback) => {
  const value = process.env[name]?.trim().toLowerCase();
  if (value === undefined || value === "") return fallback;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(`${name} must be either true or false`);
};

const dryRun = process.argv.includes("--dry-run");
const brotli = environmentBoolean("AWS_S3_BROTLI", false);
const compress = promisify(brotliCompress);
const bucket = dryRun ? undefined : requiredEnvironment("AWS_S3_BUCKET");
const endpointValue = process.env.AWS_S3_ENDPOINT?.trim();
const endpointUrl = endpointValue ? new URL(endpointValue) : undefined;
if (
  endpointUrl &&
  (endpointUrl.protocol !== "https:" ||
    endpointUrl.username !== "" ||
    endpointUrl.password !== "" ||
    endpointUrl.search !== "" ||
    endpointUrl.hash !== "")
)
  throw new Error(
    "AWS_S3_ENDPOINT must be an HTTPS URL without credentials, query, or fragment",
  );
const endpoint = endpointUrl?.toString();
const prune = environmentBoolean("AWS_S3_PRUNE", false);
const requireAndroidAppLinks = environmentBoolean(
  "AWS_S3_REQUIRE_ANDROID_APP_LINKS",
  true,
);

const client = dryRun
  ? undefined
  : new S3Client({
      region: requiredEnvironment("AWS_S3_REGION"),
      ...(endpoint ? { endpoint } : {}),
      credentials: {
        accessKeyId: requiredEnvironment("AWS_S3_ACCESS_KEY"),
        secretAccessKey: requiredEnvironment("AWS_S3_SECRET_KEY"),
      },
    });

const getDirFiles = async (directory) => {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));

  const files = [];
  for (const entry of entries) {
    if (entry.name === ".DS_Store") continue;
    // Vite's build manifest, read by the prerenderer; no page loads it.
    if (directory === buildDir && entry.name === ".vite") continue;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isSymbolicLink())
      throw new Error(`Refusing to deploy symbolic link ${absolutePath}`);
    if (entry.isDirectory()) {
      files.push(...(await getDirFiles(absolutePath)));
      continue;
    }
    if (!entry.isFile())
      throw new Error(`Refusing to deploy non-regular file ${absolutePath}`);
    files.push(absolutePath);
  }
  return files;
};

const objectKey = (absolutePath) => {
  const relativePath = path.relative(buildDir, absolutePath);
  if (
    relativePath === "" ||
    relativePath === ".." ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  )
    throw new Error(`Build file escaped dist/: ${absolutePath}`);
  return relativePath.split(path.sep).join("/");
};

const contentTypeForKey = (key) => {
  if (key === "wallet/SHA512SUMS") return "text/plain";
  if (key.endsWith(".wasm")) return "application/wasm";
  if (
    key === ".well-known/apple-app-site-association" ||
    key === ".well-known/assetlinks.json"
  )
    return "application/json";
  return getMimeTypeFromExtension(path.extname(key).slice(1));
};

const cacheControlForKey = (key) => {
  // CDN email rewriting also matches pinned npm versions inside code samples.
  // Serve the same markup React hydrates and readers copy from the page.
  if (key.endsWith(".html"))
    return "no-cache, no-store, must-revalidate, no-transform";
  // Crawler discovery and wallet files can change on each release. So does the
  // service worker, which a browser looks for again on every visit: a copy
  // held back here would keep an old worker running for the cache's length.
  if (
    (key.startsWith("wallet/") && !walletAsset.test(key)) ||
    key === "robots.txt" ||
    key === "sitemap.xml" ||
    key === "sw.js" ||
    key.startsWith(".well-known/")
  )
    return "no-cache, no-store, must-revalidate";
  // Content-hashed by Vite, and the self-hosted WASM carries the SDK version
  // in its path. Both name exactly one build forever, so a re-fetch can only
  // ever return the same bytes.
  if (
    key.startsWith("assets/") ||
    walletAsset.test(key) ||
    /^vendor\/p2party-\d+\.\d+\.\d+\//u.test(key)
  )
    return "public, max-age=31536000, immutable";
  return "public, max-age=3600";
};

const validateAppleAssociation = async () => {
  const associationPath = path.join(
    buildDir,
    ".well-known",
    "apple-app-site-association",
  );
  const association = JSON.parse(await fs.readFile(associationPath, "utf8"));
  const details = association?.applinks?.details;
  if (!Array.isArray(details) || details.length !== 1)
    throw new Error("Apple association must have exactly one applinks detail");
  for (const detail of details) {
    if (detail.appID !== expectedAppleAppId)
      throw new Error(`Apple association appID must be ${expectedAppleAppId}`);
    if (
      !Array.isArray(detail.paths) ||
      detail.paths.length !== 2 ||
      ![routeOf(ROOM_PATH), ROOM_PATH].every((route) =>
        detail.paths.includes(route),
      )
    )
      throw new Error("Apple association must be restricted to /r and /r/");
  }
};

const validateAndroidAssociation = async () => {
  const associationPath = path.join(buildDir, ".well-known", "assetlinks.json");
  let source;
  try {
    source = await fs.readFile(associationPath, "utf8");
  } catch (cause) {
    if (cause?.code !== "ENOENT") throw cause;
    const message =
      "Android verified links are enabled in the manifest, but dist/.well-known/assetlinks.json is missing";
    if (requireAndroidAppLinks) throw new Error(message);
    console.warn(`WARNING: ${message}`);
    return;
  }

  const statements = JSON.parse(source);
  const fingerprintPattern = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/u;
  const appStatement = Array.isArray(statements)
    ? statements.find(
        ({ relation, target }) =>
          Array.isArray(relation) &&
          relation.includes("delegate_permission/common.handle_all_urls") &&
          target?.namespace === "android_app" &&
          target?.package_name === "com.p2party.app",
      )
    : undefined;
  const fingerprints = appStatement?.target?.sha256_cert_fingerprints;
  if (
    !Array.isArray(fingerprints) ||
    fingerprints.length === 0 ||
    fingerprints.some(
      (fingerprint) =>
        typeof fingerprint !== "string" ||
        !fingerprintPattern.test(fingerprint),
    )
  )
    throw new Error(
      "Android assetlinks.json has no valid com.p2party.app SHA-256 certificate fingerprint",
    );
};

// The worker keeps what its build listed. Published without that list it would
// keep nothing, and with a list of files that are not in this build it would
// never finish installing, so either stops the upload.
const validateServiceWorker = async () => {
  const precache = stampedPrecache(
    await fs.readFile(path.join(buildDir, "sw.js"), "utf8"),
  );
  for (const file of [...precache.core, ...precache.more])
    await fs.access(path.join(buildDir, builtFile(file))).catch(() => {
      throw new Error(`sw.js lists ${file}, which dist/ does not have`);
    });
};

const listRemoteKeys = async () => {
  const keys = [];
  let continuationToken;
  do {
    const response = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
      }),
    );
    for (const object of response.Contents ?? [])
      if (typeof object.Key === "string") keys.push(object.Key);
    continuationToken = response.IsTruncated
      ? response.NextContinuationToken
      : undefined;
    if (response.IsTruncated && !continuationToken)
      throw new Error("S3 listing was truncated without a continuation token");
  } while (continuationToken);
  return keys;
};

const deleteRemoteKeys = async (keys) => {
  for (let offset = 0; offset < keys.length; offset += 1000) {
    const batch = keys.slice(offset, offset + 1000);
    const response = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true,
        },
      }),
    );
    if ((response.Errors ?? []).length > 0)
      throw new Error(
        `S3 refused to delete ${response.Errors.length} stale object(s)`,
      );
  }
};

const main = async () => {
  const buildStat = await fs.stat(buildDir);
  if (!buildStat.isDirectory()) throw new Error("dist/ is not a directory");

  await validateAppleAssociation();
  await validateAndroidAssociation();
  await validateServiceWorker();

  const files = await getDirFiles(buildDir);
  const objects = files.map((absolutePath) => ({
    absolutePath,
    key: objectKey(absolutePath),
  }));
  if (!objects.some(({ key }) => key === "index.html"))
    throw new Error("dist/index.html is missing");

  objects.sort((left, right) => {
    return (
      uploadOrder(left.key) - uploadOrder(right.key) ||
      left.key.localeCompare(right.key)
    );
  });

  if (!dryRun) console.log(`Uploading ${objects.length} files`);
  const prepare = async ({ absolutePath, key }) => {
    const source = await fs.readFile(absolutePath);
    // Keep the checked public WASM bytes unchanged on disk. Content-Encoding
    // makes the browser decode this transport representation before its SRI
    // check and WebAssembly compilation.
    let body = source;
    let encoding;
    if (key.endsWith(".wasm")) {
      body = gzipSync(source, { level: 9 });
      encoding = "gzip";
    } else if (
      brotli &&
      /\.(?:html|css|js|mjs|svg|json|txt|xml|webmanifest)$/iu.test(key)
    ) {
      const compressed = await compress(source, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      });
      if (compressed.length < source.length) {
        body = compressed;
        encoding = "br";
      }
    }
    return { key, body, encoding, decodedBytes: source.length };
  };
  // Compress a bounded batch in parallel. Publish in the original order so
  // every referenced asset is in place before its page becomes visible.
  const batchSize = brotli ? 4 : 1;
  for (let i = 0; i < objects.length; i += batchSize) {
    const batch = await Promise.all(
      objects.slice(i, i + batchSize).map(prepare),
    );
    for (const { key, body, encoding, decodedBytes } of batch) {
      if (dryRun) {
        console.log(
          JSON.stringify({
            key,
            contentType: contentTypeForKey(key),
            encoding: encoding ?? "identity",
            bytes: body.length,
            decodedBytes,
          }),
        );
        continue;
      }
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentTypeForKey(key),
          ...(offlineDownloads.has(key)
            ? {
                ContentDisposition:
                  'attachment; filename="' + path.posix.basename(key) + '"',
              }
            : {}),
          ...(encoding ? { ContentEncoding: encoding } : {}),
          CacheControl: cacheControlForKey(key),
        }),
      );
    }
  }

  if (dryRun) return;
  if (prune) {
    const desiredKeys = new Set(objects.map(({ key }) => key));
    const remoteKeys = await listRemoteKeys();
    const staleKeys = remoteKeys.filter(
      (key) =>
        !desiredKeys.has(key) &&
        !protectedRemoteKeys.has(key) &&
        !key.startsWith("assets/") &&
        !walletAsset.test(key),
    );
    if (staleKeys.length > 0) {
      await deleteRemoteKeys(staleKeys);
      console.log(`Deleted ${staleKeys.length} stale non-asset object(s)`);
    }
  } else {
    console.log("Remote pruning disabled (AWS_S3_PRUNE=false)");
  }

  console.log(
    "Deployment completed; entrypoint uploaded last and old hashed assets retained",
  );
};

main().catch((cause) => {
  console.error(
    `Deployment failed: ${cause instanceof Error ? cause.message : String(cause)}`,
  );
  process.exitCode = 1;
});
