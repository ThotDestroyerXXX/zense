// Captures the static posters (hero and each land) from the live scene.
//
//   pnpm dev            (in another terminal)
//   node scripts/capture-posters.mjs [baseUrl] [only]   (only: hero, rain, snow, fire, ash, arrival)
//
// Loads the dev-only `?capture=<target>` mode (settled state, frozen time,
// HTML layer hidden), waits for `window.__zenseReady`, and saves JPEG frames
// to src/assets/posters. The posters stand in for the live world under
// reduced motion, without WebGL and after context loss, so they are always a
// true render of the scene. `only` limits the run to one target (e.g. rain).
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3000";
const only = process.argv[3];
const outDir = fileURLToPath(new URL("../src/assets/posters/", import.meta.url));
await mkdir(outDir, { recursive: true });

const shots = [
  { name: "hero-desktop", target: "hero", width: 2400, height: 1350 },
  { name: "hero-mobile", target: "hero", width: 1080, height: 2160 },
  { name: "rain-desktop", target: "rain", width: 2400, height: 1350 },
  { name: "rain-mobile", target: "rain", width: 1080, height: 2160 },
  { name: "snow-desktop", target: "snow", width: 2400, height: 1350 },
  { name: "snow-mobile", target: "snow", width: 1080, height: 2160 },
  { name: "fire-desktop", target: "fire", width: 2400, height: 1350 },
  { name: "fire-mobile", target: "fire", width: 1080, height: 2160 },
  { name: "ash-desktop", target: "ash", width: 2400, height: 1350 },
  { name: "ash-mobile", target: "ash", width: 1080, height: 2160 },
  { name: "arrival-desktop", target: "arrival", width: 2400, height: 1350 },
  { name: "arrival-mobile", target: "arrival", width: 1080, height: 2160 },
].filter((s) => !only || s.target === only);

const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});

for (const shot of shots) {
  const page = await browser.newPage({
    viewport: { width: shot.width, height: shot.height },
    deviceScaleFactor: 1,
  });
  await page.goto(`${base}/?capture=${shot.target}`, { waitUntil: "load" });
  // The router settles its history entry just after load; wait until the
  // scene reports ready before touching the page.
  await page.waitForFunction(() => window.__zenseReady === true, null, { timeout: 90_000 });
  // The Next.js dev badge is not part of the page.
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  // Let the canvas cross-fade finish and the reflection settle.
  await page.waitForTimeout(2500);
  const path = `${outDir}${shot.name}.jpg`;
  await page.screenshot({ path, type: "jpeg", quality: 88 });
  console.log("saved", path);
  await page.close();
}

await browser.close();
