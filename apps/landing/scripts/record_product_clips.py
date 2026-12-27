"""Records the public demo sites and a real client site frame by frame.

`take-*` clips follow the steps of the pinned opening scene and can be wound
back and forth. `page-*` clips loop by themselves: they scroll, stop, and scroll
on, and their last frames lead back to the first one.

Every frame is a still screenshot taken after the scroll position (or typed
text) for that instant is set, so the result has no dropped frames, no
unpainted tiles and a known timeline. The timeline of each `take-*` clip is
written to public/product/timelines.json, which the page uses to place its texts.

Nothing is submitted: the recording stops before any button that would create
an RSVP, a message or a charge.

Usage: record_product_clips.py [clip ...]   (needs Playwright, Pillow and ffmpeg)
The gift clips quote today's fees, and the couple's panel clip shows the same
gift: README.md says when to record them.
Set CHROMIUM to a browser binary to override Playwright's own. The sites use
Georgia: without it installed the text comes out in another typeface.
LETTERS_URL, BOTANICAL_URL, EXCLUSIVE_URL and REAL_URL record another copy of a
site, such as a local server: EXCLUSIVE_URL=http://localhost:4325/ page-exclusive
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent.parent / "public" / "product"
LETTERS = os.environ.get("LETTERS_URL", "https://demo-cartas.entrelacosbr.site/")
BOTANICAL = os.environ.get("BOTANICAL_URL", "https://demo-botanico.entrelacosbr.site/")
EXCLUSIVE = os.environ.get("EXCLUSIVE_URL", "https://demo-exclusivo.entrelacosbr.site/")
REAL = os.environ.get("REAL_URL", "https://luis-e-isabelly.entrelacosbr.site/")
PHONE = {"width": 390, "height": 844}
WIDTH = 540
FPS = 25
# Rhythm of the opening scene: src/home/one-take-timeline.ts has the same PASS, so
# the texts change exactly while the screen travels.
PASS = 1.0  # seconds from one topic to the next
DRIFT = 18  # px per second the page keeps moving while a topic is on


def heading(text, offset=90, last=False):
    """Scroll position that leaves a heading `offset` px below the top."""
    return {"heading": text, "offset": offset, "last": last}


def tap(text, seconds, drift=0, cue=None):
    """Taps a control, then shows the resulting screen while it drifts."""
    return {"kind": "tap", "text": text, "seconds": seconds, "drift": drift, "cue": cue}


def hold(seconds, topic=None, typing=()):
    """Rests on a topic, always drifting. `typing` is (field, text, start, end)."""
    return {"kind": "hold", "seconds": seconds, "cue": topic, "typing": typing}


def travel(target):
    """Goes to the next topic in one PASS, leaving and arriving at drift speed."""
    return {"kind": "travel", "to": target, "seconds": PASS, "cue": None}


def rest(seconds, typing=()):
    """Stands still."""
    return {**hold(seconds, typing=typing), "drift": 0}


def scroll(target, seconds=1.2):
    """Goes from one stop to the next, starting and ending at rest."""
    return {"kind": "scroll", "to": target, "seconds": seconds, "cue": None}


def pick(option, seconds):
    """Picks an option of the open dialog's first list, then shows the result."""
    return {"kind": "pick", "option": option, "seconds": seconds, "drift": 0, "cue": None}


def tour(*stops):
    """The whole site, from its cover to its footer, then quickly back up."""
    steps = [rest(1.4)]
    for target, seconds in stops:
        steps += [scroll(target), rest(seconds)]
    return [*steps, scroll(FOOTER), rest(1.4), scroll(0, 1.8)]


def start_at(target):
    return {"kind": "start", "to": target, "seconds": 0, "cue": None}


FOOTER = "footer"
# Dissolves the last frame of a clip into its first one, so the loop has no cut.
DISSOLVE = {"kind": "dissolve", "seconds": 0.5, "cue": None}

CLIPS = {
    # Paced clips: the first and last PASS of each one dissolve into its neighbour.
    "take-letters": (LETTERS, [
        hold(1.2 + PASS), hold(1.7, "models"),
        travel(heading("Querida família", 150)), hold(1.7, "letter"),
        travel(heading("Programação", 130)), hold(1.7, "schedule"),
        travel(heading("Casablanca Eventos", 150, last=True)), hold(1.7, "place"), hold(PASS),
    ]),
    "take-rsvp": (LETTERS, [
        start_at(heading("Confirme sua presença", 230)), hold(PASS), hold(1.7, "people"), hold(PASS),
        hold(1.9, "typing", [(0, "(62) 99876-5432", 0, 1.0), (1, "482913", 1.1, 1.7)]), hold(PASS),
        hold(2.2, "count"), hold(PASS),
    ]),
    "take-gift": (BOTANICAL, [
        start_at(heading("Lista de presentes", 110)), hold(PASS), hold(1.7, "list"),
        tap("Café da manhã a dois", PASS - 0.24),
        {**tap("Escolher presente", 0.5), "cue": "pay"}, tap("Pix", 1.46, 26),
        tap("Cartão de crédito", PASS - 0.24, 14), {"kind": "dialog", "seconds": 2.2 + PASS, "drift": 58, "cue": "card"},
    ]),
    "page-letters": (LETTERS, tour(
        (heading("Querida família", 110), 1.6), (heading("Programação", 130), 1.5),
        (heading("Casablanca Eventos", 150, last=True), 1.4), (heading("Confirme sua presença", 130), 1.2),
        (heading("Lista de presentes", 110), 1.5), (heading("Mural dos convidados", 110), 1.4))),
    "page-botanical": (BOTANICAL, tour(
        (heading("Nosso ensaio", 110), 1.5), (heading("Nossa história", 400), 1.5),
        (heading("Programação", 110), 1.3), (heading("Casablanca Eventos", 110), 1.4),
        (heading("Lista de presentes", 110), 1.5), (heading("Confirme sua presença", 130), 1.2),
        (heading("Mural dos convidados", 110), 1.4))),
    "page-exclusive": (EXCLUSIVE, tour(
        (heading("Vem com a gente", 110), 1.6), (heading("Três dias", 110), 1.5),
        (heading("O casamento", 150), 1.4), (heading("Na serra", 110), 1.4),
        (heading("Tudo para chegar", 140), 1.5), (heading("Confirme sua presença", 130), 1.2),
        (heading("Para a nossa", 110), 1.5), (heading("Mural dos convidados", 110), 1.4))),
    "page-real": (REAL, tour(
        (heading("Querida família", 110), 1.8), (heading("Programação", 470), 1.5),
        (heading("Programação", 110), 1.4), (heading("Local", 100), 1.6),
        (heading("Confirme sua presença", 130), 1.2))),
    "page-time": (LETTERS, [
        start_at(heading("Programação", 560)), rest(0.5), scroll(heading("Programação", 130)), rest(2.4),
        scroll(heading("Orientações práticas", 300)), rest(2.2), DISSOLVE,
    ]),
    "page-place": (LETTERS, [
        start_at(heading("Cerimônia e recepção", 560)), rest(0.5), scroll(heading("Cerimônia e recepção", 130)),
        rest(1.6), scroll(heading("Casablanca Eventos", 150, last=True), 1.4), rest(2.8), DISSOLVE,
    ]),
    "page-rsvp": (LETTERS, [
        start_at(heading("Confirme sua presença", 560)), rest(0.4), scroll(heading("Confirme sua presença", 130)),
        rest(0.8), rest(2.2, [(0, "(62) 99876-5432", 0, 1.2), (1, "482913", 1.4, 2.1)]), rest(1.6), DISSOLVE,
    ]),
    "page-gift": (BOTANICAL, [
        start_at(heading("Lista de presentes", 110)), rest(1.2),
        tap("Café da manhã a dois", 1.9), tap("Escolher presente", 1.3), tap("Pix", 2.0),
        tap("Cartão de crédito", 1.4), pick(5, 2.4), DISSOLVE,
    ]),
}

HEADING_TOP = """([text, last]) => {
  const all = [...document.querySelectorAll(last ? 'h1,h2,h3,p' : 'h1,h2,h3')].filter(h => h.innerText.trim().startsWith(text));
  const found = last ? all.at(-1) : all[0];
  return found ? found.getBoundingClientRect().top + scrollY : null;
}"""


# Scrolls whatever is scrollable in the open dialog by a fraction of a pixel step.
SCROLL_DIALOG = """step => {
  window.__drift = (window.__drift ?? 0) + step;
  const whole = Math.floor(window.__drift);
  window.__drift -= whole;
  const box = [...document.querySelectorAll('dialog[open], dialog[open] *, [role=dialog], [role=dialog] *')]
    .find(e => e.scrollHeight > e.clientHeight + 8 && /auto|scroll/.test(getComputedStyle(e).overflowY));
  if (box) box.scrollTop += whole;
}"""
TAP_FRAMES = 6
FADE_FRAMES = 7


def press(frame, box, share):
    """Draws the fingertip mark on the control about to be tapped."""
    scale = frame.width / PHONE["width"]
    x, y = (box["x"] + box["width"] / 2) * scale, (box["y"] + box["height"] / 2) * scale
    radius = (30 - 10 * share) * scale
    mark = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    ImageDraw.Draw(mark).ellipse([x - radius, y - radius, x + radius, y + radius],
                                 fill=(181, 139, 77, round(110 * share)))
    return Image.alpha_composite(frame.convert("RGBA"), mark).convert("RGB")


def glide(share):
    """Eased between stops, yet never still: a quarter of the way is linear."""
    eased = share * share * (3 - 2 * share)
    return 0.75 * eased + 0.25 * share


def travel_to(start, end, share):
    """Hermite path whose speed at both ends is the drift of the holds."""
    tangent = DRIFT * PASS
    s2, s3 = share * share, share ** 3
    return ((2 * s3 - 3 * s2 + 1) * start + (s3 - 2 * s2 + share) * tangent
            + (3 * s2 - 2 * s3) * end + (s3 - s2) * tangent)


def fill(field, text):
    """Types without submitting, and without the browser scrolling to the field."""
    field.evaluate("(el) => el.focus({preventScroll: true})")
    field.evaluate("""(el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', {bubbles: true}));
    }""", text)


def warm_up(page):
    """Loads lazy images and maps, and fires every reveal, before recording."""
    page.wait_for_timeout(3000)
    height = page.evaluate("document.documentElement.scrollHeight")
    for top in range(0, height, 350):
        page.evaluate("y => scrollTo({top: y, behavior: 'instant'})", top)
        page.wait_for_timeout(350)
    page.wait_for_timeout(1500)
    page.evaluate("scrollTo({top: 0, behavior: 'instant'})")
    page.wait_for_timeout(1500)


# Visitors can post on the demos' wall; only our own example messages are shown.
HIDE_VISITORS = """() => {
  const cards = [...document.querySelectorAll('li, article')].filter(card => /de \\d{4}, \\d{2}:\\d{2}/.test(card.innerText));
  for (const card of cards)
    if (!card.querySelector('li, article') && !card.innerText.includes('· exemplo')) card.remove();
}"""


def resolve(page, target, current):
    if target == FOOTER:
        return page.evaluate("document.documentElement.scrollHeight - innerHeight")
    if target is None:
        return current
    if isinstance(target, dict):
        top = page.evaluate(HEADING_TOP, [target["heading"], target["last"]])
        if top is None:
            raise SystemExit(f"heading not found: {target['heading']}")
        return top - target["offset"]
    return target


def record(browser, name):
    url, steps = CLIPS[name]
    context = browser.new_context(viewport=PHONE, device_scale_factor=2,
                                  is_mobile=True, has_touch=True, locale="pt-BR")
    page = context.new_page()
    page.goto(url, wait_until="load")
    warm_up(page)
    if url != REAL:
        page.evaluate(HIDE_VISITORS)
    frames = Path(tempfile.mkdtemp())
    count, position, cues = 0, 0.0, {}

    def shoot(top):
        nonlocal count
        page.evaluate("""([y, t]) => {
          scrollTo({top: y, behavior: 'instant'});
          for (const v of document.querySelectorAll('video')) { v.pause(); v.currentTime = t % (v.duration || 1); }
        }""", [top, count / FPS])
        page.wait_for_timeout(30)
        page.screenshot(path=str(frames / f"{count:04d}.jpg"), type="jpeg", quality=95)
        count += 1

    for step in steps:
        total = round(step["seconds"] * FPS)
        if step["cue"]:
            cues[step["cue"]] = round(count / FPS, 2)
        if step["kind"] == "start":
            position = resolve(page, step["to"], position)
        elif step["kind"] == "hold":
            drift = step.get("drift", DRIFT)
            for i in range(total):
                second = (i + 1) / FPS
                for index, text, begin, finish in step["typing"]:
                    if second >= begin:
                        share = min(1, (second - begin) / (finish - begin))
                        fill(page.locator("form input:visible").nth(index), text[:round(len(text) * share)])
                shoot(position + drift * second)
            position += drift * total / FPS
        elif step["kind"] == "travel":
            end = resolve(page, step["to"], position)
            for i in range(total):
                shoot(travel_to(position, end, (i + 1) / total))
            position = end
        elif step["kind"] == "scroll":
            end = resolve(page, step["to"], position)
            for i in range(total):
                share = (i + 1) / total
                shoot(position + (end - position) * share ** 3 * (share * (6 * share - 15) + 10))
            position = end
        elif step["kind"] == "dissolve":
            first, final = (Image.open(frames / f"{i:04d}.jpg").convert("RGB") for i in (0, count - 1))
            for i in range(total):
                Image.blend(final, first, (i + 1) / (total + 1)).save(frames / f"{count:04d}.jpg", quality=95)
                count += 1
        elif step["kind"] == "dialog":
            for i in range(total):
                page.evaluate(SCROLL_DIALOG, step["drift"] / total)
                page.wait_for_timeout(20)
                page.screenshot(path=str(frames / f"{count:04d}.jpg"), type="jpeg", quality=95)
                count += 1
        else:
            before = Image.open(frames / f"{count - 1:04d}.jpg").convert("RGB")
            picking = step["kind"] == "pick"
            target = (page.locator("select:visible").first if picking
                      else page.get_by_text(step["text"], exact=True).locator("visible=true").last)
            box = target.bounding_box()
            for i in range(TAP_FRAMES):
                press(before, box, (i + 1) / TAP_FRAMES).save(frames / f"{count:04d}.jpg", quality=95)
                count += 1
            if picking:
                target.select_option(index=step["option"])
            else:
                target.click()
            page.wait_for_timeout(2500)
            for i in range(total):
                page.evaluate(SCROLL_DIALOG, step["drift"] / total)
                page.wait_for_timeout(20)
                path = frames / f"{count:04d}.jpg"
                page.screenshot(path=str(path), type="jpeg", quality=95)
                if i < FADE_FRAMES:
                    after = Image.open(path).convert("RGB")
                    Image.blend(before, after, glide((i + 1) / (FADE_FRAMES + 1))).save(path, quality=95)
                count += 1
    context.close()
    encode = ["ffmpeg", "-v", "error", "-y", "-framerate", str(FPS), "-i", str(frames / "%04d.jpg"), "-an",
              "-vf", f"scale={WIDTH}:-2:flags=lanczos", "-c:v", "libx264", "-preset", "veryslow",
              "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
    wound = name.startswith("take-")
    # A wound clip has a keyframe every 5 frames and no B-frames: it winds as
    # smoothly as with one per frame, at a third of the bytes. At 10 it does not.
    encode += (["-crf", "30", "-g", "5", "-keyint_min", "5", "-sc_threshold", "0", "-bf", "0"] if wound
               else ["-crf", "28"])
    subprocess.run([*encode, str(OUT / f"{name}.mp4")], check=True)
    poster = OUT / "posters" / f"{name}-0.jpg" if wound else OUT / f"{name}.jpg"
    poster.parent.mkdir(exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(OUT / f"{name}.mp4"), "-frames:v", "1",
                    "-q:v", "4", str(poster)], check=True)
    shutil.rmtree(frames)
    return {"duration": round(count / FPS, 2), "cues": cues}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    table = OUT / "timelines.json"
    timelines = json.loads(table.read_text()) if table.exists() else {}
    with sync_playwright() as playwright:
        # Without process isolation the map iframe paints at the page's pixel density.
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM"),
            args=["--disable-site-isolation-trials", "--disable-features=IsolateOrigins,site-per-process"])
        for name in sys.argv[1:] or CLIPS:
            timeline = record(browser, name)
            if name.startswith("take-"):
                timelines[name] = timeline
                table.write_text(json.dumps(timelines, indent=2) + "\n")
            print(name, timeline, (OUT / f"{name}.mp4").stat().st_size // 1024, "KB", flush=True)
        browser.close()


if __name__ == "__main__":
    main()
