import type { Prisma } from '@prisma/client';
import { TYPE_CLIENT_PARTICULIER } from '../clients/metier';
import { identiteNormalisee } from '../documents/identite';
import { copiesPaiement, optionDebitsEmission } from './copiesEmission';
import { categorieALEmission, decisionLieu, type DecisionLieu } from './enTete';
import { codesUnite, copiesLigne } from './lignesTva';
import { SITE_FACTURATION_ORDRE } from './metier';
import { donneesObligatoiresManquantes, jourIso, modeleCanonique, ri1Manquant, sourceLignes, sourceVentilation, type ModeleCanonique, type SourcePiece } from './modeleCanonique';

// Signal des données obligatoires de la facture électronique manquantes sur un brouillon (lot FE-2d-3a ; FE-2 Q1 A, réponse de
// Nelson du 06-12-2026, texte de l'option : « Les manques sont signalés sur le brouillon et dans « Prêt à facturer ». Le refus
// avant le numéro n'agit que si un réglage de la société est activé » ; le refus avant le numéro est livré par FE-2d-3b,
// le signal de « Prêt à facturer » vient avec FE-2d-3c). Non bloquant ; rendu par GET /api/factures (`signalFactureElectronique`, texte ou null), jamais le modèle.
//
// Préfiguration du brouillon : le modèle canonique (./modeleCanonique.ts) de ce que l'émission copierait aujourd'hui, par les
// mêmes fonctions pures (copiesPaiement, optionDebitsEmission, categorieALEmission, decisionLieu, identiteNormalisee,
// copiesLigne). Aucune écriture, aucun verrou, aucune erreur levée : ni figerIdentiteEmetteur, ni exigerIdentiteClient, ni
// copiesLieuExecution, ni copierLignesALEmission. Lectures groupées pour tous les brouillons de la liste (société, version
// active des mentions légales, cas, correspondances d'unités et sites, une fois chacun).
//
// Champ du signal (cadrage v3, avis de l'expert-comptable du 14-12-2026 sur le cadrage ; choix par défaut, à confirmer) :
// - client « B2B France » (circuit de la facture électronique, EX-02) : toutes les données manquantes, celles dont l'émission
//   est déjà refusée marquées « (l'émission sera refusée) » ; « Entité publique » (B2G, EX-04) et « Association » (circuit
//   selon l'assujettissement, EX-02 « À valider ») exclues, questions V-5 et P-9 portées à Nelson ;
// - client « B2B UE » : la mention du numéro de TVA du client (RI-1 de l'avis sur #888), pour une ligne K ou AE sans BT-48 ;
// - client particulier qui porte une ligne K ou AE : incohérence (Iris refuse tout numéro de TVA à un particulier) ;
// - sinon rien. Textes repris de l'avis (§ 2.8) ; jamais de date d'obligation ni de valeur.
export const SIGNAL_RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre. À compléter : fiche du client.';
export const SIGNAL_INCOHERENCE_PARTICULIER = 'Catégorie de TVA incohérente : une ligne porte une livraison intracommunautaire ou une autoliquidation, impossible pour un client particulier ; vérifiez le cas de TVA à 0 % de cette ligne.';
export const PREFIXE_SIGNAL_FE = 'Données manquantes pour la facture électronique : ';
export const SUFFIXE_REFUS = ' (l’émission sera refusée)';

export function signalFactureElectronique(m: ModeleCanonique): string | null {
  if (!m.contexte.brouillon) return null;
  const { typeClient } = m.contexte;
  const kOuAe = m.lignes.some((l) => l.categorie === 'K' || l.categorie === 'AE');
  if (typeClient === TYPE_CLIENT_PARTICULIER) return kOuAe ? SIGNAL_INCOHERENCE_PARTICULIER : null;
  if (typeClient === 'B2B_UE') return ri1Manquant(m) ? SIGNAL_RI1 : null;
  const manques = donneesObligatoiresManquantes(m);
  if (typeClient !== 'B2B_FRANCE' || !manques.length) return null;
  const donnees = manques.map((x) => `${x.libelle} (${x.bt})${x.refusEmission ? SUFFIXE_REFUS : ''}`).join(' ; ');
  const qui = [...new Set(manques.map((x) => x.aCompleter))].join(' ; ');
  return `${PREFIXE_SIGNAL_FE}${donnees}. À compléter : ${qui}.`;
}

// --- Préfiguration des brouillons ---
const SELECTION_BROUILLON = {
  id: true, statut: true, type: true, numero: true, origine: true, dateEmission: true, dateEcheance: true, referenceAchat: true,
  categorieOperation: true, datePrestation: true, periodeDebut: true, periodeFin: true, totalHt: true, totalTva: true, totalTtc: true,
  client: {
    select: {
      raisonSociale: true, typeClient: true, siren: true, siret: true, tvaIntra: true, adresseFacturationElectronique: true,
      sites: { orderBy: SITE_FACTURATION_ORDRE, take: 1, select: { id: true, adresse: true, complementAdresse: true, codePostal: true, ville: true, codePays: true } },
    },
  },
  intervention: { select: { siteId: true } }, contratMaintenance: { select: { siteId: true } }, chantier: { select: { adresse: true } },
  contratRecurrent: { select: { contratMaintenance: { select: { siteId: true } } } },
  lignes: {
    orderBy: { ordre: 'asc' },
    select: {
      ordre: true, designation: true, nature: true, quantite: true, prixUnitaireHt: true, totalHt: true, tauxTva: true, unite: true, casTvaZeroId: true,
      echeanceFacturee: { select: { montantBaseHt: true, remiseHt: true, montantHt: true, debut: true, fin: true } },
    },
  },
  ventilationTva: { select: { tauxTva: true, totalHt: true, totalTva: true } },
} satisfies Prisma.FactureSelect;
type BrouillonLu = Prisma.FactureGetPayload<{ select: typeof SELECTION_BROUILLON }>;
const SELECTION_SITE = { id: true, adresse: true, complementAdresse: true, codePostal: true, ville: true, codePays: true } as const;

// Lieu que l'émission copierait (copiesLieuExecution) : même décision, sans verrou.
function decisionDuBrouillon(b: BrouillonLu): DecisionLieu {
  const particulier = b.client.typeClient === TYPE_CLIENT_PARTICULIER;
  const siteAffaireId = b.origine === 'INTERVENTION' ? b.intervention?.siteId ?? null
    : b.origine === 'CONTRAT' ? b.contratMaintenance?.siteId ?? null
      : b.origine === 'CONTRAT_RECURRENT' ? b.contratRecurrent?.contratMaintenance?.siteId ?? null : null;
  const adresseChantier = b.origine === 'CHANTIER' && particulier ? b.chantier?.adresse ?? null : null;
  return decisionLieu({ origine: b.origine, particulier, siteAffaireId, adresseChantier, siteFacturationId: b.client.sites[0]?.id ?? null });
}

export async function prefigurerBrouillons(tx: Prisma.TransactionClient, ids: string[]): Promise<Map<string, ModeleCanonique>> {
  if (!ids.length) return new Map();
  const brouillons = await tx.facture.findMany({ where: { id: { in: ids }, statut: 'BROUILLON' }, select: SELECTION_BROUILLON });
  if (!brouillons.length) return new Map();
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' } });
  const mentions = await tx.mentionsLegalesVersion.findFirst({ where: { actif: true, publieeLe: { not: null } }, select: { penalites: true, escompte: true, indemniteForfaitaire: true } });
  const casIds = [...new Set(brouillons.flatMap((b) => b.lignes.flatMap((l) => (l.casTvaZeroId ? [l.casTvaZeroId] : []))))];
  const cas = casIds.length ? await tx.casTvaZero.findMany({ where: { id: { in: casIds } }, select: { id: true, tvaCategorie: true, tvaMotifCode: true, tvaMotifTexte: true, tvaMention: true } }) : [];
  const casParId = new Map(cas.map((c) => [c.id, c]));
  const codes = await codesUnite(tx, brouillons.flatMap((b) => b.lignes.map((l) => l.unite)));
  const decisions = new Map(brouillons.map((b) => [b.id, decisionDuBrouillon(b)]));
  const siteIds = [...new Set([...decisions.values()].flatMap((d) => (d.type === 'SITE' ? [d.siteId] : [])))];
  const sites = siteIds.length ? await tx.clientSite.findMany({ where: { id: { in: siteIds } }, select: SELECTION_SITE }) : [];
  const siteParId = new Map(sites.map((s) => [s.id, s]));
  const vendeur = societe ? identiteNormalisee(societe) : null;
  const paiement = copiesPaiement({ moyenPaiementAttendu: societe?.moyenPaiementAttendu ?? null, iban: societe?.iban ?? null, bic: societe?.bic ?? null });

  return new Map(brouillons.map((b) => {
    const decision = decisions.get(b.id)!;
    const site = decision.type === 'SITE' ? siteParId.get(decision.siteId) ?? null : null;
    const facturation = b.client.sites[0] ?? null;
    const source: SourcePiece = {
      type: b.type, numero: null, origine: b.origine,
      dateEmission: jourIso(b.dateEmission)!, dateEcheance: jourIso(b.dateEcheance), referenceAchat: b.referenceAchat,
      categorieOperation: categorieALEmission(b.lignes.map((l) => l.nature), b.categorieOperation),
      optionDebits: optionDebitsEmission(societe?.optionDebits),
      datePrestation: jourIso(b.datePrestation), periodeDebut: jourIso(b.periodeDebut), periodeFin: jourIso(b.periodeFin),
      totalHt: Number(b.totalHt), totalTva: Number(b.totalTva), totalTtc: Number(b.totalTtc),
      vendeur: vendeur ? {
        raisonSociale: vendeur.raisonSociale, nomCommercial: vendeur.nomCommercial, siret: vendeur.siret, siren: vendeur.siren, tvaIntra: vendeur.tvaIntra,
        adresseReceptionStatuts: vendeur.adresseReceptionStatuts, adresse: vendeur.adresse, complementAdresse: null, codePostal: vendeur.codePostal, ville: vendeur.ville, codePays: vendeur.codePays,
      } : null,
      acheteur: {
        raisonSociale: b.client.raisonSociale, typeClient: b.client.typeClient, siren: b.client.siren, siret: b.client.siret, tvaIntra: b.client.tvaIntra,
        adresseFacturationElectronique: b.client.adresseFacturationElectronique,
        adresse: facturation?.adresse ?? null, complementAdresse: facturation?.complementAdresse ?? null, codePostal: facturation?.codePostal ?? null,
        ville: facturation?.ville ?? null, codePays: facturation?.codePays ?? null,
      },
      lieu: {
        adresse: site?.adresse ?? null, complementAdresse: site?.complementAdresse ?? null, codePostal: site?.codePostal ?? null, ville: site?.ville ?? null,
        codePays: site?.codePays ?? null, texte: decision.type === 'TEXTE' ? decision.texte : null,
      },
      paiement: { moyen: paiement.paiementMoyenAttendu, iban: paiement.paiementIban, bic: paiement.paiementBic },
      mentions,
      factureOrigine: null,
      ventilation: sourceVentilation(b.ventilationTva),
      lignes: sourceLignes(b.lignes, (index) => {
        const ligne = b.lignes[index];
        const copies = copiesLigne(ligne, codes, ligne.casTvaZeroId ? casParId.get(ligne.casTvaZeroId) ?? null : null);
        return { uniteCode: copies.uniteCode, tvaCategorie: copies.tvaCategorie, tvaMotifCode: copies.tvaMotifCode, tvaMotifTexte: copies.tvaMotifTexte };
      }),
    };
    return [b.id, modeleCanonique(source, { brouillon: true })];
  }));
}

// Ajoute `signalFactureElectronique` (texte ou null) à chaque pièce de la liste ; null pour toute pièce émise.
export async function avecSignalFactureElectronique<F extends { id: string; statut: string }>(tx: Prisma.TransactionClient, factures: F[]): Promise<Array<F & { signalFactureElectronique: string | null }>> {
  const modeles = await prefigurerBrouillons(tx, factures.filter((f) => f.statut === 'BROUILLON').map((f) => f.id));
  return factures.map((f) => {
    const modele = modeles.get(f.id);
    return { ...f, signalFactureElectronique: modele ? signalFactureElectronique(modele) : null };
  });
}
