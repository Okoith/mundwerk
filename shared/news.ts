export interface Update {
  version: string;
  /** Like "2027-01-02". */
  date: string;
  points: string[];
}

/**
 * "Neu in Mundwerk", the newest first. Only what people notice in the app, in their words
 * and with the place where they find it. Nothing technical and nothing about the
 * administration. An update without such a point gets no entry.
 */
export const UPDATES: Update[] = [
  {
    version: '2.5.0',
    date: '2027-01-02',
    points: [
      'Gemeinsam einkaufen: Teil deine Einkaufsliste mit bis zu vier anderen und hakt zusammen ab.',
      'Auf Wunsch sagt dir eine Mitteilung, wenn jemand etwas ergänzt. Einschalten unter „Mein Konto“, „Mitteilungen“.',
    ],
  },
  {
    version: '2.4.0',
    date: '2026-12-31',
    points: [
      'Mitteilungen, wenn ein Timer abgelaufen ist oder es ein neues Rezept gibt. Einschalten unter „Mein Konto“, „Mitteilungen“.',
      'Eine Anleitung, wie Mundwerk auf deinen Home-Bildschirm kommt.',
    ],
  },
  {
    version: '2.3.0',
    date: '2026-12-31',
    points: [
      'Rezept fotografieren: Mundwerk liest Kochbuchseiten, Zettel und Screenshots. Zu finden unter „Neu“.',
      'Kochmodus: Schritt für Schritt in großer Schrift, mit Timern.',
    ],
  },
];

/** What the page shows. */
export const LATEST_UPDATES = UPDATES.slice(0, 3);
