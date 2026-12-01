import type { LandId } from "@/lib/journey";

/**
 * The ronin's journey home: one chapter per land. The haiku are public domain
 * (Matsuo Bashō 1644–1694, Kobayashi Issa 1763–1828); the English versions
 * were written for Zense.
 *
 * Rain, snow, fire and ash are his trials; the arrival brings him home.
 */

export type Chapter = {
  id: LandId;
  numeral: string;
  kanji: string;
  name: string;
  /** Visible chapter heading. */
  title: string;
  haiku: {
    ja: [string, string, string];
    /** Romanised reading, for the accessible description. */
    reading: string;
    en: [string, string, string];
    poet: string;
  };
  action: {
    label: string;
    hint: string;
    /** Solar icon name, if one fits the gesture. */
    icon?: string;
  };
  posterAlt: string;
  /** Which side of the screen the text sits on. */
  side: "left" | "right";
  /**
   * When the text plays, in the land's own progress: it enters at `enter`
   * and lifts away at `release` (null: it stays until the section leaves).
   */
  text?: { enter: number; release: number | null };
  /** Screens of scrolling the land takes (default LAND_SCREENS). */
  screens?: number;
};

export const chapters: Chapter[] = [
  {
    id: "rain",
    numeral: "I",
    kanji: "雨",
    name: "Rain",
    title: "I — Rain",
    haiku: {
      ja: ["稲妻や", "闇の方行く", "五位の声"],
      reading: "Inazuma ya / yami no kata yuku / goi no koe",
      en: ["Lightning —", "and into the dark it flies,", "the night heron's cry"],
      poet: "Matsuo Bashō",
    },
    action: {
      label: "Call the lightning",
      hint: "Or click or tap anywhere in the storm.",
      icon: "cloud-bolt-minimalistic-linear",
    },
    posterAlt:
      "A lone ronin in a straw hat and dark cloak, a red sash at his waist, walks a muddy path through a tall bamboo forest in driving rain. Everything is grey ink and mist except the red of his sash.",
    side: "left",
  },
  {
    id: "snow",
    numeral: "II",
    kanji: "雪",
    name: "Snow",
    title: "II — Snow",
    haiku: {
      ja: ["これがまあ", "つひの栖か", "雪五尺"],
      reading: "Kore ga maa / tsui no sumika ka / yuki go-shaku",
      en: ["So this, at last,", "is to be my final home —", "five feet of snow"],
      poet: "Kobayashi Issa",
    },
    action: {
      label: "Call the wind",
      hint: "Or click or tap anywhere in the snow to clear the whiteout.",
      icon: "wind-linear",
    },
    posterAlt:
      "The ronin climbs a narrow mountain ridge in a blizzard, one arm raised against the wind. Ahead, a red torii gate stands half-buried in the snow; everything else is white mist and grey rock.",
    side: "right",
  },
  {
    id: "fire",
    numeral: "III",
    kanji: "火",
    name: "Fire",
    title: "III — Fire",
    haiku: {
      ja: ["夏草や", "兵どもが", "夢の跡"],
      reading: "Natsukusa ya / tsuwamono-domo ga / yume no ato",
      en: ["Summer grasses —", "all that is left", "of warriors' dreams"],
      poet: "Matsuo Bashō",
    },
    action: {
      label: "Stir the embers",
      hint: "Or click or tap anywhere in the fire.",
      icon: "fire-minimalistic-linear",
    },
    posterAlt:
      "The ronin walks down into a smoking battlefield at night. Torn banners burn on their poles, embers rise into the dark, and red spider lilies line the path; the only colours are the flames, the lilies and his sash.",
    side: "left",
  },
  {
    id: "ash",
    numeral: "IV",
    kanji: "灰",
    name: "Ash",
    title: "IV — Ash",
    haiku: {
      ja: ["旅に病で", "夢は枯野を", "かけ廻る"],
      reading: "Tabi ni yande / yume wa kareno o / kake-meguru",
      en: ["Sick on my journey,", "my dreams go wandering", "across withered fields"],
      poet: "Matsuo Bashō",
    },
    action: {
      label: "Draw the sword",
      hint: "Or click or tap anywhere in the ash.",
    },
    posterAlt:
      "The ronin, weary, crosses a pale plain of cracked earth under falling ash, between charred dead trees. A faint sun hangs in the haze ahead of him.",
    side: "right",
  },
  {
    id: "arrival",
    numeral: "V",
    kanji: "島",
    name: "Home",
    title: "V — Home",
    haiku: {
      ja: ["さまざまの", "事おもひ出す", "桜かな"],
      reading: "Samazama no / koto omoidasu / sakura kana",
      en: ["So many things", "they bring back to mind —", "these cherry blossoms"],
      poet: "Matsuo Bashō",
    },
    action: {
      label: "Let the blossoms fall",
      hint: "Or click or tap anywhere on the island.",
      icon: "flower-linear",
    },
    posterAlt:
      "At dawn, the ronin kneels on the raked sand of a small island beneath a sakura in full bloom, his katana laid on the sand before him. The sky is rose and gold, petals drift down, and the word ZENSE stands in the water beyond the tree.",
    side: "left",
    // The closing haiku waits until he kneels beneath the tree, and stays:
    // the page ends on it.
    text: { enter: 0.68, release: null },
    screens: 7,
  },
];

export const journeyCopy = {
  railLabel: "Journey",
  railTop: "The island",
  railTopKanji: "禅",
  haikuCredit:
    "Haiku by Matsuo Bashō (1644–1694) and Kobayashi Issa (1763–1828), public domain. English versions written for Zense.",
};
