import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { faqTopics } from "./faqContent";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const home = read("./pages/index.astro");
const questionsPage = read("./pages/duvidas.astro");
const styles = read("./styles/landing.css");

describe("landing tutorial placement", () => {
  it("no longer has a walkthrough section", () => {
    expect(home).not.toContain('id="como-funciona"');
    expect(home).not.toContain("walkthrough");
    expect(styles).not.toContain(".walkthrough");
  });

  it("links the narrated clip from the hero actions, only when published", () => {
    const hero = home.slice(
      home.indexOf('id="inicio"'),
      home.indexOf('id="modelos"'),
    );
    expect(hero).toContain("<TutorialLink clip={tutorials.howItWorks?.clip}");
    expect(home).toContain("<TutorialDialog");
  });

  it("offers the fees and data clips from the FAQ answers", () => {
    expect(home).toContain('"payouts-fees-withdrawal"');
    expect(home).toContain('"data-privacy"');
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
