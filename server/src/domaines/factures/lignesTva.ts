import { Prisma } from '@prisma/client';
import { FactureInvalideError } from '../../commun/montants';
import { replierTexte, texteWinAnsi, type Normaliseur } from '../documents/gabarit';
import { SaisieReglageInvalide, lireUnite } from '../tvaZeroUnites/metier';
import { tauxFr } from '../../commun/tva';
import { quantiteFr } from '../contratsRecurrents/facturationCalcul';
import { FactureRattachementRefuse, lignesAvoirPartiel } from './metier';

// Unité et cas de TVA à 0 % des lignes de facture (lot FE-2b-1 ; cadrage FE-2b v3 du 13-12-2026, § 2 ; réponses Q5 A, Q6 A,
// Q7 B et Q8 A de Nelson du 06-12-2026, lecture retenue, à confirmer). Aucun montant ne change : aucun calcul ne lit ces
// colonnes, chacun reste indexé par le seul taux (cadrage, § 6).
// - Sur un brouillon : l'unité (texte de la société) et le cas choisi, à la création ou par PATCH …/lignes/:ligneId.
// - À l'émission, avant le passage à EMISE (le déclencheur facture_ligne_figee fige ensuite la ligne) : le code d'unité, tiré
//   de la correspondance du jour, et les quatre champs du cas, ses valeurs du jour. Aucune copie sur un brouillon (M-10).
// Options du cadrage (§ 12.1), chacune isolée dans une petite fonction ci-dessous : FE-2b Q1 A (au plus un cas par facture) ;
// Q2 A, réponse de Nelson du 13-12-2026 (« Q2:A ») : le mélange, à 0 %, de lignes avec et sans cas est refusé (correctif FE-2b
// Q2 A) ; Q3 A (unité imprimée après la quantité, lot « PDF des factures et des avoirs », quantiteImprimee plus bas) ; Q4 A
// (réponse A de Nelson du 13-12-2026, lot CR-S1 : unité « période » d'une ligne d'échéance dès sa création, uniteLigneEcheance). Le refus d'un second cas agit sans réglage, comme la règle d'une catégorie par taux
// dont il découle (M-13 : refus de deux catégories au même taux sur une même facture, « Oui » de Nelson du 13-12-2026).
// FE-2d-1 : une ligne à 0 % sans cas est refusée à l'émission, sans réglage (réponse de Nelson du 13-12-2026, « Refus toujours
// actif »).

export const REFUS_CAS_INVALIDE = 'Cas de TVA à 0 % invalide.';
export const REFUS_CAS_TAUX = 'Un cas de TVA à 0 % ne se choisit que sur une ligne dont la TVA vaut 0 %.';
export const REFUS_CAS_INACTIF = 'Cas de TVA à 0 % introuvable ou désactivé : choisissez un cas actif.';
// Q7 B étendue par FE-2b Q1 (option A) : règle d'intégrité de la ventilation, unique par taux (règle permanente 1).
// Texte : N-24 et N6 de l'avis et du contrôle de #880 (issue #881), choix par défaut, à confirmer.
export const REFUS_PLUSIEURS_CAS = 'Une facture porte au plus un cas de TVA à 0 % : indiquez sur chaque ligne à 0 % le cas qui la justifie (le même pour toute la facture), ou facturez à part l’opération qui relève d’un autre cas.';

type LigneAvecCas = { tauxTva: Prisma.Decimal | number; casTvaZeroId: string | null };
const aZero = (tauxTva: Prisma.Decimal | number) => (typeof tauxTva === 'number' ? tauxTva === 0 : tauxTva.isZero());

// --- Saisie ---
// Unité d'une ligne : texte nettoyé, 40 caractères au plus, sinon nulle (même borne que le devis).
export function lireUniteLigne(valeur: unknown): string | null {
  try { return lireUnite(valeur); } catch (error) {
    if (error instanceof SaisieReglageInvalide) throw new FactureInvalideError(error.message);
    throw error;
  }
}
// Cas choisi sur une ligne : identifiant, ou nul (absent, nul ou vide).
export function lireCasLigne(valeur: unknown): string | null {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur !== 'string') throw new FactureInvalideError(REFUS_CAS_INVALIDE);
  return valeur.trim() || null;
}
// Unité et cas d'une ligne saisie à la création d'un brouillon (POST /api/factures) ; le cas, sur une ligne à 0 % seulement.
export function uniteEtCasSaisis(ligne: { unite?: unknown; casTvaZeroId?: unknown } | null | undefined, tauxTva: number) {
  const unite = lireUniteLigne(ligne?.unite);
  const casTvaZeroId = lireCasLigne(ligne?.casTvaZeroId);
  if (casTvaZeroId !== null && tauxTva !== 0) throw new FactureInvalideError(REFUS_CAS_TAUX);
  return { unite, casTvaZeroId };
}

// Unité reprise d'une ligne source (ligne de devis d'une facture au temps passé, cadrage § 2.2) : nettoyée des espaces de
// bord, vide → nulle. Le devis la borne déjà à 40 caractères (devis/metier.ts).
export const uniteReprise = (unite: string | null | undefined) => unite?.trim() || null;

// FE-2b Q4 A (réponse de Nelson du 13-12-2026, « Q4: A » ; lot « contrats récurrents, suites », CR-S1) : la ligne d'une
// facture d'échéance d'un contrat récurrent porte le texte fixe « période » dès sa création (cadrage FE-2b v3, § 12.1) : la
// ligne vaut 1 × le montant de la période ; quantité et unité du contrat restent dans sa désignation et dans le registre
// des échéances ; jamais l'unité du contrat avec une quantité de 1 (avis du 13-12-2026 sur le cadrage, § 3.3). Valeur
// décidée par Nelson, gardée dans le code (règle permanente 1) ; elle reste modifiable sur le brouillon comme toute unité
// (FE-2b-2). Son code officiel (BT-130) se tire, comme toute unité, de la table de correspondance saisie à l'installation
// (vide à l'installation, FE-2 Q5 A) : rien n'est inventé ici.
export const UNITE_LIGNE_ECHEANCE = 'période';
export function uniteLigneEcheance(_ligneContrat: { unite: string | null }): string | null {
  return UNITE_LIGNE_ECHEANCE;
}

// --- Règle d'un cas par facture (Q1 A) et mélange (Q2) ---
export const casDistincts = (lignes: { casTvaZeroId: string | null }[]) => [...new Set(lignes.flatMap((l) => (l.casTvaZeroId ? [l.casTvaZeroId] : [])))].sort();
export const plusieursCas = (lignes: { casTvaZeroId: string | null }[]) => casDistincts(lignes).length > 1;
// Lignes à 0 % dont certaines portent un cas et d'autres non.
export function lignesAZeroMelees(lignes: LigneAvecCas[]): boolean {
  const zero = lignes.filter((l) => aZero(l.tauxTva));
  return zero.some((l) => l.casTvaZeroId !== null) && zero.some((l) => l.casTvaZeroId === null);
}
// FE-2b Q2, réponse de Nelson du 13-12-2026 (« Q2:A ») ; lecture consignée : « Une facture qui mêle, à 0 %, des lignes avec un
// cas et des lignes sans cas est refusée tout de suite. On n'attend pas FE-2d. » Règle fiscale (mention du cas de TVA à 0 %,
// NC-1/2 de l'avis de l'expert-comptable), gardée dans le code (règle permanente 1). Refus à la création d'un brouillon saisi
// (400) et à l'émission (409, avant la séquence : aucun numéro consommé), et non au PATCH d'une ligne, pour corriger ligne à
// ligne (cadrage FE-2b v3, § 2.4 ; MQ-3, choix par défaut, à confirmer). Il agit sans réglage à activer, par exception à FE-2
// Q1 A du 06-12-2026 : lecture retenue de l'option A, sur le modèle de M-13 et de QF-4, à confirmer par Nelson (MQ-4). Texte
// du refus : MQ-1 réécrit d'après N-24 de l'avis sur #880 (issue #881), choix par défaut, à confirmer. Une facture dont toutes
// les lignes à 0 % sont sans cas est refusée à l'émission par FE-2d-1 (REFUS_SANS_CAS, plus bas).
export const REFUS_MELANGE_CAS = 'Une facture ne mêle pas, à 0 %, des lignes avec et sans cas de TVA à 0 % : indiquez sur chaque ligne à 0 % le cas qui la justifie (le même pour toute la facture), ou facturez à part l’opération qui relève d’un autre cas.';
export function refusMelangeCas(lignes: LigneAvecCas[]): string | null {
  return lignesAZeroMelees(lignes) ? REFUS_MELANGE_CAS : null;
}
// FE-2d-1 : refus, à l'émission, d'une facture dont une ligne à 0 % au moins ne porte aucun cas (reste de NC-1/2 de l'avis de
// l'expert-comptable sur #809 et #880 : aucune pièce émise ne porte une ligne à 0 % sans cas). Réponse de Nelson du 13-12-2026,
// sur la carte « Refuser toujours une ligne à 0 % sans cas de TVA, ou via un réglage ? » : « Refus toujours actif » (sans
// réglage, par exception à FE-2 Q1 A du 06-12-2026, comme QF-4). Règle fiscale gardée dans le code (règle permanente 1 :
// mention due sans condition). Refus à l'émission seulement (409, avant la séquence : aucun numéro consommé), et non à la
// création ni au PATCH d'une ligne : un brouillon né d'un devis, d'une intervention ou d'une échéance n'a pas de cas, qui se
// pose par PATCH …/lignes/:ligneId (cadrage FE-2d-1, § 2.1). Les avoirs n'ont pas de refus propre : une facture émise depuis
// ce lot porte le même cas sur chacune de ses lignes à 0 %, que son avoir total recopie et que son avoir partiel reprend
// (lignesAvoirAvecCopies ; cadrage, § 2.2). Texte : choix par défaut, à confirmer (cadrage, § 2.5).
export const REFUS_SANS_CAS = 'Chaque ligne à 0 % porte le cas de TVA à 0 % qui la justifie : indiquez-le (le même pour toute la facture) ; si aucun cas ne convient, l’administration l’ajoute dans « TVA à 0 % et unités ».';
export function lignesAZeroSansCas(lignes: LigneAvecCas[]): boolean {
  return lignes.some((l) => aZero(l.tauxTva) && l.casTvaZeroId === null);
}
// Création d'un brouillon saisi : refus 400 (FactureInvalideError).
export function exigerCasCoherents(lignes: LigneAvecCas[]) {
  if (plusieursCas(lignes)) throw new FactureInvalideError(REFUS_PLUSIEURS_CAS);
  const melange = refusMelangeCas(lignes);
  if (melange) throw new FactureInvalideError(melange);
}

// Cas choisis, lus en partage (FOR SHARE) avant l'écriture du brouillon ou de la ligne : une désactivation concurrente
// (paramétrage, puis cas FOR UPDATE) attend la fin de l'écriture et voit alors le brouillon, ou passe d'abord, et le cas,
// relu, est refusé ici (cadrage, § 5, N14). Inconnu ou désactivé : 400.
export async function exigerCasChoisissables(tx: Prisma.TransactionClient, ids: string[]) {
  if (!ids.length) return;
  const lus = await tx.$queryRaw<Array<{ id: string; actif: boolean }>>(Prisma.sql`SELECT "id", "actif" FROM "CasTvaZero"
    WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR SHARE`);
  if (lus.length !== ids.length || lus.some((cas) => !cas.actif)) throw new FactureRattachementRefuse(400, REFUS_CAS_INACTIF);
}

// --- Émission ---
export type CasLu = { tvaCategorie: string; tvaMotifCode: string | null; tvaMotifTexte: string | null; tvaMention: string };
export const copiesDuCas = (cas: CasLu) => ({ tvaCategorie: cas.tvaCategorie, tvaMotifCode: cas.tvaMotifCode, tvaMotifTexte: cas.tvaMotifTexte, tvaMention: cas.tvaMention });

// Code officiel de chaque unité, d'après la correspondance du jour (texte exact, M-4) ; nul sans unité ou sans correspondance.
// Exportée pour la préfiguration d'un brouillon (lot FE-2d-3a, ./signalFactureElectronique.ts), sans changement.
export async function codesUnite(tx: Prisma.TransactionClient, unites: (string | null)[]) {
  const distinctes = [...new Set(unites.filter((u): u is string => u !== null))];
  if (!distinctes.length) return new Map<string, string>();
  const lues = await tx.correspondanceUnite.findMany({ where: { unite: { in: distinctes } }, select: { unite: true, uniteCode: true } });
  return new Map(lues.map((c) => [c.unite, c.uniteCode]));
}

// Dans la transaction de l'émission, sous le verrou du paramétrage comptable (que toute écriture d'un cas ou d'une
// correspondance prend d'abord) et de la facture, avant la séquence : un refus (409) ne consomme aucun numéro. Les copies
// sont écrites avant le passage à EMISE, seule fenêtre où les déclencheurs admettent la modification de la ligne. Elles sont
// toutes réécrites, aux valeurs du jour ou nulles : une valeur posée sur le brouillon hors de l'API (SQL direct, M-10) ne
// survit pas à l'émission.
const CHAMPS_COPIES = ['uniteCode', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention'] as const;
export type Copies = Record<(typeof CHAMPS_COPIES)[number], string | null>;
const SANS_COPIE = { tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, tvaMention: null };
// Copies d'une ligne, fonction pure commune à l'émission (plus bas) et à la préfiguration d'un brouillon (lot FE-2d-3a,
// extraction sans changement de comportement) : code d'unité de la correspondance lue, copies du cas de la ligne s'il en a un.
export function copiesLigne(ligne: { unite: string | null; casTvaZeroId: string | null }, codes: Map<string, string>, cas: CasLu | null): Copies {
  return {
    uniteCode: ligne.unite === null ? null : codes.get(ligne.unite) ?? null,
    ...(ligne.casTvaZeroId !== null && cas ? copiesDuCas(cas) : SANS_COPIE),
  };
}
export async function copierLignesALEmission(tx: Prisma.TransactionClient, facture: { lignes: Array<LigneAvecCas & Copies & { id: string; unite: string | null }> }) {
  if (plusieursCas(facture.lignes)) throw new FactureRattachementRefuse(409, REFUS_PLUSIEURS_CAS);
  const melange = refusMelangeCas(facture.lignes);
  if (melange) throw new FactureRattachementRefuse(409, melange);
  if (lignesAZeroSansCas(facture.lignes)) throw new FactureRattachementRefuse(409, REFUS_SANS_CAS);
  const [casId] = casDistincts(facture.lignes);
  const cas = casId ? await tx.casTvaZero.findUniqueOrThrow({ where: { id: casId }, select: { tvaCategorie: true, tvaMotifCode: true, tvaMotifTexte: true, tvaMention: true } }) : null;
  const codes = await codesUnite(tx, facture.lignes.map((l) => l.unite));
  for (const ligne of facture.lignes) {
    const copies = copiesLigne(ligne, codes, cas);
    if (CHAMPS_COPIES.every((champ) => ligne[champ] === copies[champ])) continue;
    await tx.factureLigne.update({ where: { id: ligne.id }, data: copies });
  }
}

// --- Avoir partiel ---
// Lignes saisies, normalisées par lignesAvoirPartiel (montants inchangés), avec leur unité.
export function lignesAvoirAvecUnite(brutes: unknown) {
  const lignes = lignesAvoirPartiel(brutes);
  const saisies = Array.isArray(brutes) ? brutes : [];
  return lignes.map((ligne, index) => ({ ...ligne, unite: lireUniteLigne(saisies[index]?.unite) }));
}
type LigneOrigine = LigneAvecCas & { tvaCategorie: string | null; tvaMotifCode: string | null; tvaMotifTexte: string | null; tvaMention: string | null };
// L'avoir partiel naît émis : code d'unité de la correspondance du jour ; une ligne à 0 % reprend le cas et les copies figées
// de la facture d'origine si toutes ses lignes à 0 % portent ce cas, sinon aucun (M-6 ; cadrage, § 2.2).
export async function lignesAvoirAvecCopies<L extends { tauxTva: number; unite: string | null }>(tx: Prisma.TransactionClient, lignes: L[], origine: LigneOrigine[]) {
  const zero = origine.filter((l) => aZero(l.tauxTva));
  const repris = zero.length && zero.every((l) => l.casTvaZeroId !== null && l.casTvaZeroId === zero[0].casTvaZeroId) ? zero[0] : null;
  const codes = await codesUnite(tx, lignes.map((l) => l.unite));
  return lignes.map((ligne) => ({
    ...ligne,
    uniteCode: ligne.unite === null ? null : codes.get(ligne.unite) ?? null,
    ...(repris && ligne.tauxTva === 0 ? {
      casTvaZeroId: repris.casTvaZeroId, tvaCategorie: repris.tvaCategorie, tvaMotifCode: repris.tvaMotifCode, tvaMotifTexte: repris.tvaMotifTexte, tvaMention: repris.tvaMention,
    } : {}),
  }));
}

// --- Journal du PATCH d'une ligne (MODIFICATION_BROUILLON_LIGNE) ---
// Modèle du cadrage (§ 2.3) : « Ligne 2 : unité « h » → « heure » ; cas de TVA à 0 % « — » → « <libellé> » ».
const texteJournal = (valeur: string | null) => `« ${valeur ?? '—'} »`;
export function detailModificationLigne(ordre: number, avant: { unite: string | null; cas: string | null }, apres: { unite: string | null; cas: string | null }) {
  const changes: string[] = [];
  if (avant.unite !== apres.unite) changes.push(`unité ${texteJournal(avant.unite)} → ${texteJournal(apres.unite)}`);
  if (avant.cas !== apres.cas) changes.push(`cas de TVA à 0 % ${texteJournal(avant.cas)} → ${texteJournal(apres.cas)}`);
  return `Ligne ${ordre + 1} : ${changes.join(' ; ')}`;
}

// --- Impression (NC-1 ; QC2 A) ---
// FE-2b Q3 A (réponse de Nelson du 13-12-2026 ; lot « PDF des factures et des avoirs ») : l'unité copiée de la ligne
// (texte de la société, 40 caractères au plus) s'imprime après la quantité, séparée par une espace, comme sur le PDF du devis
// (devis/document.ts) ; rien de plus sans unité. Une unité longue déborde de la colonne comme sur le devis (ligneColonnes).
// Quantité et taux au format français (#818 : « 1,5 » et « 5,5 % », et non « 1.5 » et « 5.5 % »), comme le devis.
export function quantiteImprimee(ligne: { quantite: unknown; unite?: string | null }): string {
  const quantite = quantiteFr(ligne.quantite);
  return ligne.unite ? `${quantite} ${ligne.unite}` : quantite;
}
// Taux d'une ligne, de la ventilation et des totaux après réduction d'un avoir, suivi de « % ».
export function tauxImprime(taux: unknown): string {
  return `${tauxFr(Number(taux))} %`;
}

// Mention copiée du cas, imprimée depuis les copies de la pièce, jamais depuis le cas vivant : rien sur un brouillon (copie
// nulle). Si toutes les lignes à 0 % portent la même mention, elle s'imprime une fois sous « TVA 0 % sur … » ; sinon (lignes à
// 0 % avec et sans cas, admises avant le correctif FE-2b Q2 A, qui les refuse depuis : une pièce émise avant lui, sans portée
// faute de données réelles, règle 4), sous chaque ligne qui la porte (M-7 ; placement soumis au nouvel avis sur le code, § 2.7).
export const LARGEUR_MENTION = 80;
type LigneImprimee = { tauxTva: unknown; tvaMention?: string | null };
export function placementMentionTvaZero(lignes: LigneImprimee[]): { sousTotal: string | null; parLigne: (string | null)[] } {
  const zero = lignes.filter((l) => Number(l.tauxTva) === 0);
  const mentions = new Set(zero.map((l) => l.tvaMention ?? null));
  if (zero.length && mentions.size === 1 && !mentions.has(null)) return { sousTotal: zero[0].tvaMention!, parLigne: lignes.map(() => null) };
  return { sousTotal: null, parLigne: lignes.map((l) => (Number(l.tauxTva) === 0 && l.tvaMention ? l.tvaMention : null)) };
}
// normaliser : texte du document (texteWinAnsi, ou celui du PDF/A du Factur-X, lot FE-3b ; ouvrirDocumentPdf).
export const mentionRepliee = (mention: string, normaliser: Normaliseur = texteWinAnsi) => replierTexte(mention, LARGEUR_MENTION, normaliser);
// Sous une ligne (MB-2, lot FE-2b-2 ; #861, N-13 ; choix d'affichage par défaut, à confirmer) : la mention est décalée de
// deux caractères, dans la police à chasse fixe des lignes, pour se rattacher visiblement à sa ligne, et repliée à 78 pour
// garder la largeur totale de 80. Corps inchangé (8 ; l'avis déconseille plus petit, N-15). La mention du sous-total garde
// mentionRepliee, sans retrait.
export const LARGEUR_MENTION_LIGNE = 78;
export const RETRAIT_MENTION_LIGNE = '  ';
export const mentionSousLigne = (mention: string, normaliser: Normaliseur = texteWinAnsi) => replierTexte(mention, LARGEUR_MENTION_LIGNE, normaliser).map((morceau) => `${RETRAIT_MENTION_LIGNE}${morceau}`);
