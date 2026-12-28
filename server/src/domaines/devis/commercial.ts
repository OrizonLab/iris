import type { Prisma } from '@prisma/client';
import type express from 'express';
import { COMMERCIAL_OR_FILTER, isCommercialLike } from '../../droits/roles';
import type { AuthRequest } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { auteurJournalSav } from '../interventions/metier';
import { DevisConflitError, DevisDroitError, DevisSaisieError } from './metier';

// ---------------------------------------------------------------------------
// Commercial du devis (lot (i), sous-lot I-1c ; issue #1080). Réponses de Nelson du 27-12-2026 :
// - I-1c, « Oui, obligatoire pour signer » (conséquence affichée : « Réglage de la société : pas de signature sans
//   commercial ; une assistante devra parfois le choisir avant la signature. ») ;
// - Q-I-13, « Le commercial, lui-même seulement » (« Proposé d'office à sa création ; assistantes, direction, comptable et
//   administration choisissent tout commercial actif, jusqu'à la signature. »).
// Lecture retenue (#1080) : un compte de type commercial ne choisit que lui-même ; tout autre compte qui écrit les devis,
// en session, choisit tout commercial actif (COMMERCIAL_OR_FILTER, comme le commercial d'un chantier). Choix par défaut, à
// confirmer (règle 5, le plus restrictif) : un commercial ne retire ni ne remplace le commercial qu'un autre compte a
// choisi ; une clé d'intégration n'envoie pas de commercial (403), comme à l'ouverture d'un chantier.
// La commission suit le commercial du chantier au calcul (règle 6 du cadrage) : celui du devis n'est que sa valeur de départ,
// reprise à la conversion (./conversion.ts).
// ---------------------------------------------------------------------------

export const REFUS_CLE_COMMERCIAL_DEVIS = 'Une clé d’intégration ne choisit pas le commercial d’un devis : il se choisit en session, par un compte qui écrit les devis.';
export const REFUS_COMMERCIAL_LUI_MEME = 'Un commercial ne choisit que lui-même comme commercial d’un devis ; l’administration, la direction, le comptable et les assistantes choisissent tout commercial actif.';
export const REFUS_COMMERCIAL_D_UN_AUTRE = 'Ce devis porte un autre commercial : seuls l’administration, la direction, le comptable et les assistantes le changent.';
export const REFUS_COMMERCIAL_INCONNU = 'Commercial introuvable ou désactivé : choisissez un commercial actif.';
// Périmètre des devis d'un commercial (réponse de Nelson du 28-12-2026, « Non, ses devis et ceux sans commercial » ; #1080).
export const REFUS_DEVIS_D_UN_AUTRE_COMMERCIAL = 'Ce devis porte un autre commercial : un commercial ne modifie, ne révise, n’envoie, ne signe, ne change le statut et ne convertit que ses devis et ceux sans commercial.';
export const REFUS_SIGNATURE_SANS_COMMERCIAL = 'Choisissez le commercial du devis avant de le faire signer : la société l’exige (réglage des commissions).';
export const REFUS_SIGNATURE_COMMERCIAL_INACTIF = 'Le commercial de ce devis est désactivé ou n’est plus commercial : choisissez un commercial actif avant de le faire signer.';

// Seul le type de compte « commercial » est limité à lui-même ; un administrateur « aussi commercial » choisit comme
// l'administration.
function limiteALuiMeme(req: express.Request): boolean {
  return (req as AuthRequest).user?.role === 'COMMERCIAL';
}

// Périmètre des devis d'un commercial (réponse de Nelson du 28-12-2026 à « Un commercial peut-il modifier ou signer le devis
// d’un collègue ? » : « Non, ses devis et ceux sans commercial » ; lecture retenue et cadrage sur #1080). Un compte de type
// commercial lit tous les devis, mais ne modifie, ne révise, ne signe et ne convertit que ceux dont il est le commercial et ceux
// sans commercial ; l'envoi et le changement de statut suivent la même règle (choix par défaut, à confirmer : le plus
// restrictif). Les autres comptes qui écrivent les devis gardent tout le périmètre (lecture retenue), une clé d'intégration
// aussi (état actuel, choix par défaut, à confirmer). Appelé sous le verrou du devis, sur son commercial relu dans la
// transaction, juste après le 404 et avant tout refus lu sous le verrou (400 ou 409). La duplication n'est pas limitée : elle ne
// modifie pas le devis copié, et le duplicata nomme son auteur (commercialDuplicata ; choix par défaut, à confirmer).
export function devisDUnAutreCommercial(req: express.Request, devis: { commercialId: string | null }): boolean {
  return limiteALuiMeme(req) && devis.commercialId !== null && devis.commercialId !== (req as AuthRequest).user?.id;
}
export function exigerDevisDuCommercial(req: express.Request, devis: { commercialId: string | null }): void {
  if (devisDUnAutreCommercial(req, devis)) throw new DevisDroitError(REFUS_DEVIS_D_UN_AUTRE_COMMERCIAL);
}

// Commercial lu dans le corps d'une création ou d'une modification. Clé absente : le devis garde le sien (création :
// le commercial auteur, proposé d'office, sinon aucun). null ou chaîne vide : aucun. Refus avant toute écriture.
export async function lireCommercialDevis(
  tx: Prisma.TransactionClient, req: express.Request, body: Record<string, unknown>, precedent: { commercialId: string | null } | null,
): Promise<string | null> {
  const actuel = precedent?.commercialId ?? null;
  const auteurId = (req as AuthRequest).user?.id ?? null;
  if (!('commercialId' in body)) {
    if (precedent) return actuel;
    return limiteALuiMeme(req) && auteurId ? auteurId : null;
  }
  if ((req as ApiRequest).apiKey) throw new DevisDroitError(REFUS_CLE_COMMERCIAL_DEVIS);
  const brut = body.commercialId;
  if (brut !== null && brut !== undefined && typeof brut !== 'string') throw new DevisSaisieError('Commercial du devis invalide.');
  const demande = typeof brut === 'string' && brut.trim() ? brut.trim() : null;
  if (demande === actuel) return actuel;
  if (limiteALuiMeme(req)) {
    // Inatteignable depuis le périmètre des devis (exigerDevisDuCommercial, appelé avant) ; gardé en défense.
    if (actuel !== null && actuel !== auteurId) throw new DevisDroitError(REFUS_COMMERCIAL_D_UN_AUTRE);
    if (demande !== null && demande !== auteurId) throw new DevisDroitError(REFUS_COMMERCIAL_LUI_MEME);
  }
  if (demande !== null && !await tx.user.findFirst({ where: { id: demande, actif: true, OR: COMMERCIAL_OR_FILTER }, select: { id: true } })) {
    throw new DevisSaisieError(REFUS_COMMERCIAL_INCONNU);
  }
  return demande;
}

// Commercial d'un duplicata (nouvelle affaire) : le commercial auteur pour un compte commercial ; sinon celui du devis copié,
// s'il est encore un commercial actif, sinon aucun (choix par défaut, à confirmer).
export async function commercialDuplicata(tx: Prisma.TransactionClient, req: express.Request, source: { commercialId: string | null }): Promise<string | null> {
  if (limiteALuiMeme(req)) return (req as AuthRequest).user?.id ?? null;
  if (!source.commercialId) return null;
  return (await tx.user.findFirst({ where: { id: source.commercialId, actif: true, OR: COMMERCIAL_OR_FILTER }, select: { id: true } }))?.id ?? null;
}

// Signature : refusée sans commercial tant que le réglage de la société l'exige et qu'un commercial actif existe (même
// règle que la garde en base, migration 20261227200000_commercial_devis), et refusée si le commercial choisi n'est plus un
// commercial actif.
export async function exigerCommercialSignature(tx: Prisma.TransactionClient, devis: { commercialId: string | null }): Promise<void> {
  if (devis.commercialId) {
    const commercial = await tx.user.findUnique({ where: { id: devis.commercialId }, select: { role: true, estCommercial: true, actif: true } });
    if (!commercial || !commercial.actif || !isCommercialLike(commercial)) throw new DevisConflitError(REFUS_SIGNATURE_COMMERCIAL_INACTIF);
    return;
  }
  const reglage = await tx.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { commercialObligatoireDevis: true } });
  if (!(reglage?.commercialObligatoireDevis ?? true)) return;
  if (await tx.user.count({ where: { actif: true, OR: COMMERCIAL_OR_FILTER } }) > 0) throw new DevisConflitError(REFUS_SIGNATURE_SANS_COMMERCIAL);
}

// Changement du commercial d'un devis, au journal du devis (cible DEVIS, action CHANGEMENT_COMMERCIAL), dans la transaction
// qui l'enregistre : sans la trace, le changement n'a pas lieu (#181). Les noms sont figés à l'acte. La création ne s'y
// écrit pas, comme pour le statut (./journal.ts).
export async function journaliserCommercialDevis(tx: Prisma.TransactionClient, req: express.Request, devisId: string, avantId: string | null, apresId: string | null) {
  if (avantId === apresId) return;
  const nom = async (id: string | null) => (id ? (await tx.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? null : null);
  await tx.journalSaisieChantier.create({ data: {
    chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null, clientId: null, devisId,
    cible: 'DEVIS', cibleId: devisId, action: 'CHANGEMENT_COMMERCIAL',
    ...auteurJournalSav(req as AuthRequest),
    avant: { commercialId: avantId, commercialNom: await nom(avantId) },
    apres: { commercialId: apresId, commercialNom: await nom(apresId) },
  } });
}
