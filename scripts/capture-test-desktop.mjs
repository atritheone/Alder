import fs from "node:fs";

export async function captureTestDesktop(app, output) {
  if (!app) return;
  const png = await app.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (
      !process.argv.includes("--headless-test") ||
      !window ||
      window.isVisible()
    )
      throw new Error("Expected a hidden Alder test window for capture.");

    // Electron can request a compositor frame without showing the window.
    let timeout;
    try {
      const image = await Promise.race([
        window.webContents.capturePage(),
        new Promise((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error("Test capture timed out.")),
            10000,
          );
        }),
      ]);
      if (image.isEmpty())
        throw new Error("Test capture returned an empty image.");
      return image.toPNG().toString("base64");
    } finally {
      clearTimeout(timeout);
    }
  });
  fs.writeFileSync(output, Buffer.from(png, "base64"));
}
