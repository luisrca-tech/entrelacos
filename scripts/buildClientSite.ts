import { spawnSync } from "node:child_process";
import {
  clientSiteBuildEnvironment,
  clientSites,
} from "./clientSiteBuildEnvironment";

// Usage: bun scripts/buildClientSite.ts <slug> <development|production>
const [slug = "", environment = ""] = process.argv.slice(2);
const publicEnvironment = clientSiteBuildEnvironment(slug, environment);
const result = spawnSync(
  "bun",
  ["run", "--cwd", `apps/${clientSites[slug].directory}`, "build"],
  {
    env: { ...process.env, ...publicEnvironment },
    stdio: "inherit",
  },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
