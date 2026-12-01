// Downloads the CC0 Poly Haven sources listed in scripts/land-assets.json
// into assets-src/polyhaven/ (git-ignored). Already-downloaded files are kept.
//
//   node scripts/fetch-assets.mjs [land]
//
// Textures: 2K JPG albedo, OpenGL normal and ARM (AO, roughness, metalness).
// Skies: the tonemapped JPG of the HDRI (a "puresky" variant: sky only).
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(join(root, "scripts/land-assets.json"), "utf8"));
const only = process.argv[2];
const UA = { "User-Agent": "zense-asset-fetch" };

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function download(url, path) {
  if (await exists(path)) return "kept";
  await mkdir(dirname(path), { recursive: true });
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await writeFile(path, Buffer.from(await res.arrayBuffer()));
  return "downloaded";
}

async function files(id) {
  const res = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} files/${id}`);
  return res.json();
}

for (const [land, spec] of Object.entries(manifest)) {
  if (land.startsWith("$") || (only && land !== only)) continue;
  const dir = join(root, "assets-src/polyhaven");
  if (spec.sky) {
    const f = await files(spec.sky);
    const out = join(dir, spec.sky, `${spec.sky}.jpg`);
    console.log(land, "sky", spec.sky, await download(f.tonemapped.url, out));
  }
  for (const id of Object.values(spec.textures ?? {})) {
    const f = await files(id);
    for (const [key, name] of [
      ["Diffuse", "diff"],
      ["nor_gl", "nor"],
      ["arm", "arm"],
    ]) {
      const entry = f[key]?.["2k"]?.jpg;
      if (!entry) throw new Error(`${id} has no 2k ${key}`);
      const out = join(dir, id, `${id}_${name}_2k.jpg`);
      console.log(land, id, name, await download(entry.url, out));
    }
  }
}
