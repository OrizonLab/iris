import { SaisieSocieteInvalide } from './identiteFiscale';

// Couleurs paramétrables de l'interface (réponse de Nelson du 13-12-2026 : « possibilité de parametrer les couleurs de maniere
// basique » ; lot choisi par Nelson le 18-12-2026). Trois réglages de la société, facultatifs : NULL = couleur d'Iris pour ce
// jeton de l'écran (client/src/index.css). Ils ne servent qu'à l'écran : les PDF et les identités figées lisent `couleurPrimaire`.
//
// Contraste minimal : 4,5:1 (WCAG 2.x, critère 1.4.3, niveau AA, texte normal), avec le blanc pour la couleur principale et la
// couleur d'accent (fond d'un texte blanc dans le menu et les boutons, texte sur fond blanc), avec #dde1e4 pour la couleur foncée
// (texte du bouton secondaire sur ce fond gris ; ce contrôle couvre aussi le blanc, plus clair). Le seuil reste dans le code :
// c'est une norme d'accessibilité, pas une règle propre à l'entreprise ; son application est un micro-arbitrage d'affichage
// (règle 5, option la plus restrictive), choix par défaut, à confirmer. Le client fait le même calcul pour avertir avant l'envoi
// (client/src/lib/couleursInterface.ts) : les deux doivent rester identiques.

export const CHAMPS_COULEURS_INTERFACE = ['couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent'] as const;
export type ChampCouleurInterface = typeof CHAMPS_COULEURS_INTERFACE[number];

export const LIBELLES_COULEURS_INTERFACE: Record<ChampCouleurInterface, string> = {
  couleurInterfaceFoncee: 'Couleur foncée de l’interface',
  couleurInterfacePrincipale: 'Couleur principale de l’interface',
  couleurInterfaceAccent: 'Couleur d’accent de l’interface',
};

const CONTRASTE_MINIMAL = 4.5;
const BLANC = '#ffffff';
const GRIS_BOUTON_SECONDAIRE = '#dde1e4';
const FONDS: Record<ChampCouleurInterface, { couleur: string; nom: string }> = {
  couleurInterfaceFoncee: { couleur: GRIS_BOUTON_SECONDAIRE, nom: 'le fond gris des boutons secondaires' },
  couleurInterfacePrincipale: { couleur: BLANC, nom: 'le blanc' },
  couleurInterfaceAccent: { couleur: BLANC, nom: 'le blanc' },
};
const COULEUR = /^#[0-9a-f]{6}$/;

// Luminance relative sRGB (WCAG 2.x) d'une couleur #rrggbb.
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const canal = (octet: number) => {
    const c = octet / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

// Rapport de contraste WCAG 2.x entre deux couleurs #rrggbb (minuscules), de 1 à 21, symétrique.
export function rapportContraste(a: string, b: string): number {
  const [claire, foncee] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (claire + 0.05) / (foncee + 0.05);
}

// Rapport affiché : arrondi vers le bas à deux décimales, à la virgule (« 4,47 », jamais un 4,50 qui passerait le seuil).
function rapportLisible(rapport: number): string {
  // Centièmes entiers, sans toFixed (les gardes du client n'en admettent aucun nouveau) : même résultat.
  const centiemes = Math.floor(rapport * 100 + 1e-9);
  return `${Math.floor(centiemes / 100)},${String(centiemes % 100).padStart(2, '0')}`;
}

// Message de refus d'une couleur normalisée (#rrggbb en minuscules) trop claire pour son fond, ou null si elle est admise.
export function refusCouleurInterface(champ: ChampCouleurInterface, couleur: string): string | null {
  const fond = FONDS[champ];
  const rapport = rapportContraste(couleur, fond.couleur);
  if (rapport >= CONTRASTE_MINIMAL) return null;
  return `${LIBELLES_COULEURS_INTERFACE[champ]} trop claire : contraste de ${rapportLisible(rapport)}:1 avec ${fond.nom}, il faut au moins 4,5:1.`;
}

// Lecture des trois champs du corps de PUT /api/company : un champ absent n'est pas modifié ; null ou une chaîne vide remet la
// couleur d'Iris (NULL) ; sinon une chaîne #rrggbb (majuscules admises, rangée en minuscules) au contraste suffisant. Un refus
// lève SaisieSocieteInvalide, rendue en 400 par la route avant toute écriture.
export function couleursInterfacePayload(body: Record<string, unknown>): Partial<Record<ChampCouleurInterface, string | null>> {
  const data: Partial<Record<ChampCouleurInterface, string | null>> = {};
  for (const champ of CHAMPS_COULEURS_INTERFACE) {
    if (!Object.prototype.hasOwnProperty.call(body, champ) || body[champ] === undefined) continue;
    const valeur = body[champ];
    if (valeur === null || valeur === '') {
      data[champ] = null;
      continue;
    }
    const couleur = typeof valeur === 'string' ? valeur.toLowerCase() : '';
    if (!COULEUR.test(couleur)) throw new SaisieSocieteInvalide(`${LIBELLES_COULEURS_INTERFACE[champ]} invalide : choisissez une couleur au format #rrggbb.`);
    const refus = refusCouleurInterface(champ, couleur);
    if (refus) throw new SaisieSocieteInvalide(refus);
    data[champ] = couleur;
  }
  return data;
}
