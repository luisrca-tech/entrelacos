/**
 * One command for a local look at the exclusive model and the landing that
 * links to it: `bun run dev:exclusive`.
 *
 * - Rota do Sim demo: http://localhost:4325/ (guide at /guia/)
 * - Landing:          http://localhost:4323/ with PUBLIC_EXCLUSIVE_DEMO_URL
 *                     pointing at the local demo
 *
 * Both are `astro dev` servers; Ctrl+C stops both. No API or tenant is needed:
 * RSVP, gifts and mural run as the demo's in-browser preview.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { resolve } from "node:path";

export const EXCLUSIVE_PORT = 4325;
export const LANDING_PORT = 4323;

export function devExclusiveCommands(root: string) {
  const exclusiveUrl = `http://localhost:${EXCLUSIVE_PORT}/`;
  return [
    {
      name: "rota-do-sim",
      cwd: resolve(root, "apps/wedding-demo-exclusivo"),
      args: ["run", "dev"],
      env: { PUBLIC_LANDING_URL: `http://localhost:${LANDING_PORT}/` },
    },
    {
      name: "landing",
      cwd: resolve(root, "apps/landing"),
      args: ["run", "dev"],
      env: { PUBLIC_EXCLUSIVE_DEMO_URL: exclusiveUrl },
    },
  ];
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, "..");
  const children: ChildProcess[] = [];
  const stop = (code: number) => {
    for (const child of children) child.kill("SIGTERM");
    process.exit(code);
  };
  for (const command of devExclusiveCommands(root)) {
    const child = spawn(process.execPath, command.args, {
      cwd: command.cwd,
      // Astro 7 moves `astro dev` to a background daemon when it detects an AI
      // agent; this flag keeps both servers attached so Ctrl+C stops them.
      env: { ...process.env, ASTRO_DEV_BACKGROUND: "1", ...command.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const prefix = `[${command.name}] `;
    for (const stream of [child.stdout, child.stderr])
      stream?.on("data", (chunk: Buffer) => {
        for (const line of chunk.toString().split("\n"))
          if (line.trim()) process.stdout.write(`${prefix}${line}\n`);
      });
    child.on("exit", (code) => {
      process.stdout.write(`${prefix}stopped (${code ?? "signal"})\n`);
      stop(code ?? 0);
    });
    children.push(child);
  }
  process.stdout.write(
    `Rota do Sim: http://localhost:${EXCLUSIVE_PORT}/  ·  Landing: http://localhost:${LANDING_PORT}/  (Ctrl+C stops both)\n`,
  );
  process.on("SIGINT", () => stop(0));
  process.on("SIGTERM", () => stop(0));
}
