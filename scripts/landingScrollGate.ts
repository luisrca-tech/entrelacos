import { existsSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";

/**
 * Scrolls the built landing in a real browser and fails if the page ever moves
 * by itself: going down must never lower the position nor repeat a text, going
 * up must never raise it, and a page at rest must stay where it is.
 *
 * Uses the installed Chrome, or the browser in CHROME_PATH.
 */
type Sample = { y: number; step: number };
type Hand = {
  name: string;
  /** Pixels of one wheel event, events in a gesture, and rest after it. */
  delta: number;
  events: number;
  rest: number;
};

const HANDS: Hand[] = [
  { name: "mouse, one notch at a time", delta: 100, events: 1, rest: 260 },
  { name: "mouse, three notches", delta: 100, events: 3, rest: 700 },
  { name: "trackpad", delta: 14, events: 14, rest: 420 },
  { name: "fast flick", delta: 400, events: 6, rest: 500 },
];
const SCALES = [1, 1.25];
const TIME_MS = 14_000;

/** What is wrong with a one-way scroll, if anything. */
export function findReversals(
  samples: readonly Sample[],
  way: 1 | -1,
): string[] {
  const problems: string[] = [];
  for (let index = 1; index < samples.length; index++) {
    const before = samples[index - 1];
    const now = samples[index];
    if ((now.y - before.y) * way < -1)
      problems.push(`position went from ${before.y} to ${now.y}`);
    if ((now.step - before.step) * way < 0)
      problems.push(`text went from ${before.step} to ${now.step}`);
  }
  return problems;
}

function serve(root: string) {
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      const file = join(root, normalize(path === "/" ? "/index.html" : path));
      if (!file.startsWith(root) || !existsSync(file))
        return new Response("Not found", { status: 404 });
      return new Response(Bun.file(file));
    },
  });
}

async function tryHand(browser: Browser, url: URL, hand: Hand, scale: number) {
  const context = await browser.newContext({
    viewport: { width: 1536, height: 760 },
    deviceScaleFactor: scale,
  });
  const page = await context.newPage();
  // Nothing outside the build is contacted.
  await page.route(
    (target) => target.protocol.startsWith("http") && target.host !== url.host,
    (route) => route.abort(),
  );
  await page.goto(url.href);
  await page.waitForSelector("[data-scene][data-live]", { state: "attached" });
  await page.mouse.move(400, 400);
  await page.evaluate(() => {
    const samples: { y: number; step: number }[] = [];
    const sample = () => {
      const on = document.querySelector<HTMLElement>("[data-step][data-on]");
      samples.push({ y: Math.round(scrollY), step: Number(on?.dataset.step) });
      requestAnimationFrame(sample);
    };
    sample();
    Object.assign(window, { samples });
  });
  const take = () =>
    page.evaluate(() => {
      const { samples } = window as unknown as { samples: Sample[] };
      return samples.splice(0);
    });
  const go = async (way: 1 | -1) => {
    const end = Date.now() + TIME_MS / 2;
    while (Date.now() < end) {
      for (let event = 0; event < hand.events; event++) {
        await page.mouse.wheel(0, hand.delta * way);
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(hand.rest);
    }
    // Longer than any wheel animation of the browser.
    await page.waitForTimeout(600);
    const samples = await take();
    const problems = findReversals(samples, way);
    const moved = Math.abs((samples.at(-1)?.y ?? 0) - samples[0].y);
    if (moved < 300) problems.push(`only moved ${moved}px`);
    await page.waitForTimeout(900);
    const rest = (await take()).map(({ y }) => y);
    if (new Set(rest).size > 1) problems.push("moved while at rest");
    return problems.map((problem) => `${way > 0 ? "down" : "up"}: ${problem}`);
  };
  const problems = [...(await go(1)), ...(await go(-1))];
  await context.close();
  return problems.map((text) => `${hand.name}, ${scale * 100}%: ${text}`);
}

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? "apps/landing/dist");
  if (!existsSync(join(root, "index.html")))
    throw new Error(`${root}: build the landing first`);
  const server = serve(root);
  const { CHROME_PATH } = process.env;
  const browser = await chromium.launch(
    CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: "chrome" },
  );
  try {
    const results = await Promise.all(
      SCALES.flatMap((scale) =>
        HANDS.map((hand) => tryHand(browser, server.url, hand, scale)),
      ),
    );
    const problems = results.flat();
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) process.exitCode = 1;
    else console.log("The landing only moves with the reader's hand");
  } finally {
    await browser.close();
    server.stop(true);
  }
}
