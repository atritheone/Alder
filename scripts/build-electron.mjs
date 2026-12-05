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
await Promise.all([
  build({
    entryPoints: [`${chromeSource}/panel.js`],
    outfile: `${chromeOutput}/panel.js`,
    platform: "browser",
    target: "chrome116",
    bundle: true,
  }),
  ...(await readdir(chromeSource)).filter(name => name !== "panel.js")
    .map(name => copyFile(`${chromeSource}/${name}`, `${chromeOutput}/${name}`)),
]);

const { brandDesktop } = await import("./brand-desktop.mjs");
await brandDesktop();

buildWindowsMenu();
