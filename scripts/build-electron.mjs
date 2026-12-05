import { buildWindowsMenu } from "./build-windows-menu.mjs";
import { build } from "esbuild";
import { copyFile, mkdir, readdir } from "node:fs/promises";
await build({
  entryPoints: ["electron/main.ts", "electron/preload.ts"],
  outdir: "dist-electron",
  outExtension: { ".js": ".cjs" },
  platform: "node",
  target: "node22",
  format: "cjs",
  bundle: true,
  external: ["electron"],
  sourcemap: true,
});

const chromeSource = "electron/chrome-reader-extension";
const chromeOutput = "dist-electron/chrome-reader";
await mkdir(chromeOutput, { recursive: true });
const browserEntries = ["panel.js", "page.js", "audio.js", "worker.js"];
const bundledModules = ["pagePlayback.js", "readerPlayback.js", "siteAccess.js", "speechConnection.js"];
await Promise.all([
  build({
    entryPoints: browserEntries.map(name => `${chromeSource}/${name}`),
    outdir: chromeOutput,
    platform: "browser",
    target: "chrome116",
    bundle: true,
  }),
  ...(await readdir(chromeSource)).filter(name => !browserEntries.includes(name) && !bundledModules.includes(name))
    .map(name => copyFile(`${chromeSource}/${name}`, `${chromeOutput}/${name}`)),
  copyFile("frontend/public/branding/alder-logo-white.png", `${chromeOutput}/alder-logo-white.png`),
]);

const { brandDesktop } = await import("./brand-desktop.mjs");
await brandDesktop();

buildWindowsMenu();
