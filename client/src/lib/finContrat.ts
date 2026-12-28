import { peutEtreAussiCommercial } from './droits';
import { jourFrancais } from './dateFormatting';

// Date de fin du contrat d'un commercial, préavis compris (lot (i), sous-lot I-2a-1 ; réponse de Nelson du 27-12-2026 à Q-I-16,
// « Fin du contrat, préavis compris ») : demandée à qui désactive un commercial ou lui fait quitter les commerciaux, exigée par
// le serveur quand le compte a eu un plan commercial ; modifiée ensuite par le seul super administrateur. Règles du serveur :
// server/src/domaines/utilisateurs/finContrat.ts.

export type CompteFinContrat = { id: string; name: string; role: string; estCommercial?: boolean | null; actif?: boolean | null; dateFinContrat?: string | null };

export const AIDE_FIN_CONTRAT = 'Un fait générateur au plus tard ce jour-là ouvre une commission ; laissez vide si ce compte n’a jamais eu de plan commercial.';

// Commercial actif : type commercial, ou administrateur marqué « aussi commercial », et compte actif (comme le serveur).
export function estCommercialActif(c: Pick<CompteFinContrat, 'role' | 'estCommercial' | 'actif'>): boolean {
  return c.actif !== false && (c.role === 'COMMERCIAL' || (peutEtreAussiCommercial(c.role) && !!c.estCommercial));
}

// Le changement fait-il quitter les commerciaux actifs (désactivation, autre type, « aussi commercial » décoché) ?
export function quitteLesCommerciaux(compte: CompteFinContrat, changement: Partial<CompteFinContrat>): boolean {
  const apres = { ...compte, ...changement };
  if (changement.role && !peutEtreAussiCommercial(changement.role)) apres.estCommercial = false;
  return estCommercialActif(compte) && !estCommercialActif(apres);
}

export function questionFinContrat(nom: string): string {
  return `Date de fin du contrat de ${nom}, préavis compris (JJ-MM-AAAA).\n\n${AIDE_FIN_CONTRAT}`;
}

// Corps de la requête du changement, complété de la date de fin du contrat quand le compte quitte les commerciaux. null : la
// saisie a été annulée, rien n'est envoyé. Une saisie vide n'envoie pas de date (le serveur l'exige s'il le faut et le dit).
export function corpsAvecFinContrat(
  compte: CompteFinContrat | undefined, changement: Partial<CompteFinContrat>, corps: Record<string, unknown>,
  demander: (question: string, valeur?: string) => string | null = (q, v) => window.prompt(q, v),
): Record<string, unknown> | null {
  if (!compte || !quitteLesCommerciaux(compte, changement)) return corps;
  const saisie = demander(questionFinContrat(compte.name), '');
  if (saisie === null) return null;
  return saisie.trim() ? { ...corps, dateFinContrat: saisie.trim() } : corps;
}

// Mention affichée avec le compte : « Fin du contrat : JJ-MM-AAAA ».
export function libelleFinContrat(dateFinContrat: string | null | undefined): string | null {
  return dateFinContrat ? `Fin du contrat : ${jourFrancais(dateFinContrat.slice(0, 10))}` : null;
}

// Le super administrateur peut-il modifier la date ? Date déjà saisie, compte hors des commerciaux actifs, autre que le sien
// (comme le serveur). Le bouton n'apparaît pas sur les autres comptes, qui n'ont pas de contrat de commercial à clore.
export function peutModifierFinContrat(compte: CompteFinContrat, moiId: string | undefined, isSuper: boolean): boolean {
  return isSuper && !!compte.dateFinContrat && compte.id !== moiId && !estCommercialActif(compte);
}

// Modification par le super administrateur : saisie préremplie, vide pour retirer ; un refus du serveur est affiché tel quel.
export async function modifierFinContrat(
  appeler: (chemin: string, init: RequestInit) => Promise<Response>, compte: CompteFinContrat,
  demander: (question: string, valeur?: string) => string | null = (q, v) => window.prompt(q, v),
  avertir: (message: string) => void = (m) => window.alert(m),
): Promise<void> {
  const saisie = demander(questionFinContrat(compte.name), compte.dateFinContrat ? jourFrancais(compte.dateFinContrat.slice(0, 10)) : '');
  if (saisie === null) return;
  try {
    const res = await appeler(`/users/${compte.id}/fin-contrat`, { method: 'PATCH', body: JSON.stringify({ dateFinContrat: saisie.trim() || null }) });
    if (!res.ok) avertir(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Modification de la date de fin du contrat impossible.');
  } catch {
    avertir('Impossible de joindre le serveur.');
  }
}
