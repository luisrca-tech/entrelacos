// Captures the gift and mural sections of a live client site at desktop and
// mobile widths. The mural comes from the real API. The gift catalog is the
// only simulated response: receiving readiness depends on a real Pagar.me
// account, so the first gift of the Letters demo catalog is served as a
// "live" catalog for this site.
//
// Usage: PLAYWRIGHT_MODULE=<path to playwright> node captureGuestSections.cjs \
//   <site origin> <site id> <output directory>
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const [origin, siteId, out] = process.argv.slice(2);
if (!origin || !siteId || !out)
  throw new Error("Usage: captureGuestSections.cjs <origin> <siteId> <outDir>");

async function giftFixture() {
  const response = await fetch(
    "https://api.entrelacosbr.site/v1/public/sites/demo-wedding-cartas/gifts?page=1",
    { headers: { Origin: "https://demo-cartas.entrelacosbr.site" } },
  );
  const demo = await response.json();
  const gift = { ...demo.gifts[0], id: "integration-check-gift", siteId };
  return JSON.stringify({
    ...demo,
    siteId,
    mode: "live",
    gifts: [gift],
    total: 1,
    totalPages: 1,
    hasNext: false,
  });
}

(async () => {
  const fixture = await giftFixture();
  const browser = await chromium.launch();
  for (const [name, width, height] of [
    ["desktop", 1440, 900],
    ["mobile", 390, 844],
  ]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await page.route(/\/v1\/public\/sites\/[^/]+\/gifts(\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": origin },
        body: fixture,
      }),
    );
    await page.goto(`${origin}/`, { waitUntil: "networkidle" });
    const total = await page.evaluate(() => document.body.scrollHeight);
    // Reveal-on-scroll sections render only after they enter the viewport.
    for (let y = 0; y < total + 2000; y += 300) {
      await page.evaluate((value) => window.scrollTo(0, value), y);
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(2500);
    const state = await page.evaluate(() => ({
      gifts: !document.querySelector("[data-gift-section]")?.hidden,
      mural: !document.querySelector("[data-mural-section]")?.hidden,
      headerLinks: [...document.querySelectorAll("header a")]
        .filter((link) => link.offsetParent)
        .map((link) => link.textContent.trim()),
      footerLinks: [...document.querySelectorAll("footer a")]
        .filter((link) => link.offsetParent)
        .map((link) => link.textContent.trim()),
    }));
    console.log(name, JSON.stringify(state));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    // Clip from a full-page capture so the fixed header stays at the top.
    for (const id of ["gifts", "mural"]) {
      const clip = await page.evaluate((sectionId) => {
        const box = document.getElementById(sectionId).getBoundingClientRect();
        return {
          x: 0,
          y: box.top + window.scrollY,
          width: document.documentElement.clientWidth,
          height: Math.max(box.height, 1),
        };
      }, id);
      await page.screenshot({
        path: `${out}/${id}-${name}.png`,
        fullPage: true,
        clip,
      });
    }
    await context.close();
  }
  await browser.close();
})();
