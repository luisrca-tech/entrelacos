import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { faqTopics } from "./faqContent";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const home = read("./pages/index.astro");
const scene = read("./components/home/OneTake.astro");
const content = read("./home/content.ts");
const questionsPage = read("./pages/duvidas.astro");
const styles = read("./styles/landing.css");
const link = read("./components/TutorialLink.astro");
const dialog = read("./components/TutorialDialog.astro");

describe("landing tutorial placement", () => {
  it("no longer has a walkthrough section", () => {
    expect(home).not.toContain('id="como-funciona"');
    expect(home).not.toContain("walkthrough");
    expect(styles).not.toContain(".walkthrough");
  });

  it("links the narrated clip from the hero actions, only when published", () => {
    expect(scene).toMatch(
      /<div class="hero-actions"[\s\S]*?<TutorialLink clip=\{film\} \/>\s*<\/div>/,
    );
    expect(content).toContain('"landing-how-it-works"');
    expect(home).toContain("<TutorialDialog");
  });

  it("keeps links hidden without JavaScript and the dialog out of smooth scrolling", () => {
    expect(link).toMatch(/<button[^>]*\shidden\b/);
    expect(dialog).toContain("data-lenis-prevent");
    expect(styles).toContain("html:has(.tutorial-dialog[open])");
  });

  it("offers the fees and data clips from the FAQ answers", () => {
    expect(content).toContain('"payouts-fees-withdrawal"');
    expect(content).toContain('"data-privacy"');
    expect(questionsPage).toContain("<TutorialLink");
    const linked = faqTopics.flatMap((topic) =>
      topic.questions.flatMap((item) =>
        item.tutorial ? [[item.question, item.tutorial]] : [],
      ),
    );
    expect(linked).toEqual([
      ["Como vocês usam os nossos dados e os dos convidados?", "data-privacy"],
      ["Quanto custa sacar?", "payouts-fees-withdrawal"],
    ]);
  });
});
