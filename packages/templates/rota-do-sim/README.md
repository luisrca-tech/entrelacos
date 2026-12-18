# `@entrelacos/template-rota-do-sim`

Rota do Sim: a wedding in another city or country, told as a trip. It is the
structural example of the **Site Exclusivo** plan, so it shares no layout with
Cartas do Nosso Sim or Cinema Botânico. Import components and content types from
`@entrelacos/template-rota-do-sim/v1` and `theme.css` in the host Tailwind entry.

## What is different

- **Navigation.** A page switch at the top (invitation / travel guide) and a
  bottom dock with the sections of the current page, highlighted as you scroll.
  Over a paged gift list it gives its place to the page controls and comes back
  after the last gift. It is built for the thumb: guests open the site on the phone.
- **Two pages.** The home page invites; `GuideCover`, `Arrival`, `Stay`,
  `Checklist`, `Essentials` and `Outings` compose a travel guide page.
- **Type and colour.** Fraunces for names and headings, Figtree for text and
  labels, DM Mono only for the board, clocks and codes. Navy and paper with one
  sunset accent. All fonts are self-hosted under the SIL Open Font License (`src/assets/*-OFL.txt`).
- **Cover.** The couple's photo fills the screen and the facts sit on a boarding
  pass. Pick a wide photo with the couple to the right: names go on the left.
- **Monogram.** `Monogram.astro` draws any two initials in an aircraft window,
  parted by a flight line, in the top bar and the footer.
- **Page edges.** The same inset as the other templates, with no extra maximum
  width, so wide screens are used in full.
- **Motion.** An aircraft window widens into the cover photo; a split-flap board
  settles the date and destination;
  stamps are pressed onto the postcard; the route draws itself and a plane flies
  it. Under reduced motion everything is still
  and the board shows its final text. Without scripts, all content is visible.

## Behaviour (tested in `src/runtime`)

- `splitFlap.ts`: frames of the board.
- `timeZones.ts`: offsets, wall-clock to instant, "4 horas a mais".
- `calendar.ts`: the weekend `.ics` (UTC, escaped, folded lines).
- `checklist.ts`: the documents list saved in `localStorage`.
- `countdown.ts`: days left at the destination.
- `client.ts`: wires them to the page.

The host supplies every text, photo, date, map URL and the guest features
(`FeatureSection` and `GiftSection` frame `@entrelacos/wedding-features`).
Content validators reject repeated ids, unknown time zones, events that end
before they start and unsafe links.

## Listening

A theme switch on an existing template was rejected: the audience's complaint is
"parece template com as cores trocadas", so the Exclusive example changes
structure, navigation, type and motion. Lenis was not used; native scrolling
keeps the dock and anchors predictable on phones. Fictional hotel names were
rejected in favour of areas with map searches and a code marked as an example.
