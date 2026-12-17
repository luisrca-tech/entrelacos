# Audience panel — landing reinterpretations (mobile) · standard · 2026-12-17

- **Piece:** four arms of the home page, each shown to a separate persona instance:
  - **a0 control:** current landing. These ten responses are reused from the 2026-12-16 round and were rated again here, blind, with the new ones.
  - **a1 one-take:** `/variants/one-take`. One phone stays on screen from the hero to the real couple.
  - **a2 two-sides:** `/variants/two-sides`. Guest's phone on the left, couple's panel on the right, tied by a gold thread.
  - **a3 tabletop:** `/variants/tabletop`. The scroll is a camera over a table of invitation, phones and panel sheets.
- **Capture:** 390×844 phone screenshots, 26 per new arm, FAQ open.
- **Tier:** standard. Personas P01–P10, one Sonnet sample each per arm (40 responses). One Opus rater with anchor set A rated all 40 blind and shuffled.
- **Audience:** `docs/audience/entrelacos.md` version 1.
- **Decision asked:** would you message Entrelaços on WhatsApp to order your wedding site, or send it to someone who is getting married?
- **Raw material:** [`2026-12-17-landing-reinterpretations-standard/`](./2026-12-17-landing-reinterpretations-standard/).

> Synthetic panel: directional only. Personas saw stills, so the motion was not judged. A gain under 0.3 is noise.

## Constructs (weighted, 1–5, top-2 in parentheses)

| construct | control | one-take | two-sides | tabletop |
| --- | --- | --- | --- | --- |
| comprehension | 3.22 (34%) | 3.38 (43%) | 3.36 (42%) | 3.38 (42%) |
| relevance | 3.42 (53%) | 3.50 (56%) | 3.54 (58%) | 3.51 (57%) |
| trust | 2.54 (7%) | 2.67 (11%) | 2.58 (8%) | 2.62 (9%) |
| **intent** | 3.28 (46%) | 3.63 (60%) | 3.62 (60%) | 3.67 (63%) |

Intent by segment:

| segment | control | one-take | two-sides | tabletop |
| --- | --- | --- | --- | --- |
| buyers S1+S2+S3 | 3.52 | 3.77 | 3.71 | 3.82 |
| S1 core couples (P01, P06, P07) | 3.85 | 4.10 | 3.98 | 4.18 |
| S2 premium (P02, P08) | 3.23 | 3.45 | 3.65 | 3.68 |
| S3 price-sensitive (P03, P09) | 3.25 | 3.52 | 3.30 | 3.33 |
| S4 assessora (P04) | 2.35 | 3.45 | 3.45 | 3.70 |
| S5 non-buyers (P05, P10) | 2.65 | 3.05 | 3.27 | 2.90 |

## Reading

- **The three reinterpretations tie.** Their buyer intent spans 0.11, far below noise. The panel does not pick a winner.
- **Gain over control among buyers:** +0.25 one-take, +0.19 two-sides, +0.30 tabletop. Only tabletop touches the 0.3 threshold, and only just.
- **Sentinel warning.** Non-buyer intent rose by +0.40 (one-take), +0.62 (two-sides) and +0.25 (tabletop). In one-take and two-sides it rose more than buyer intent, so part of that lift is general positivity. Tabletop is the only arm where buyers rose more than non-buyers, by a hair.
- **Trust barely moved** (+0.04 to +0.13) and stays under 3. Design does not answer the trust objections.

## What the personas said

Pulled them in, across the new arms: the price stated up front, the panel that counts who confirmed, "100% of the gift is yours" with the statement as proof, phone plus PIN with no app, and the family questions ("são bem a minha família", P01, tabletop). The real couple was credited in most one-take and tabletop responses; in two-sides several personas (P01, P05, P06, P09, P10) missed it or still called the examples fictitious.

Against a specific arm:

- **one-take:** P04 saw a panel sheet overlapping the phone.
- **tabletop:** P01, P02 and P09 noticed empty areas while scrolling. These are the camera moves between objects, frozen in a still.

Against every arm, and not fixable by layout:

1. One real couple is not enough; they want testimonials. (The page is ready for more couples, messages and audio: `apps/landing/src/home/realCouples.ts`.)
2. A single person in the footer: "what if they disappear?"
3. The site goes offline three months after the wedding and data is deleted. They want to download photos and messages.
4. 24 h support sounds slow in the wedding week.
5. The guest pays the gift fee, above all on the card.
6. "Exclusivo, até R$ 500" is vague about what changes.
7. What the couple can edit later, and whether there is a guest limit.

## Flags

- **Control is not a clean baseline.** It was captured on another day and with another font fallback, and its responses were reused. The same responses scored 3.38 overall intent yesterday and 3.28 today, so rater drift alone is about 0.1.
- Two personas per segment, one for S4: segment differences are anecdotes.
- All 30 new responses were read. None was dropped or rerun. P08's marketing vocabulary fits the persona.
- The CSS edits made after capture (hero ring size in two-sides, text width in one-take) were not re-measured.

## Recommendation

Choose by watching the motion, which the panel could not see. The panel gives tabletop a very slight edge, not a verdict. Items 2, 3, 4 and 6 above are commercial decisions that will move trust more than the choice of layout.

## Outcome

The owner chose one-take for its motion and asked for a tighter rhythm. It became the home page; two-sides and tabletop were discarded.
