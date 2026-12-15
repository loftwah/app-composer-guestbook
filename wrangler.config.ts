import { defineWranglerConfig } from "wrangler/experimental-config";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const sha = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
if (
  process.env.GUESTBOOK_REVIEWED_SHA &&
  sha !== process.env.GUESTBOOK_REVIEWED_SHA
)
  throw Error("Guestbook source changed before bundling.");
const read = (file: string) =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
export default defineWranglerConfig({
  assetsDirectory: read("./wrangler.jsonc").assets.directory,
  define: {
    BUILD_SHA: JSON.stringify(sha),
    MANIFEST: JSON.stringify(read("./app.manifest.json")),
  },
});
