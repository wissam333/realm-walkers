// Assembles the bundled offline map pack from the tracked parts in assets/map-pack.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEST = join(ROOT, "public", "maps", "world.pmtiles");
const PARTS_DIR = join(ROOT, "assets", "map-pack");
const PARTS = Array.from(
  { length: 27 },
  (_, i) => `world.pmtiles.part${String(i).padStart(2, "0")}`,
);
const SIZE = 39248397;
const SHA256 =
  "e143771a6725ddda374a3cc728d2b44326962f7eef2df4fb9cf24d2181fa9f50";

const digest = (data) => createHash("sha256").update(data).digest("hex");

async function isValid() {
  if (!existsSync(DEST)) return false;
  const data = await readFile(DEST);
  return data.length === SIZE && digest(data) === SHA256;
}

if (!(await isValid())) {
  const chunks = [];
  for (const part of PARTS) {
    chunks.push(await readFile(join(PARTS_DIR, part)));
  }
  const data = Buffer.concat(chunks);
  if (data.length !== SIZE || digest(data) !== SHA256) {
    throw new Error("Bundled map pack parts failed integrity check");
  }
  await mkdir(dirname(DEST), { recursive: true });
  const temp = `${DEST}.tmp`;
  await writeFile(temp, data);
  await rename(temp, DEST);
  console.log(`Map pack assembled (${data.length} bytes)`);
}
