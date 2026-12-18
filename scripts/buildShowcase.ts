import { spawnSync } from "node:child_process";
import { showcaseBuildEnvironment } from "./showcaseBuildEnvironment";

const [app, environment] = process.argv.slice(2);
const publicEnvironment = showcaseBuildEnvironment(app, environment);
const directories: Record<string, string> = {
  landing: "landing",
  letters: "wedding-demo-cartas",
  exclusive: "wedding-demo-exclusivo",
  botanical: "wedding-demo-botanico",
};
const directory = directories[app];
const result = spawnSync(
  "bun",
  ["run", "--cwd", `apps/${directory}`, "build"],
  {
    env: { ...process.env, ...publicEnvironment },
    stdio: "inherit",
  },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
