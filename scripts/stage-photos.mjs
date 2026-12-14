// Prepare only the ignored local build, never modify source or a live deployment.
import { readFile, writeFile, readdir } from "node:fs/promises";
import { endpoint } from "../src/lib/websiteli.ts";
const url = process.argv[2];
if (
  !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) ||
  url === endpoint
)
  throw Error("Supply a separate staging web app /exec URL");
const check = await fetch(url);
const info = await check.json();
if (
  !check.ok ||
  info.ok !== true ||
  info.service !== "rehomeo-quotes" ||
  info.photos !== 1
)
  throw Error("Photo service missing");
const matches = [];
for (const file of await readdir("dist/_astro")) {
  if (!file.endsWith(".js")) continue;
  const path = "dist/_astro/" + file;
  const js = await readFile(path, "utf8");
  if (js.includes(endpoint)) matches.push({ path, js });
}
if (matches.length !== 1)
  throw Error("Build a fresh local copy with npm run build");
const { path, js } = matches[0];
await writeFile(path, js.replaceAll(endpoint, url));
console.log(
  "Local dist now uses staging. Run npm run serve. Rebuild before publishing.",
);
