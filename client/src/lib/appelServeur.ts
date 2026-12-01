// Appel au serveur, partie pure (lot 6 du tri des issues du 30-11-2026 : #399, #258, #239, #696 N3 ; #721 N6) :
// sans import.meta.env ni MSAL, pour que les tests unitaires l'éprouvent ; `api.ts` (apiFetch) l'emploie.
//
// - Un échec de l'appel (serveur injoignable, connexion coupée) devient une ErreurReseau au message français, et non
//   « Failed to fetch » du navigateur. Elle reste un rejet, jamais une réponse fabriquée : l'avoir partiel (#251, #663)
//   et l'envoi par Microsoft 365 traitent un rejet comme une issue inconnue.
// - Un abandon volontaire (AbortError, TimeoutError, signal déjà abandonné) est relevé tel quel.
// - Sur la réponse rendue, json(), text() et blob() lèvent une ErreurReponseIllisible au message français quand le corps
//   ne se lit pas (page HTML d'un proxy, transfert coupé), et non « Unexpected token… ». Une lecture déjà gardée
//   (`res.json().catch(() => ({}))`) est inchangée.
// Messages : choix par défaut, à confirmer (règle 5) ; « Impossible de joindre le serveur. » est le libellé déjà en place.

export const MESSAGE_SERVEUR_INJOIGNABLE = 'Impossible de joindre le serveur.';
export const MESSAGE_REPONSE_ILLISIBLE = 'Réponse du serveur illisible : réessayez.';

export class ErreurReseau extends Error {
  constructor(cause?: unknown) {
    super(MESSAGE_SERVEUR_INJOIGNABLE, { cause });
    this.name = 'ErreurReseau';
  }
}

export class ErreurReponseIllisible extends Error {
  constructor(cause?: unknown) {
    super(MESSAGE_REPONSE_ILLISIBLE, { cause });
    this.name = 'ErreurReponseIllisible';
  }
}

// Abandon voulu par l'appelant : relevé tel quel, pour qu'il le reconnaisse.
function abandonVolontaire(erreur: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  const nom = erreur && typeof erreur === 'object' ? (erreur as { name?: unknown }).name : undefined;
  return nom === 'AbortError' || nom === 'TimeoutError';
}

const LECTURES = ['json', 'text', 'blob'] as const;

// Redéfinit json(), text() et blob() sur la réponse elle-même (propriétés propres : le prototype n'est pas touché).
export function envelopperReponse(res: Response, signal?: AbortSignal | null): Response {
  for (const lecture of LECTURES) {
    const lire = res[lecture].bind(res) as () => Promise<unknown>;
    Object.defineProperty(res, lecture, {
      configurable: true,
      writable: true,
      value: async () => {
        try {
          return await lire();
        } catch (erreur) {
          if (abandonVolontaire(erreur, signal)) throw erreur;
          throw new ErreurReponseIllisible(erreur);
        }
      },
    });
  }
  return res;
}

// Lance l'appel (fetch, injectable pour les tests) et rend la réponse enveloppée.
export async function appelerServeur(appel: () => Promise<Response>, signal?: AbortSignal | null): Promise<Response> {
  let res: Response;
  try {
    res = await appel();
  } catch (erreur) {
    if (abandonVolontaire(erreur, signal)) throw erreur;
    throw new ErreurReseau(erreur);
  }
  return envelopperReponse(res, signal);
}

// Corps d'un refus, lu sans jamais lever : l'objet JSON, ou un objet vide (corps absent, non JSON, ou qui n'est pas un
// objet). Pour une branche `!res.ok` qui lit d'autres champs que `error`. Un abandon survenu pendant cette lecture donne
// aussi l'objet vide : le refus est déjà connu par son statut, et aucun appelant ne passe de signal aujourd'hui.
export async function corpsRefus(res: Response): Promise<Record<string, unknown>> {
  const corps: unknown = await res.json().catch(() => null);
  return corps && typeof corps === 'object' && !Array.isArray(corps) ? (corps as Record<string, unknown>) : {};
}

// Message d'un refus : le champ `error` du corps s'il est un texte non vide, sinon le message par défaut de l'écran.
export async function messageRefus(res: Response, defaut: string): Promise<string> {
  const { error } = await corpsRefus(res);
  return typeof error === 'string' && error.trim() ? error : defaut;
}
