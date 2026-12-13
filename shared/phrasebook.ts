import { LANGS, type LangCode } from "./languages";

export type PhraseRow = Record<LangCode, string>;

/**
 * Exact spoken lines used when no translation API key is configured.
 * Brand terms stay in their original spelling inside every language.
 */
export const PHRASES: readonly PhraseRow[] = [
  {
    en: "Welcome to Vital Health. Today we introduce Vital Sense and the Elite Pack for Diamond members of VitalHealth Global.",
    hu: "Üdvözöljük a Vital Health rendezvényen. Ma bemutatjuk a Vital Sense-t és az Elite Pack csomagot a VitalHealth Global Diamond tagjai számára.",
    es: "Bienvenidos a Vital Health. Hoy presentamos Vital Sense y el Elite Pack para los miembros Diamond de VitalHealth Global.",
    fr: "Bienvenue à Vital Health. Aujourd'hui, nous présentons Vital Sense et l'Elite Pack pour les membres Diamond de VitalHealth Global.",
    de: "Willkommen bei Vital Health. Heute stellen wir Vital Sense und das Elite Pack für die Diamond-Mitglieder von VitalHealth Global vor.",
    ro: "Bine ați venit la Vital Health. Astăzi vă prezentăm Vital Sense și Elite Pack pentru membrii Diamond ai VitalHealth Global.",
  },
  {
    en: "Welcome to Vital Health.",
    hu: "Üdvözöljük a Vital Health rendezvényen.",
    es: "Bienvenidos a Vital Health.",
    fr: "Bienvenue à Vital Health.",
    de: "Willkommen bei Vital Health.",
    ro: "Bine ați venit la Vital Health.",
  },
  {
    en: "Today we introduce Vital Sense and the Elite Pack for Diamond members of VitalHealth Global.",
    hu: "Ma bemutatjuk a Vital Sense-t és az Elite Pack csomagot a VitalHealth Global Diamond tagjai számára.",
    es: "Hoy presentamos Vital Sense y el Elite Pack para los miembros Diamond de VitalHealth Global.",
    fr: "Aujourd'hui, nous présentons Vital Sense et l'Elite Pack pour les membres Diamond de VitalHealth Global.",
    de: "Heute stellen wir Vital Sense und das Elite Pack für die Diamond-Mitglieder von VitalHealth Global vor.",
    ro: "Astăzi vă prezentăm Vital Sense și Elite Pack pentru membrii Diamond ai VitalHealth Global.",
  },
  {
    en: "Welcome.",
    hu: "Üdvözöljük.",
    es: "Bienvenidos.",
    fr: "Bienvenue.",
    de: "Willkommen.",
    ro: "Bine ați venit.",
  },
  {
    en: "Thank you.",
    hu: "Köszönöm.",
    es: "Gracias.",
    fr: "Merci.",
    de: "Danke.",
    ro: "Mulțumesc.",
  },
  {
    en: "Thank you for being here.",
    hu: "Köszönjük, hogy eljöttek.",
    es: "Gracias por estar aquí.",
    fr: "Merci d'être ici.",
    de: "Danke, dass Sie hier sind.",
    ro: "Vă mulțumim că sunteți aici.",
  },
  {
    en: "Good morning.",
    hu: "Jó reggelt.",
    es: "Buenos días.",
    fr: "Bonjour.",
    de: "Guten Morgen.",
    ro: "Bună dimineața.",
  },
  {
    en: "Good afternoon.",
    hu: "Jó napot.",
    es: "Buenas tardes.",
    fr: "Bon après-midi.",
    de: "Guten Tag.",
    ro: "Bună ziua.",
  },
  {
    en: "Good evening.",
    hu: "Jó estét.",
    es: "Buenas noches.",
    fr: "Bonsoir.",
    de: "Guten Abend.",
    ro: "Bună seara.",
  },
  {
    en: "Please put on your headphones.",
    hu: "Kérjük, vegyék fel a fejhallgatót.",
    es: "Por favor, pónganse los auriculares.",
    fr: "Veuillez mettre votre casque.",
    de: "Bitte setzen Sie die Kopfhörer auf.",
    ro: "Vă rugăm să vă puneți căștile.",
  },
  {
    en: "Can you hear the translation?",
    hu: "Hallják a fordítást?",
    es: "¿Pueden oír la traducción?",
    fr: "Entendez-vous la traduction ?",
    de: "Können Sie die Übersetzung hören?",
    ro: "Auziți traducerea?",
  },
  {
    en: "Please scan the code.",
    hu: "Kérjük, olvassák be a kódot.",
    es: "Por favor, escaneen el código.",
    fr: "Veuillez scanner le code.",
    de: "Bitte scannen Sie den Code.",
    ro: "Vă rugăm să scanați codul.",
  },
  {
    en: "This is Vital Sense.",
    hu: "Ez a Vital Sense.",
    es: "Esto es Vital Sense.",
    fr: "Voici Vital Sense.",
    de: "Das ist Vital Sense.",
    ro: "Acesta este Vital Sense.",
  },
  {
    en: "The Elite Pack is for Diamond members.",
    hu: "Az Elite Pack a Diamond tagoknak szól.",
    es: "El Elite Pack es para los miembros Diamond.",
    fr: "L'Elite Pack est réservé aux membres Diamond.",
    de: "Das Elite Pack ist für Diamond-Mitglieder.",
    ro: "Elite Pack este pentru membrii Diamond.",
  },
  {
    en: "Nice to meet you.",
    hu: "Örülök, hogy találkoztunk.",
    es: "Mucho gusto.",
    fr: "Enchanté.",
    de: "Freut mich.",
    ro: "Îmi pare bine.",
  },
  {
    en: "How can I help you?",
    hu: "Miben segíthetek?",
    es: "¿En qué puedo ayudarle?",
    fr: "Comment puis-je vous aider ?",
    de: "Wie kann ich Ihnen helfen?",
    ro: "Cu ce vă pot ajuta?",
  },
  {
    en: "One moment, please.",
    hu: "Egy pillanat, kérem.",
    es: "Un momento, por favor.",
    fr: "Un instant, s'il vous plaît.",
    de: "Einen Moment, bitte.",
    ro: "Un moment, vă rog.",
  },
  {
    en: "We will begin in a few minutes.",
    hu: "Néhány perc múlva kezdünk.",
    es: "Empezamos en unos minutos.",
    fr: "Nous commençons dans quelques minutes.",
    de: "Wir beginnen in wenigen Minuten.",
    ro: "Începem în câteva minute.",
  },
  {
    en: "Do you have any questions?",
    hu: "Van kérdésük?",
    es: "¿Tienen alguna pregunta?",
    fr: "Avez-vous des questions ?",
    de: "Haben Sie Fragen?",
    ro: "Aveți întrebări?",
  },
  {
    en: "Yes.",
    hu: "Igen.",
    es: "Sí.",
    fr: "Oui.",
    de: "Ja.",
    ro: "Da.",
  },
  {
    en: "No.",
    hu: "Nem.",
    es: "No.",
    fr: "Non.",
    de: "Nein.",
    ro: "Nu.",
  },
  {
    en: "I understand.",
    hu: "Értem.",
    es: "Entiendo.",
    fr: "Je comprends.",
    de: "Ich verstehe.",
    ro: "Înțeleg.",
  },
  {
    en: "Please repeat that.",
    hu: "Kérem, ismételje meg.",
    es: "Por favor, repítalo.",
    fr: "Veuillez répéter.",
    de: "Bitte wiederholen Sie das.",
    ro: "Vă rog să repetați.",
  },
  {
    en: "The session is starting now.",
    hu: "Az előadás most kezdődik.",
    es: "La sesión empieza ahora.",
    fr: "La séance commence maintenant.",
    de: "Die Sitzung beginnt jetzt.",
    ro: "Sesiunea începe acum.",
  },
];

export const DEMO_PHRASE: PhraseRow = PHRASES[0];

export function demoPhrase(lang: LangCode): string {
  return DEMO_PHRASE[lang];
}

export function normalizeUtterance(value: string): string {
  return value
    .trim()
    .replace(/['’]/g, "")
    .replace(/[“”"]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.!?…,;:¿¡]+/g, "")
    .toLowerCase();
}

export function lookupPhrase(text: string, source: LangCode, target: LangCode): string | null {
  const key = normalizeUtterance(text);
  if (!key) return null;
  for (const row of PHRASES) {
    if (normalizeUtterance(row[source]) === key) return row[target];
  }
  return null;
}

export function phraseKeyCounts(): Record<LangCode, number> {
  const counts = {} as Record<LangCode, number>;
  for (const lang of LANGS) {
    const keys = new Set(PHRASES.map((row) => normalizeUtterance(row[lang.code])));
    counts[lang.code] = keys.size;
  }
  return counts;
}
