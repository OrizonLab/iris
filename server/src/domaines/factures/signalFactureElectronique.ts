import type { Prisma } from '@prisma/client';
import { TYPE_CLIENT_PARTICULIER } from '../clients/metier';
import { identiteNormalisee } from '../documents/identite';
import { copiesPaiement, optionDebitsEmission } from './copiesEmission';
import { categorieALEmission, decisionLieu, type DecisionLieu } from './enTete';
import { codesUnite, copiesLigne } from './lignesTva';
import { SITE_FACTURATION_ORDRE } from './metier';
import { A_COMPLETER, categorieManquante, donneesObligatoiresManquantes, ecartsDuFormat, jourIso, modeleCanonique, ri1Manquant, sourceLignes, sourceVentilation, type ModeleCanonique, type SourcePiece } from './modeleCanonique';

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
// - sinon rien, hors la catégorie d'opération manquante, signalée pour tout type de client depuis le lot RI-2/C (ci-dessous),
//   « Entité publique » et « Association » comprises. Textes repris de l'avis (§ 2.8) ; jamais de date d'obligation ni de valeur.
// Signal aligné sur le contrôle avant le numéro (lot FE-2d-3c ; N1 du contrôle de cohérence avant la fusion de #896, #897) :
// - réglage « Contrôle de la facture électronique avant le numéro » activé : un brouillon « B2B France » signale aussi les
//   écarts du format (BR-CO-17, BR-O-11, BR-O-12), et une seule phrase finale dit que l'émission sera refusée (N5 du contrôle
//   du cadrage de FE-2d-3c, au lieu d'une mention par donnée) ; désactivé, le signal reste celui de FE-2d-3a ;
// - le refus de RI-1 étant toujours actif (#896), son signal le dit ;
// - le SIRET de la société, que l'émission exige toujours (identité de l'émetteur), est nommé quand il manque, hors de la
//   liste des données de l'EN16931 (N8 des montants et N-4 de l'avis sur #894, #895 ; N1 du contrôle du cadrage).
// Catégorie d'opération manquante (lot RI-2/C, refus toujours actif, tout client) : le brouillon « B2B France » la marque
// « (l’émission sera refusée) » dans la liste ; tout autre type de client reçoit SIGNAL_CATEGORIE, après son texte éventuel.
// Le décompte de « Prêt à facturer » (controleFactureElectroniqueBrouillons) compte exactement les brouillons que ce signal
// nomme (B4 du contrôle du cadrage).
export const SIGNAL_RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre ; l’émission sera refusée tant qu’il manque. À compléter : fiche du client.';
export const SIGNAL_INCOHERENCE_PARTICULIER = 'Catégorie de TVA incohérente : une ligne porte une autoliquidation, impossible pour un client particulier ; vérifiez le cas de TVA à 0 % de cette ligne.';
export const SIGNAL_INCOHERENCE_PARTICULIER_K = 'Catégorie de TVA incohérente : une ligne porte la catégorie « Livraison intracommunautaire (K) », dont l’exonération exige le numéro de TVA intracommunautaire du client ; un client particulier n’en a pas : l’émission sera refusée tant que le cas de TVA à 0 % de cette ligne n’est pas corrigé.';
export const SIGNAL_CATEGORIE = 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer ; l’émission sera refusée tant qu’elle n’est pas choisie. À compléter : brouillon de la facture.';
export const PREFIXE_SIGNAL_FE = 'Données manquantes pour la facture électronique : ';
export const PREFIXE_ECARTS_FE = 'Incohérences pour la facture électronique : ';
export const SUFFIXE_REFUS = ' (l’émission sera refusée)';
export const PHRASE_CONTROLE_ACTIVE = 'L’émission sera refusée tant qu’elles demeurent (contrôle de la facture électronique avant le numéro activé).';
export const SIRET_SOCIETE = 'SIRET de la société';

// État du signal d'un brouillon : son texte (ou null) et s'il annonce un refus de l'émission.
export type EtatSignal = { texte: string | null; refus: boolean };
export function etatSignalFactureElectronique(m: ModeleCanonique, controleActive = false): EtatSignal {
  if (!m.contexte.brouillon) return { texte: null, refus: false };
  const { typeClient } = m.contexte;
  const kOuAe = m.lignes.some((l) => l.categorie === 'K' || l.categorie === 'AE');
  const ri1 = ri1Manquant(m);
  // RI-1/K (lot FE-2d-3c, réponse de Nelson du 14-12-2026, « Oui, toute ligne K ») : une ligne K d'un
  // particulier est refusée (B2 du contrôle du cadrage), une ligne AE d'un particulier reste seulement signalée.
  if (typeClient !== 'B2B_FRANCE') {
    const base: EtatSignal = typeClient === TYPE_CLIENT_PARTICULIER
      ? (kOuAe ? (ri1 ? { texte: SIGNAL_INCOHERENCE_PARTICULIER_K, refus: true } : { texte: SIGNAL_INCOHERENCE_PARTICULIER, refus: false }) : { texte: null, refus: false })
      : (ri1 ? { texte: SIGNAL_RI1, refus: true } : { texte: null, refus: false });
    if (!categorieManquante(m)) return base;
    return { texte: base.texte ? `${base.texte} ${SIGNAL_CATEGORIE}` : SIGNAL_CATEGORIE, refus: true };
  }
  const manques: Array<{ libelle: string; bt: string | null; aCompleter: string; refusEmission: boolean }> = donneesObligatoiresManquantes(m)
    .map((x) => (ri1 && x.bt === 'BT-48' ? { ...x, refusEmission: true } : x));
  if (!m.vendeur?.siret) manques.push({ libelle: SIRET_SOCIETE, bt: null, aCompleter: A_COMPLETER.SOCIETE, refusEmission: true });
  const ecarts = controleActive ? ecartsDuFormat(m) : [];
  if (!manques.length && !ecarts.length) return { texte: null, refus: false };
  const marque = (refus: boolean) => (refus && !controleActive ? SUFFIXE_REFUS : '');
  const parties: string[] = [];
  if (manques.length) parties.push(`${PREFIXE_SIGNAL_FE}${manques.map((x) => `${x.libelle}${x.bt ? ` (${x.bt})` : ''}${marque(x.refusEmission)}`).join(' ; ')}.`);
  if (ecarts.length) parties.push(`${PREFIXE_ECARTS_FE}${ecarts.map((x) => `${x.libelle} (${x.bt})`).join(' ; ')}.`);
  if (controleActive) parties.push(PHRASE_CONTROLE_ACTIVE);
  const qui = [...new Set(manques.map((x) => x.aCompleter))];
  if (qui.length) parties.push(`À compléter : ${qui.join(' ; ')}.`);
  return { texte: parties.join(' '), refus: controleActive || manques.some((x) => x.refusEmission) };
}

export function signalFactureElectronique(m: ModeleCanonique, controleActive = false): string | null {
  return etatSignalFactureElectronique(m, controleActive).texte;
}

// --- Préfiguration des brouillons ---
const SELECTION_BROUILLON = {
  id: true, statut: true, type: true, numero: true, origine: true, dateEmission: true, dateEcheance: true, referenceAchat: true,
  clientRaisonSociale: true, categorieOperation: true, datePrestation: true, periodeDebut: true, periodeFin: true, totalHt: true, totalTva: true, totalTtc: true,
  client: {
    select: {
      raisonSociale: true, typeClient: true, siren: true, siret: true, tvaIntra: true, adresseFacturationElectronique: true,
      sites: { orderBy: SITE_FACTURATION_ORDRE, take: 1, select: { id: true, adresse: true, complementAdresse: true, codePostal: true, ville: true, codePays: true } },
    },
  },
  intervention: { select: { siteId: true } }, contratMaintenance: { select: { siteId: true } }, chantier: { select: { adresse: true } },
  contratRecurrent: { select: { contratMaintenance: { select: { siteId: true } } } },
  locationFinancee: { select: { siteLivraisonId: true } },
  lignes: {
    orderBy: { ordre: 'asc' },
    select: {
      ordre: true, designation: true, nature: true, quantite: true, prixUnitaireHt: true, totalHt: true, tauxTva: true, unite: true, casTvaZeroId: true,
      echeanceFacturee: { select: { montantBaseHt: true, remiseHt: true, montantHt: true, debut: true, fin: true } },
      engagementRestant: { select: { montantBaseHt: true, remiseHt: true, montantHt: true, debut: true, fin: true } },
    },
  },
  ventilationTva: { select: { tauxTva: true, totalHt: true, totalTva: true } },
} satisfies Prisma.FactureSelect;
type BrouillonLu = Prisma.FactureGetPayload<{ select: typeof SELECTION_BROUILLON }>;
const SELECTION_SITE = { id: true, adresse: true, complementAdresse: true, codePostal: true, ville: true, codePays: true } as const;
const SELECTION_SOCIETE = {
  raisonSociale: true, nomCommercial: true, siret: true, tvaIntra: true, adresse: true, codePostal: true, ville: true, codePays: true,
  telephone: true, email: true, siteWeb: true, piedFacture: true, couleurPrimaire: true, logoDocumentId: true, siren: true, adresseReceptionStatuts: true,
  optionDebits: true, moyenPaiementAttendu: true, iban: true, bic: true,
} satisfies Prisma.CompanySettingsSelect;

// Lieu que l'émission copierait (copiesLieuExecution) : même décision, sans verrou.
function decisionDuBrouillon(b: BrouillonLu): DecisionLieu {
  const particulier = b.client.typeClient === TYPE_CLIENT_PARTICULIER;
  const siteAffaireId = b.origine === 'INTERVENTION' ? b.intervention?.siteId ?? null
    : b.origine === 'CONTRAT' ? b.contratMaintenance?.siteId ?? null
      : b.origine === 'CONTRAT_RECURRENT' ? b.contratRecurrent?.contratMaintenance?.siteId ?? null
        // Lot K-6d-1 : facture hors affaire liée à une location financée, site de livraison de la location.
        : b.origine === 'HORS_AFFAIRE' ? b.locationFinancee?.siteLivraisonId ?? null : null;
  const adresseChantier = b.origine === 'CHANTIER' && particulier ? b.chantier?.adresse ?? null : null;
  return decisionLieu({ origine: b.origine, particulier, siteAffaireId, adresseChantier, siteFacturationId: b.client.sites[0]?.id ?? null });
}

export async function prefigurerBrouillons(tx: Prisma.TransactionClient, ids: string[]): Promise<Map<string, ModeleCanonique>> {
  const prefigures = await prefigurerBrouillonsAvecSources(tx, ids);
  return new Map([...prefigures].map(([id, { modele }]) => [id, modele]));
}

// Modèle de chaque brouillon et sa source (lieu que l'émission copierait, adresse du site de facturation, catégorie) : le signal
// des signes du PDF ordinaire (./signalSignesPdf.ts, R-1157-2) en lit le lieu des travaux et l'adresse de livraison imprimés.
export type BrouillonPrefigure = { modele: ModeleCanonique; source: SourcePiece };
export async function prefigurerBrouillonsAvecSources(tx: Prisma.TransactionClient, ids: string[]): Promise<Map<string, BrouillonPrefigure>> {
  if (!ids.length) return new Map();
  const brouillons = await tx.facture.findMany({ where: { id: { in: ids }, statut: 'BROUILLON' }, select: SELECTION_BROUILLON });
  if (!brouillons.length) return new Map();
  // Société lue sans l'IBAN ni le BIC au-delà du bloc paiement, champs limités à ceux que lisent identiteNormalisee,
  // copiesPaiement et l'option pour les débits (N3 de l'audit des droits de #894, #895).
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: SELECTION_SOCIETE });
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
      // Raison sociale de la copie du brouillon (Facture.clientRaisonSociale, copiée à sa création et non recopiée à l'émission) :
      // celle qu'imprime le PDF et que juge le refus de FE-3c-3 (C1 du contrôle du cadrage de R-1157-2 ; modeleCanonique.ts).
      acheteur: {
        raisonSociale: b.clientRaisonSociale, typeClient: b.client.typeClient, siren: b.client.siren, siret: b.client.siret, tvaIntra: b.client.tvaIntra,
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
    return [b.id, { modele: modeleCanonique(source, { brouillon: true }), source }];
  }));
}

// Réglage « Contrôle de la facture électronique avant le numéro » (lot FE-2d-3b), lu sans verrou.
export async function controleFactureElectroniqueActive(tx: Prisma.TransactionClient): Promise<boolean> {
  const reglage = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { controleFactureElectronique: true } });
  return reglage?.controleFactureElectronique === true;
}

// Ajoute `signalFactureElectronique` (texte ou null) à chaque pièce de la liste ; null pour toute pièce émise.
export async function avecSignalFactureElectronique<F extends { id: string; statut: string }>(tx: Prisma.TransactionClient, factures: F[]): Promise<Array<F & { signalFactureElectronique: string | null }>> {
  const ids = factures.filter((f) => f.statut === 'BROUILLON').map((f) => f.id);
  const [modeles, controleActive] = ids.length ? await Promise.all([prefigurerBrouillons(tx, ids), controleFactureElectroniqueActive(tx)]) : [new Map<string, ModeleCanonique>(), false];
  return factures.map((f) => {
    const modele = modeles.get(f.id);
    return { ...f, signalFactureElectronique: modele ? signalFactureElectronique(modele, controleActive) : null };
  });
}

// --- Contrôle « Données de la facture électronique » de « Prêt à facturer » (lot FE-2d-3c ; FE-2 Q1 A, « Les manques sont
// signalés sur le brouillon et dans « Prêt à facturer » » ; lecture retenue, choix par défaut, à confirmer : un décompte des
// brouillons que le signal nomme, sans numéro ni valeur). Toujours non bloquant : il n'entre pas dans `pret` du diagnostic.
export function controleFactureElectroniqueDepuisEtats(etats: EtatSignal[], controleActive: boolean) {
  const signales = etats.filter((e) => e.texte !== null).length;
  const refuses = etats.filter((e) => e.texte !== null && e.refus).length;
  const reglage = controleActive ? 'Contrôle avant le numéro activé.' : 'Contrôle avant le numéro désactivé (écran Société).';
  return {
    cle: 'FACTURE_ELECTRONIQUE',
    bloquant: false,
    pret: signales === 0,
    libelle: 'Données de la facture électronique (brouillons)',
    detail: signales === 0
      ? `${reglage} Aucun brouillon ne porte de signal de la facture électronique.`
      : `${reglage} ${signales} brouillon(s) portent un signal de la facture électronique, dont ${refuses} seront refusé(s) à l’émission tant que leur signal demeure ; le détail figure sur chaque brouillon.`,
    route: '/factures',
  };
}

export async function controleFactureElectroniqueBrouillons(tx: Prisma.TransactionClient) {
  const brouillons = await tx.facture.findMany({ where: { statut: 'BROUILLON' }, select: { id: true } });
  const [modeles, controleActive] = await Promise.all([prefigurerBrouillons(tx, brouillons.map((b) => b.id)), controleFactureElectroniqueActive(tx)]);
  return controleFactureElectroniqueDepuisEtats([...modeles.values()].map((m) => etatSignalFactureElectronique(m, controleActive)), controleActive);
}
