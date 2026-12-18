// Couleurs paramétrables de l'interface (réponse de Nelson du 13-12-2026 : « possibilité de parametrer les couleurs de maniere
// basique » ; lot choisi par Nelson le 18-12-2026). Trois réglages de la société (CompanySettings), facultatifs : vides, l'écran
// garde les couleurs d'Iris de :root (index.css). Réglés, ils remplacent trois jetons CSS sur <html>, donc partout où l'interface
// les emploie (menu, titres, boutons, liens). Le contrôle du contraste est le même que celui du serveur
// (server/src/domaines/administration/couleursInterface.ts) : ici, il avertit avant l'envoi ; le serveur refuse.

export const CHAMPS_COULEURS_INTERFACE = ['couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent'] as const;
export type ChampCouleurInterface = typeof CHAMPS_COULEURS_INTERFACE[number];
export type CouleursInterface = Record<ChampCouleurInterface, string | null>;

// Couleurs d'Iris (index.css, :root), montrées par les sélecteurs quand le réglage est vide.
export const COULEURS_IRIS: Record<ChampCouleurInterface, string> = {
  couleurInterfaceFoncee: '#172554',
  couleurInterfacePrincipale: '#1e3a8a',
  couleurInterfaceAccent: '#2563eb',
};

export const JETONS_COULEURS_INTERFACE: Record<ChampCouleurInterface, string> = {
  couleurInterfaceFoncee: '--color-primary-dark',
  couleurInterfacePrincipale: '--color-primary',
  couleurInterfaceAccent: '--color-accent',
};

// Survol du bouton principal (#299) : #1d4ed8 par défaut (index.css) ; plus foncé que l'accent réglé, donc d'un contraste au
// moins égal avec le blanc (choix par défaut, à confirmer).
export const JETON_SURVOL_ACCENT = '--color-accent-survol';

export const LIBELLES_COULEURS_INTERFACE: Record<ChampCouleurInterface, string> = {
  couleurInterfaceFoncee: 'Couleur foncée de l’interface',
  couleurInterfacePrincipale: 'Couleur principale de l’interface',
  couleurInterfaceAccent: 'Couleur d’accent de l’interface',
};

// Contraste minimal 4,5:1 (WCAG 2.x, critère 1.4.3, niveau AA) : avec le blanc pour la principale et l'accent, avec #dde1e4
// (fond du bouton secondaire, dont la couleur foncée est le texte) pour la foncée. Mêmes valeurs que le serveur.
const CONTRASTE_MINIMAL = 4.5;
const FONDS: Record<ChampCouleurInterface, { couleur: string; nom: string }> = {
  couleurInterfaceFoncee: { couleur: '#dde1e4', nom: 'le fond gris des boutons secondaires' },
  couleurInterfacePrincipale: { couleur: '#ffffff', nom: 'le blanc' },
  couleurInterfaceAccent: { couleur: '#ffffff', nom: 'le blanc' },
};
const COULEUR = /^#[0-9a-f]{6}$/;

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const canal = (octet: number) => {
    const c = octet / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

export function rapportContraste(a: string, b: string): number {
  const [claire, foncee] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (claire + 0.05) / (foncee + 0.05);
}

function rapportLisible(rapport: number): string {
  // Centièmes entiers, sans toFixed (les gardes du client n'en admettent aucun nouveau) : même résultat.
  const centiemes = Math.floor(rapport * 100 + 1e-9);
  return `${Math.floor(centiemes / 100)},${String(centiemes % 100).padStart(2, '0')}`;
}

// Message de refus d'une couleur normalisée trop claire pour son fond, ou null si elle est admise.
export function refusCouleurInterface(champ: ChampCouleurInterface, couleur: string): string | null {
  const fond = FONDS[champ];
  const rapport = rapportContraste(couleur, fond.couleur);
  if (rapport >= CONTRASTE_MINIMAL) return null;
  return `${LIBELLES_COULEURS_INTERFACE[champ]} trop claire : contraste de ${rapportLisible(rapport)}:1 avec ${fond.nom}, il faut au moins 4,5:1.`;
}

// #rrggbb en minuscules ; null pour une valeur vide (couleur d'Iris) ; undefined pour toute autre forme (invalide).
export function normaliserCouleurInterface(valeur: unknown): string | null | undefined {
  if (valeur === null || valeur === '') return null;
  if (typeof valeur !== 'string') return undefined;
  const couleur = valeur.toLowerCase();
  return COULEUR.test(couleur) ? couleur : undefined;
}

type StyleModifiable = Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'>;

function styleDuDocument(): StyleModifiable | null {
  return typeof document !== 'undefined' && document.documentElement ? document.documentElement.style : null;
}

// Pose chaque couleur réglée (et valide) sur son jeton, retire les autres : le jeton reprend la couleur d'Iris de :root. Le
// survol suit l'accent réglé, sinon il reprend sa valeur par défaut.
export function appliquerCouleursInterface(style: StyleModifiable, couleurs: Partial<CouleursInterface> | null | undefined): void {
  for (const champ of CHAMPS_COULEURS_INTERFACE) {
    const couleur = normaliserCouleurInterface(couleurs?.[champ] ?? null);
    if (couleur) style.setProperty(JETONS_COULEURS_INTERFACE[champ], couleur);
    else style.removeProperty(JETONS_COULEURS_INTERFACE[champ]);
  }
  const accent = normaliserCouleurInterface(couleurs?.couleurInterfaceAccent ?? null);
  if (accent) style.setProperty(JETON_SURVOL_ACCENT, `color-mix(in srgb, ${accent} 85%, black)`);
  else style.removeProperty(JETON_SURVOL_ACCENT);
}

// Couleurs d'Iris : à la fin d'une session et à l'ouverture des pages sans session (connexion, secours, accès refusé, retour
// de Microsoft, planning public), qui gardent l'identité d'Iris (choix par défaut, à confirmer).
export function retablirCouleursIris(style: StyleModifiable | null = styleDuDocument()): void {
  if (style) appliquerCouleursInterface(style, null);
}

// Cache local des couleurs, comme le nom de la société (cacheSociete.ts) : l'écran se dessine aux bonnes couleurs sans attendre
// l'API. Donnée non sensible, effacée à chaque fin de session ; facultatif (un stockage indisponible n'interrompt rien).
export const CACHE_COULEURS_INTERFACE = 'couleursInterface';

export function lireCouleursEnCache(): CouleursInterface | null {
  try {
    const brut = localStorage.getItem(CACHE_COULEURS_INTERFACE);
    if (!brut) return null;
    const lu = JSON.parse(brut) as Record<string, unknown> | null;
    if (!lu || typeof lu !== 'object') return null;
    const couleurs = {} as CouleursInterface;
    for (const champ of CHAMPS_COULEURS_INTERFACE) couleurs[champ] = normaliserCouleurInterface(lu[champ]) ?? null;
    return couleurs;
  } catch {
    return null;
  }
}

export function memoriserCouleursInterface(couleurs: Partial<CouleursInterface>): void {
  try {
    const copie = {} as CouleursInterface;
    for (const champ of CHAMPS_COULEURS_INTERFACE) copie[champ] = normaliserCouleurInterface(couleurs[champ] ?? null) ?? null;
    localStorage.setItem(CACHE_COULEURS_INTERFACE, JSON.stringify(copie));
  } catch { /* cache facultatif */ }
}

export function effacerCouleursEnCache(): void {
  try { localStorage.removeItem(CACHE_COULEURS_INTERFACE); } catch { /* cache facultatif */ }
}

// Au démarrage (main.tsx) : les couleurs du cache, seulement si une session est ouverte (jeton présent).
export function appliquerCouleursEnCache(style: StyleModifiable | null = styleDuDocument()): void {
  if (!style) return;
  let session = false;
  try { session = Boolean(localStorage.getItem('token')); } catch { session = false; }
  if (!session) return;
  const couleurs = lireCouleursEnCache();
  if (couleurs) appliquerCouleursInterface(style, couleurs);
}

// Premier refus des trois couleurs saisies, ou null : la page Société ne les envoie pas tant qu'il en reste un.
export function refusCouleursInterface(couleurs: Partial<CouleursInterface>): string | null {
  for (const champ of CHAMPS_COULEURS_INTERFACE) {
    const couleur = normaliserCouleurInterface(couleurs[champ] ?? null);
    const refus = couleur ? refusCouleurInterface(champ, couleur) : null;
    if (refus) return refus;
  }
  return null;
}
