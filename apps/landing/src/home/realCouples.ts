/** Something the couple sent us, published with their permission. */
export type Feedback = {
  /** Who sent it, as it should appear: "Isabelly". */
  from: string;
  /** The message, or the transcript when there is an audio. */
  text: string;
  /** Voice message: file under public/real and its length in seconds. */
  audio?: { src: string; seconds: number };
};

export type RealCouple = {
  names: string;
  /** Wedding day, YYYY-MM-DD. */
  date: string;
  place: string;
  city: string;
  url: string;
  /** Phone clip in public/product (see scripts/record_product_clips.py). */
  clip: string;
  /**
   * Opening, letter and one useful section, 540x1168 in public/real. Taken from
   * the public page only: no guest names, phones, messages or amounts.
   */
  screens: { src: string; alt: string }[];
  /** What in the site came from them. */
  note: string;
  feedback?: Feedback[];
};

/**
 * Real client sites; the first one is shown on the home page, right after the
 * models, and on the examples page. To add a couple: record a tour of their
 * site, capture its three screens, append an entry here, and add `feedback` as
 * messages and audios arrive.
 */
export const realCouples: RealCouple[] = [
  {
    names: "Luis Gustavo & Isabelly",
    date: "2027-01-23",
    place: "Chácara Espaço Beija Flor",
    city: "Goiânia",
    url: "https://luis-e-isabelly.entrelacosbr.site/",
    clip: "page-real",
    screens: [
      {
        src: "/real/luis-e-isabelly-opening.webp",
        alt: "Abertura do site de Luis Gustavo e Isabelly no celular: nomes, data, local e uma foto do casal",
      },
      {
        src: "/real/luis-e-isabelly-letter.webp",
        alt: "A carta de Luis Gustavo e Isabelly aos convidados, em letra manuscrita verde",
      },
      {
        src: "/real/luis-e-isabelly-schedule.webp",
        alt: "Programação do casamento de Luis Gustavo e Isabelly, com horário, local e traje",
      },
    ],
    note: "As fotos, a carta e o verde são deles. O modelo é o Cartas do Nosso Sim.",
  },
];

const dayInBrazil = (moment: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
    moment,
  );

/** The wedding day in words, and whether it is already over. */
export function wedding({ date }: Pick<RealCouple, "date">, now: Date) {
  const day = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
  return { day, isOver: dayInBrazil(now) > date };
}

/** "Casam em…" until the wedding day is over, "Casaram em…" afterwards. */
export function weddingLine(
  { date, place }: Pick<RealCouple, "date" | "place">,
  now: Date,
): string {
  const { day, isOver } = wedding({ date }, now);
  return `${isOver ? "Casaram" : "Casam"} em ${day}, na ${place}.`;
}

export const formatAudioLength = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
