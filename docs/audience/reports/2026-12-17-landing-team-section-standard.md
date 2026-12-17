# Audience panel — team section on the home page (mobile) · standard · 2026-12-17

- **Question:** does a section with the two people behind Entrelaços raise trust?
- **Arms:** the same build of the new home page, captured in the same run:
  - **t0 without-team:** the section removed from the page.
  - **t1 with-team:** "Quem faz o site de vocês também vai se casar", between the real couple and the plans.
- **Shared by both arms:** paced opening scene, answers within 8 hours every day, the site can stay online if agreed beforehand.
- **Capture:** 390×844, one still per topic of the opening scene and 700 px steps after it, FAQ open (20 and 22 images).
- **Tier:** standard. P01–P10, one Sonnet sample per arm (20 responses), one blind Opus rater, anchor set A. Audience version 1.
- **Raw material:** [`2026-12-17-landing-team-section-standard/`](./2026-12-17-landing-team-section-standard/).

> Synthetic panel: directional only. Ten people per arm, one sample each; a difference under 0.3 is noise.

## Result (weighted mean 1–5, top-2 in parentheses)

| construct | buyers, without | buyers, with | change | everyone, change |
| --- | --- | --- | --- | --- |
| comprehension | 3.58 (58%) | 3.60 (59%) | +0.02 | 0.00 |
| relevance | 4.05 (77%) | 4.17 (83%) | +0.12 | +0.09 |
| **trust** | 2.99 (25%) | 2.98 (24%) | **0.00** | 0.00 |
| **intent** | 3.48 (57%) | 3.83 (72%) | **+0.35** | +0.24 |

## Reading

- **The hypothesis was not confirmed: trust did not move.** The section answers "who is behind this" but raises "only two people: what if one falls ill?".
- **Buyer intent rose past the noise threshold, on few shoulders.** The gain comes from P03 (+1.80) and P02 (+1.15), with P09 (+0.55). P01 fell (−0.90), and so did the wedding planner, P04 (−0.80).
- **Positivity warning.** Non-buyers (S5) also rose, by +0.38, as much as buyers. Part of the lift is probably not real.
- Not comparable with the earlier rounds of the same day: other captures, another rating session.

## What they said about the section

- For: "dá rosto pra empresa" (P02) · "também é noiva, passam confiança" (P03) · "parece gente de verdade e não golpe" (P05) · "me dá confiança" (P06) · "um casal que também vai casar passou confiança" (P07).
- Against: "se o Luis Felipe ficar doente ou sumir?" (P01) · "se um adoecer, quem responde?" (P07) · "vão dar conta se encher de casal?" (P10) · "bom MVP de dois caras, não uma operação" (P08) · "Quem são esses dois?" (P09).

## What still blocks trust in both arms

1. One real couple and no testimonials.
2. Paying before seeing the site: many ask to pay after approval, or for a refund guarantee.
3. Who sends the PIN to the guests, and how.
4. Eight hours is still long on the wedding day.
5. What "Exclusivo, até R$ 500" changes.
6. Whether the couple can have their own domain, and lodging tips for guests.

## Decision

Kept on the page: intent and relevance rose and no overall construct fell. It is one component (`src/components/home/Team.astro`) and one commit, so it is easy to remove. Items 2, 3 and 4 are the next candidates to move trust; they are business decisions.

All 20 responses were read; none was dropped or rerun.
