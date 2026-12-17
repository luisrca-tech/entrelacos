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
  url: string;
  /** Phone clip in public/product (see scripts/cut-page-clips.sh). */
  clip: string;
  /** What in the site came from them. */
  note: string;
  feedback?: Feedback[];
};

/**
 * Real client sites; the first one is also the last screen of the opening
 * scene. To add a couple: record their site, cut its page clip, append an entry
 * here, and add `feedback` as messages and audios arrive. With two or more the
 * phones fan out on a desktop and are swiped on a phone.
 */
export const realCouples: RealCouple[] = [
  {
    names: "Luis Gustavo & Isabelly",
    date: "2027-01-23",
    place: "Chácara Espaço Beija Flor",
    url: "https://luis-e-isabelly.entrelacosbr.site/",
    clip: "page-real",
    note: "As fotos, a carta e o verde são deles. O modelo é o Cartas do Nosso Sim.",
  },
];

const dayInBrazil = (moment: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
    moment,
  );

/** "Casam em…" until the wedding day is over, "Casaram em…" afterwards. */
export function weddingLine(
  { date, place }: Pick<RealCouple, "date" | "place">,
  now: Date,
): string {
  const day = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
  const verb = dayInBrazil(now) > date ? "Casaram" : "Casam";
  return `${verb} em ${day}, na ${place}.`;
}

export const formatAudioLength = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
