---
title: "The apps move to Capacitor 9"
slug: "the-apps-move-to-capacitor-9"
description: "The Android and iOS apps now build on Capacitor 9.1. One command did most of it. The iPhone app’s start had to be rewritten by hand, and both builds had been refusing every copy of the website since 4 December. Also: two security fixes for a tool the build uses, and one library fewer."
author: "p2party"
date: "2026-12-06"
series: "Field notes"
seriesOrder: 30
status: "published"
storyPeriod: "2026-12-06"
commitAnchors:
  - "39fbe34"
  - "0927b60"
  - "57725eb"
  - "f832bbc"
tags:
  - "apps"
  - "dependencies"
  - "maintenance"
---

What does it take to keep two apps on the newest release of the framework they are built on?

The p2party apps for Android and iOS are the website itself, wrapped by [Capacitor](https://capacitorjs.com/). The app carries a copy of the site’s files and the SDK’s WebAssembly, so a room in the app runs the same code as a room on p2party.com. On 6 December we moved both apps from Capacitor 8 to 9.1, the newest release.

## One command, and what it skipped

`cap migrate` did most of the work. It moved Capacitor’s core, command-line tool, Android and iOS packages to 9.1.0 and the plugins for the app, status bar and screen orientation to 9.0.2. The file opener plugin stays at 8.1.1: that is its newest release, and it accepts Capacitor 9.

On Android the migration removed the Cordova plugin project and two old kinds of repository. The app now draws edge to edge, and release builds shrink their code with R8, as Capacitor 9’s own template does.

On iOS it skipped a step. Capacitor 9 expects a SwiftUI app to own the app’s window, and our app delegate owned it, so the tool printed the steps and left them to us. We did them by hand:

- a SwiftUI `App` owns the scene and hands links that open the app to Capacitor;
- the app delegate keeps no window;
- the storyboard, the scene settings and the Cordova pod are gone.

## A target that was there only by accident

Capacitor 9’s Android template no longer sets the app’s target SDK, the Android release whose behaviour the app asks for. Android’s build tools then use the version the app is compiled against. Our debug build still declared target 37, the same as before, but only because the two numbers happened to match. The setting in our build files was read by nothing.

The build now sets the target explicitly. A test requires that line, and a target no lower than the compile version. Without the line the test fails.

## A check that refused everything

Both builds check that the copy of the website inside the app is the current one, so an app never ships an old SDK. Since 4 December that check had refused every copy. A new module pins the path to its own WebAssembly file, and the check counted that file as a second SDK.

The Gradle and Xcode checks now set that one path aside, and a test covers it and the new iOS layout.

## What we checked

- The Android debug build: 29,618,423 bytes, minimum Android API 29, target 37.
- The iOS build for the simulator, unsigned: it built, and the app showed its home page on an iOS 27.0 simulator.
- The website’s WebKit check under the app’s own address, `capacitor://localhost`: passed.

Neither app ran on a physical phone in this change, and neither is published yet. Tests on physical devices are on the [roadmap](/roadmap/).

## Also in this change

**The command-line tool’s `tar`.** Capacitor’s command-line tool unpacks its templates with the `tar` library and asks for version 7. npm reported two high-severity advisories in it, [GHSA-25mm-r35j-6hgm](https://github.com/advisories/GHSA-25mm-r35j-6hgm) and [GHSA-mhqm-9wj8-w7r4](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4), both fixed only in version 8. The tool uses one call, `extract({ file, cwd })`, so we gave it `tar` 8.1.3 through npm’s `overrides`.

- All five of the tool’s templates unpacked with it.
- Copying the site into both apps changed no tracked file.
- `npm audit` now finds no vulnerability.

**One library fewer.** No file imported `framer-motion`, an animation library. The built site is byte for byte the same without it: we compared all 242 files by SHA-512. A test that kept it out of every chunk could no longer fail, so it went too.

**The rest of the dependencies** moved to their newest releases within their major versions, in the website, the SDK and the server. TypeScript 7 checks the website’s types. The linter and the tests that read code through the compiler stay on TypeScript 6: the linter refuses 7.0, and 7.0 does not yet have the JavaScript interface those tests use.

How often should apps that are the website be built? A check that refused every copy for two days without anyone seeing it says: more often than when the framework under them changes.
