import type { AvoirPrecedent } from './apercuAvoir';
import { formatDateOnly } from './dateFormatting';
import type { EcheanceTracee } from './factureEcheance';
import type { LigneTva } from './lignesEtTva';

export type Client = { id: string; raisonSociale: string };
// CONTRAT_RECURRENT : facture d'une échéance (K-1b), créée depuis la fiche du contrat récurrent ; POST /api/factures la refuse.
export type Origine = 'CHANTIER' | 'INTERVENTION' | 'CONTRAT' | 'HORS_AFFAIRE' | 'CONTRAT_RECURRENT';
export type NatureLigne = 'PRESTATION' | 'ARTICLE';
export type Source = {
  id: string; nom?: string; titre?: string; reference?: string; clientId?: string; client?: Client; auTempsPasse?: boolean;
  statut?: string; contratMaintenanceId?: string | null; chantier?: { statut?: string } | null;
  numeroDevis?: string | null; site?: { nom: string } | null; dateDebut?: string; contratRecurrentId?: string | null;
};
// Ligne saisie (nouveau brouillon et avoir partiel). Lot FE-2b-2 : unité (texte libre, MB-7) et cas de TVA à 0 % choisi
// (identifiant, vide = aucun ; brouillon seulement, l'avoir partiel ne l'envoie pas).
export type Ligne = { designation: string; nature: NatureLigne; quantite: string; prixUnitaireHt: string; tauxTva: string; unite: string; casTvaZeroId: string };
export type Trace = {
  facture: { id: string; origine: Origine; motifHorsAffaire: string | null; client: Client;
    chantier: { id: string; nom: string; numeroDevis: string | null; statut: string } | null;
    intervention: { id: string; reference: string; titre: string; chantierId: string | null } | null;
    contratMaintenance: { id: string; titre: string; dateDebut: string | null; site: { nom: string } | null } | null;
    // K-1b-3 : rendus au seul compte qui gère les contrats récurrents ; période de l'échéancier, et non période couverte (N5).
    contratRecurrent?: { id: string; libelle: string } | null; echeancesFacturees?: EcheanceTracee[];
    // Lot K-6d-1 : location financée liée, rendue au seul compte qui gère les contrats récurrents (absente sinon).
    locationFinancee?: { id: string; libelle: string; numeroDossier: string | null; statut: string; siteLivraisonId: string | null; client: { id: string; raisonSociale: string } } | null };
  devis: { id: string; numero: string; objet: string } | null;
  devisAmbigu: boolean;
  interventionsLiees: { id: string; reference: string; titre: string }[];
};
export type Facture = {
  id: string;
  numero: string | null;
  statut: string;
  type: 'FACTURE' | 'AVOIR';
  factureOrigine?: { id: string; numero: string | null } | null;
  // Avec leur ventilation HT (ou leurs lignes, pour un document historique) : l'aperçu d'un nouvel
  // avoir en déduit sa TVA comme le serveur, d'après les bases déjà créditées (#236).
  avoirs?: ({ id: string; numero: string | null; estAvoirAnnulation: boolean } & AvoirPrecedent)[];
  dateEmission: string;
  dateEcheance: string;
  totalHt: number;
  totalTva: number;
  totalTtc: number;
  // Soldes déduits des règlements et des avoirs : null hors facture émise ou réglée.
  montantRegle?: number | null;
  montantAvoirs?: number | null;
  resteDu?: number | null;
  origine: Origine;
  motifHorsAffaire?: string | null;
  // Facture au temps passé d'une intervention : ses lignes reprennent le devis et les heures saisies.
  tempsPasse?: boolean;
  // Facture d'une échéance d'un contrat récurrent (contratRecurrentId, echeanceDebut). En-tête de toute pièce (FE-2c-1, FE-2c-2) :
  // période couverte, date de la prestation, référence du bon de commande et catégorie d'opération, modifiables sur le brouillon
  // (panneau « En-tête de la facture » ; dates d'un brouillon d'échéance : « Mentions de l’échéance »).
  contratRecurrentId?: string | null; echeanceDebut?: string | null; periodeDebut?: string | null; periodeFin?: string | null; datePrestation?: string | null;
  // Facture de l'engagement restant à courir jusqu'au terme (lot K-3a-3a, #1016 ; écran K-3a-3b).
  engagementRestant?: boolean;
  referenceAchat?: string | null; categorieOperation?: string | null;
  // Signal du lieu des travaux d'un brouillon d'un particulier (lots FE-2d-1 et QL-1 ; GET /api/factures, server/src/domaines/factures/enTete.ts).
  signalLieuTravaux?: string | null;
  // Signal du type de client et du pays du site de facturation d'un brouillon (lot FE-2d-2 ; même route, même module).
  signalTypePays?: string | null;
  // Signal des données obligatoires de la facture électronique manquantes, ou de la mention du numéro de TVA du client (lot
  // FE-2d-3a ; même route, server/src/domaines/factures/signalFactureElectronique.ts).
  signalFactureElectronique?: string | null;
  // Signes que le PDF ordinaire imprimera « ? » (réserve R-1157-2, réponse de Nelson du 01-01-2027 « Signaler sur le brouillon » ;
  // même route, server/src/domaines/factures/signalSignesPdf.ts) ; non bloquant.
  signalSignesPdf?: string | null;
  // Rappel de l'adresse de livraison d'une facture hors affaire au financeur (lot K-6d-1 ; même route, ./locationFinancee.ts du
  // serveur) et location financée liée (identifiant, null sans lien).
  signalLivraison?: string | null;
  locationFinanceeId?: string | null;
  // Refus que l'émission opposerait (facture B ou M liée à une location sans site de livraison ; réponse de Nelson du
  // 26-12-2026 à CE-1055-1) : affiché au lieu de la confirmation, sans appel à l'API.
  refusLivraison?: string | null;
  // Catégorie imposée d'un brouillon de facture d'une location de matériel en propre (lot K-6c ; « S », null sinon).
  categorieImposee?: string | null;
  client: Client;
  // Lignes enregistrées, avec leur unité, leur cas et, une fois la pièce émise, leurs copies (lot FE-2b-2).
  lignes: LigneTva[];
};

// Confirmation de l'émission d'un brouillon qui porte le rappel de l'adresse de livraison (lot K-6d-2 ; R-1055-1, point 2).
export const confirmationEmissionLivraison = (rappel: string) => `${rappel}\n\nÉmettre cette facture telle quelle ? Une fois émise, elle est numérotée et figée.`;

export const nouvelleLigne = (): Ligne => ({ designation: '', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '', tauxTva: '20', unite: '', casTvaZeroId: '' });
export const formatDate = (date: string) => formatDateOnly(date);
// Un contrat, sans numéro, se désigne par son titre, son site (omis en son absence) et sa date de début, comme dans sa
// liste (choix de #450, repris par le panneau d'origine, #452).
export const designationContrat = (contrat: { titre: string; site?: { nom: string } | null; dateDebut?: string | null }) =>
  [contrat.titre, contrat.site?.nom, contrat.dateDebut ? `début le ${formatDate(contrat.dateDebut)}` : ''].filter(Boolean).join(' — ');
