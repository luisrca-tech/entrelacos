# Entrelaços narrative landing

Standalone static Astro app: `@entrelacos/landing`, default development port 4323.
The page presents the product independently from the illustrative weddings.
The canonical integration preview currently uses port 4324 while Frame's earlier
worktree preview occupies 4323.

## Development and validation

Use Ubuntu Node 24 and Bun 1.3.14 from the repository root:

```sh
bun install --frozen-lockfile
bun run --cwd apps/landing dev
bun run --cwd apps/landing typecheck
bun run test apps/landing/src scripts/landingIntegration.test.ts
```

To see the landing with the exclusive model (Rota do Sim) running locally, run
`bun run dev:exclusive` from the repository root: the demo starts on port 4325,
the landing on 4323, and the landing links point to the local demo. Ctrl+C stops
both.

Production builds require public destinations:

```sh
PUBLIC_SITE_URL=https://entrelacosbr.site/ \
PUBLIC_BOTANICAL_DEMO_URL=https://demo-botanico.entrelacosbr.site/ \
PUBLIC_LETTERS_DEMO_URL=https://demo-cartas.entrelacosbr.site/ \
bun run --cwd apps/landing build
bun run check:public-builds
```

`PUBLIC_EXCLUSIVE_DEMO_URL` is optional: without it the Rota do Sim model
on the home page, the example link in the Site Exclusivo card and the demo links
of the search pages stay hidden, so a build never points at a demo that is not
deployed. `scripts/buildShowcase.ts`
sets it to `demo-exclusivo(-dev).entrelacosbr.site`; deploy that Worker before
merging, or those links will not open.

These are prepared destinations, not publication evidence. Development defaults
are localhost ports 4323, 4321 and 4322. The contact buttons open the approved
Entrelaços WhatsApp number with a prefilled message. Set `PUBLIC_CONTACT_URL` to
override that link with a verified HTTPS contact destination.

Production builds reject missing, invalid, credential-bearing or loopback URLs.
Demo URLs must differ. No database, payment, Cloudflare or authentication secrets
belong in this app. Turbo tracks every public destination variable.

The static Worker configurations prepare `entrelacos` and `entrelacos-dev`.
The deployment coordinator must select the verified EntreLaços account explicitly.
The public artifact gate includes this app and both independent demos.

Set the Cloudflare Workers Builds root directory to the repository root (`/`)
for production builds and branch previews. Use the build command for the
target Worker so the artifact gets the correct canonical and demo URLs.

| Worker | Production branch | Build command |
| --- | --- | --- |
| `entrelacos` | `main` | `bun scripts/buildShowcase.ts landing production` |
| `entrelacos-dev` | `development` | `bun scripts/buildShowcase.ts landing development` |

For a branch preview, run
`node apps/landing/node_modules/wrangler/bin/wrangler.js preview --config apps/landing/wrangler.jsonc`.
Append `--env dev` for `entrelacos-dev`. Existing previews keep their own
settings, so check them individually after a change to the preview defaults.

## Search engines

**Indexability.** `src/indexability.ts` owns the only decision: a build is
indexable when the origin of `PUBLIC_SITE_URL` is exactly
`https://entrelacosbr.site`. Every other build (development, CI, localhost)
renders `noindex, nofollow`. Each page prints
`robotsContent(config.siteUrl)`; a test rejects a page that does not.

**Sitemap.** `src/crawlFiles.ts` writes `/sitemap.xml` at the end of the build
from the pages Astro emitted. New pages, including dynamic routes, enter the
sitemap by themselves: there is no list to edit. The rendered HTML decides, so
the 404 page, `noindex` pages and pages whose canonical is another URL stay
out; the last case prints a build warning. There is no `lastmod`, because the
build does not know when the content changed.

**robots.txt** comes from the same hook. It always allows everything; only an
indexable build has a sitemap and advertises it. Do not add `Disallow` to
development: crawlers must reach a page to read its `noindex`.

**URLs** have no trailing slash, except the home page. `trailingSlash` and
`build.format` in `astro.config.mjs` match `html_handling` in `wrangler.jsonc`.

**Structured data.** `src/structuredData.ts` renders the JSON-LD of the home page
and of the search pages from the constants behind the visible text. State only
what the page shows.

**Verification values.** Google Search Console and Bing Webmaster Tools give a
meta tag; use only its `content` value. For production, commit it in
`LANDING_SITE_VERIFICATION` (`scripts/showcaseBuildEnvironment.ts`): the values
are public. `PUBLIC_GOOGLE_SITE_VERIFICATION` and
`PUBLIC_BING_SITE_VERIFICATION`, when set in the environment, win over the
committed ones. An empty value omits the tag and a malformed one fails the build.
Keep the code after the verification: Google checks it again periodically.

### Search pages

`src/pages/[...slug].astro` renders every page listed in `src/guides/registry.ts`.
A page is a typed object (`src/guides/types.ts`): title, description, headline,
sections made of blocks, questions, sources and related pages. Copy may hold
`[label](href)`, `**strong**` and `[^n]` for source n.

To add one, write its content file, register it, and link it from another page
or from `src/guides/footerLinks.ts`. The breadcrumb, the JSON-LD, the closing
WhatsApp band and the sitemap entry come by themselves.

- Our own prices, fees and deadlines come from `src/guides/facts.ts`, which reads
  the constants of the product. Do not type them in the copy; a test looks for
  literal prices.
- Numbers of other companies live only in `src/guides/competitors.ts`, with their
  sources. Change `checkedOn` only after opening every source again: the page
  prints that date.

### Worker

`worker/index.ts` runs before the static assets:

- `http://` and `www.entrelacosbr.site` go to the canonical HTTPS address with one
  301 that keeps the path and query. Only `entrelacosbr.site` hosts redirect.
- Every host other than `entrelacosbr.site` (development, workers.dev, previews)
  gets `X-Robots-Tag: noindex, nofollow`, whatever the build was.
- Everything else is the asset response.

`run_worker_first` skips the hashed and heavy folders (`/_astro`, `/brand`,
`/product`, `/real`, `/team`) to save invocations, so those files get neither the redirect
nor the header. List a new heavy folder there.

`env.dev` inherits `main`, `assets` and `preview_urls`; an `assets` block there
would replace the whole object. `dev.host` keeps `wrangler dev` on localhost:
without it Wrangler hands the Worker the production host and every local request
redirects to the real site. If the installed runtime is older than
`compatibility_date`, `wrangler dev` does not start; pass the date it reports:

```sh
bun scripts/buildShowcase.ts landing production
cd apps/landing
node node_modules/wrangler/bin/wrangler.js dev --compatibility-date 2026-09-15
```

## Story and motion

The home page is `src/pages/index.astro`, made of the sections in
`src/components/home`. Its copy and facts live in `src/home/content.ts` and
`src/landingOffer.ts`.

The opening (`OneTake.astro`) has two layouts over the same markup:

- **Page**, the default: touch, small screens and reduced motion. The texts
  scroll one after another, each with its own looping clip, and the list of
  sites is swiped sideways. Nothing is pinned, so a fast flick behaves as on any
  page.
- **Stage**, on wide screens with a mouse (`STAGE` in `src/home/scrollScene.ts`,
  the same query as in `one-take.css`): the texts scroll just the same, and one
  phone stays pinned beside them from the headline to the gifts.

The scroll always belongs to the reader. No script smooths the wheel, picks a
resting place or moves the page: an earlier version did both, and the two undid
each other, so sections came back by themselves. On the stage:

- `src/home/readingStep.ts` tells which text is being read from where the texts
  are. That one is whole, its neighbours wait in a lighter ink, and the phone
  shows its screen. A fast scroll goes straight to the text where it ends.
- `src/home/one-take-timeline.ts` lists the steps and the clip moments they land
  on, read from `timelines.json`. `src/home/shotPlayer.ts` plays the clip on to
  a screen just ahead and fades to any other; a clip is never seen rewinding.
- On the steps with a list of sites the phones fan out (`SiteDeck.astro`). Two
  sites show both links; from three on, only the front one is open. The
  real couple comes right after the models: one phone alone plays their whole
  site, on both layouts (`CoupleShowcase.astro`).
- `src/home/clipQueue.ts` fetches the clips of the phones one at a time: the
  pinned one first, then those beside it, then the next one in the direction of
  the reader. Until the page has loaded only the first one comes. A jump drops
  what is on its way. The clips of the pinned phone are held in memory, because
  the static hosting answers no range requests.

`scripts/record_product_clips.py` records every phone clip (Playwright, Pillow
and ffmpeg):

- `take-*` follow the steps and hold a keyframe per second: any moment shows
  within a frame or two, at about a quarter of the bytes of a keyframe per frame.
- `page-*` loop by themselves: they scroll, stop, and scroll on. The ones of the
  sites go from the cover to the footer and serve both layouts.

`take-gift` and `page-gift` show the card total that the couple's panel shows for
the same gift (`panel-payout`). The total follows the current fees, so record the
three together or not at all.

A clip waits where it was while it is out of sight. Those that scroll with their text
are fetched only once a good part of them is on screen
(`src/home/clipPlayback.ts`). The sheets of the couple's
panel come from the tutorial clips: `scripts/cut-panel-clips.sh`.

On the page layout `src/home/ringReveal.ts` slides the rings down the phone of the
headline with the scroll, and they uncover it. Without script it is simply whole.

Entrances outside the scene follow `src/home/motion.css`: one duration, one
curve, one gap. Links inside the page travel with the browser's own
`scroll-behavior: smooth`. Under reduced motion nothing is pinned, links jump and
no clip starts by itself.

`bun run check:landing-scroll` scrolls the built page in a real Chrome with mouse
and trackpad gestures, down and up, and fails if the position or the text ever
goes the other way. CI runs it after the build; locally, `CHROME_PATH` points to
another Chromium.

To add a model, add it to `models` in `OneTake.astro` with its `page-*` clip, and
give it a page in `src/guides/models.ts`; to add a couple or their feedback, edit
`src/home/realCouples.ts`. A couple needs three screens in `public/real`, for the
examples page; the first one, shown on the home page, also needs its `page-real`
clip. Record and capture only the public page, and look at each result: no guest
names, phones, messages or amounts.
The third model, Rota do Sim, is the example of the Site Exclusivo plan; its
`page-exclusive` clip was recorded from a local build with
`EXCLUSIVE_URL=http://localhost:4325/ python3 scripts/record_product_clips.py page-exclusive`
(the other `*_URL` variables do the same for the other sites).

## Tutorial videos

Tutorial clips come from the production R2 folder by default
(`https://media.entrelacosbr.site/tutorials/v1/`); a non-empty
`PUBLIC_TUTORIAL_VIDEO_BASE_URL` points the build at another folder. A published `landing-how-it-works` clip adds a "▶ Ver como funciona"
link beside the hero actions; `payouts-fees-withdrawal` and `data-privacy` add
the same link to the closest FAQ answers (home: `film` in `src/home/content.ts`; `/duvidas`: the `tutorial`
field in `src/faqContent.ts`). Links open the clip in one native `<dialog>`
(`src/tutorialDialog.ts`). Unpublished clips render nothing. They are resolved
in `src/landingTutorials.ts`; the clip catalog lives in
`@entrelacos/ui/tutorial-video`. Production builds ignore a loopback base URL.

## Medição de anúncios (Meta Pixel e GA4)

A landing (e só ela: nunca os sites dos casais, os demos ou o admin) pode
carregar o Meta Pixel, que cobre Instagram e Facebook, e o Google Analytics 4.
Tudo fica em `src/landingTracking.ts` e `src/components/LandingTracking.astro`,
incluído em `index.astro`, `duvidas.astro` e `[...slug].astro`.

| Variável | Formato | Efeito quando vazia |
| --- | --- | --- |
| `PUBLIC_META_PIXEL_ID` | só dígitos, ex.: `123456789012345` | Meta Pixel não carrega |
| `PUBLIC_GA4_MEASUREMENT_ID` | `G-XXXXXXX` | GA4 não carrega |

As duas são opcionais e não entram em `landingConfig`: sem nenhuma delas, a
página não mostra o aviso de cookies nem carrega script de terceiros. Um valor
preenchido com formato inválido falha o build, para não publicar um ID com erro
de digitação. Os IDs são públicos por natureza, mas não devem ser commitados.

### Onde configurar no Cloudflare

Os valores são lidos no build (o Astro embute variáveis `PUBLIC_*` no HTML),
então são **variáveis de build**, não `vars` do `wrangler.jsonc`. No painel:
Workers & Pages → Worker → Settings → Build → Variables and secrets.

- Produção: Worker `entrelacos` (branch `main`).
- Desenvolvimento: Worker `entrelacos-dev` (`env.dev`, branch `development`).
  Use um pixel/stream de teste ou o mesmo ID, sabendo que o tráfego de
  `dev.entrelacosbr.site` entra nos relatórios.

Depois de alterar uma variável, dispare um novo build. Para builds locais ou
`wrangler preview`, exporte as variáveis antes de
`bun scripts/buildShowcase.ts landing <ambiente>`; o Turbo já as inclui na
chave de cache.

### Consentimento (LGPD)

O aviso aparece no rodapé da janela só quando há pelo menos um ID. Meta e GA4
carregam apenas depois de "Aceitar"; "Recusar" não carrega nada. A escolha fica
em `localStorage` (`entrelacos-tracking-consent`). Para rever o aviso, apague
essa chave nas ferramentas do navegador. Ainda não há página de política de
privacidade; quando existir, inclua o link no aviso.

### Eventos

| Interação | Meta Pixel | GA4 | `content_name` |
| --- | --- | --- | --- |
| Carregar a página | `fbq('track', 'PageView')` | `page_view` (via `gtag('config', id)`) | — |
| Link para o Botânico | `fbq('track', 'ViewContent', …)` | `gtag('event', 'view_demo', …)` | `Cinema Botânico` |
| Link para as Cartas ou o mural | `fbq('track', 'ViewContent', …)` | `gtag('event', 'view_demo', …)` | `Cartas do Nosso Sim` |
| Link para a Rota do Sim | `fbq('track', 'ViewContent', …)` | `gtag('event', 'view_demo', …)` | `Rota do Sim` |
| Link de contato (WhatsApp) | `fbq('track', 'Contact', …)` | `gtag('event', 'contact_whatsapp', …)` | `cabecalho`, `menu`, `inicio`, `fechamento`, `duvidas` ou o endereço da página de busca com `-` no lugar de `/` |

A posição vem do atributo `data-track-position` mais próximo do link. O evento é
registrado na fase de captura do clique, sem `preventDefault`, então a navegação
não espera a rede; o envio depende do próprio `fbevents.js`/`gtag.js`. Marque
`Contact` como conversão no Gerenciador de Eventos e `contact_whatsapp` como
evento principal no GA4.

### Origem do anúncio no WhatsApp

A mensagem pré-preenchida é pronta e sem lacunas: "Olá! Conheci o Entrelaços
pelo site e quero saber mais sobre o site para o nosso casamento." Se a URL de
entrada tiver `utm_source`, `utm_campaign` ou `fbclid`, a origem entra na própria
frase, sem código visível: `instagram`/`ig` vira "pelo Instagram",
`facebook`/`fb` vira "pelo Facebook" e qualquer outro anúncio vira "por um
anúncio". A campanha não aparece na mensagem; compare campanhas pelos eventos
`Contact` e `contact_whatsapp` no Pixel e no GA4. A origem vale para a aba
inteira (`sessionStorage`), inclusive em `/duvidas`. Isso independe do
consentimento: o texto é visível ao visitante antes de enviar.

Padrão sugerido para os anúncios:

```text
utm_source=instagram&utm_medium=paid&utm_campaign=<nome>
utm_source=facebook&utm_medium=paid&utm_campaign=<nome>
```

No Gerenciador de Anúncios também funciona
`utm_source={{site_source_name}}&utm_medium=paid&utm_campaign={{campaign.name}}`
(`ig` e `fb` são reconhecidos).

### Como testar

1. Faça o build com IDs de teste e sirva `dist`, ou use o ambiente dev.
2. Meta: com a extensão Meta Pixel Helper, aceite o aviso e confira `PageView`,
   depois clique em um demo (`ViewContent`) e no WhatsApp (`Contact`). No
   Gerenciador de Eventos → fonte de dados → "Testar eventos", informe a URL e
   veja os eventos chegando com `content_name`.
3. GA4: abra a página pelo Tag Assistant (tagassistant.google.com), que ativa o
   modo de depuração, e acompanhe em Administrador → DebugView os eventos
   `page_view`, `view_demo` e `contact_whatsapp`.
4. Recuse o aviso em outra janela anônima e confirme na aba Rede que nenhuma
   requisição a `connect.facebook.net` ou `googletagmanager.com` acontece.
5. Abra `/?utm_source=instagram&utm_campaign=teste` e passe o mouse no botão de
   WhatsApp: a mensagem diz "Conheci o Entrelaços pelo Instagram".

Próximo passo: a API de Conversões (CAPI) da Meta, enviando `Contact` pelo
servidor para reduzir a perda por bloqueadores. Não faz parte desta entrega.

## Assets

`public/product` holds recordings and stills of the public demos, of a real client
site and of the couple's panel with sample data. `public/real` holds screens of
that client site. `public/team` holds photos of the two partners, supplied by them. The rings are original SVG geometry.
`public/favicon.svg` is Frame's original loop mark. `public/social-card.png` is
original vector artwork rasterized to 1200 x 630.

## Evidence and limits

`work/showcaseIntegrationReport.md` records the integration hashes, tests,
Cloudflare read-only inventory, rollback references and prepared deployment
commands. HTTP/build checks do not establish rendered desktop/mobile appearance,
animation quality or real keyboard acceptance. Those checks remain independent
QA work before launch. No public URL is claimed as newly deployed.

Primary implementation references: Cloudflare
Wrangler authentication-profile, configuration and environment-variable docs.

## Editorial structure

The home page has five parts: the opening scene (headline, models, a real couple,
guests and gifts), the people behind the service, plans and process, FAQ, and
the final action. Header links land on the topics of the scene; the older
`experiencia` and `dashboard` anchors still reach the guests topic. Operational
copy uses "painel do casal". The WhatsApp contact appears in the desktop header,
the mobile menu, the introduction, the plans and the closing section. Search
pages have it in the header and once near the end.

### Listening

The stage first followed the scroll position, with half-faded texts whenever the
hand stopped in between; on phones a fast flick froze the view and skipped
topics. Steps that run on their own time replaced it on desktop, and a plain
page replaced it on touch. Full scroll snapping was rejected: it takes the
scroll away from the reader.

This opening replaced the CSS 3D rings, model covers and gift box. Two other
directions were built and discarded: guest and couple side by side, and a camera
over a wedding table. A synthetic panel could not tell the three apart; the owner
chose this one by its motion (`docs/audience/reports`). The couple shown as real
is a client with a published site; the other couples are labelled as fictional.
