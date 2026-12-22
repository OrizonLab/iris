import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { aujourdHuiEntreprise, dateIsoStricte, dateSeuleEnJourCivil, FUSEAU_HORAIRE_PAR_DEFAUT, fuseauHoraireEntrepriseValide } from '../../commun/dates';
import { texteSansControle } from '../contratsRecurrents/metier';
import { STATUTS_DOCUMENT_FACTURE } from './metier';
import { pieceVisible } from './droits';

// ---------------------------------------------------------------------------
// Transmission d'une facture ou d'un avoir émis faite hors d'Iris, notée avec sa date et son canal (lot K-2d). Réponse de
// Nelson du 22-12-2026 à 10:34:07 UTC à Q-981-5, « Oui, date et canal » ; huit choix du commentaire 7953976007 de #980,
// retenus par Nelson le 22-12-2026 à 15:07:33 UTC, « Oui, les huit choix prudents » ; section 7 de l'avis de l'expert-comptable sur #986 ;
// B3 du contrôle avant le code de K-2c (annulation motivée). Iris ne transmet rien par ces canaux : la ligne dit qu'un compte a
// déclaré la pièce transmise. Une transmission non annulée sort la facture de la liste « à transmettre » de la facturation
// automatique et éteint son alerte, comme un envoi par courriel (contratsRecurrents/facturationAutomatique.ts).
// - Pièces (choix 3) : toute facture ou tout avoir émis (numéroté : émis, réglé ou annulé), comme son envoi.
// - Droits (choix 7) : ceux de l'envoi d'une facture (requireGestionFactures, en session : administration, et assistante
//   technique sur les pièces de son poste, pieceVisible, 404 hors périmètre), pour la saisie, l'annulation et la lecture.
// - Canaux (choix 1) : liste fermée, sans « autre ».
// - Date (choix 2) : au plus tôt la date d'émission de la pièce, au plus tard le jour civil de la société ; une date
//   postérieure au jour d'émission est admise et signalée (apresEmission).
// - Plusieurs transmissions d'une même pièce (choix 4) ; annulation motivée, une fois, sans rien effacer (choix 5).
// - Avertissement à confirmer (choix 6), gardé avec la transmission, et non un refus : canal hors plateforme pour un client
//   « B2B France » quand la pièce est émise à partir de la date d'obligation de la société (ou sans date renseignée), et canal
//   ni Chorus Pro ni plateforme pour une « Entité publique ».
// - Raison de la transmission malgré l'avertissement (K-2e) : réponse de Nelson du 22-12-2026 à 18:25:20 UTC à Q-989-1, « Oui,
//   une raison obligatoire » ; 3 à 500 caractères sans caractère de contrôle (option (c) de l'avis de l'expert-comptable sur
//   #989, lecture retenue), exigée avec la confirmation, gardée avec la transmission ; sans avertissement, une raison envoyée
//   est ignorée, comme la confirmation (choix par défaut, à confirmer). Règle gardée dans le code et en base, sans paramètre
//   (traçabilité de la piste d'audit ; choix par défaut, à confirmer).
// - Conservation (choix 8) : dix ans, règle (d), gel compris, en base (migration 20261222160000_transmission_facture_hors_iris).
// - Ordre des refus : garde (401, 403), saisie (400), pièce introuvable ou hors périmètre (404), pièce non émise (409), date
//   hors bornes (400), avertissement non confirmé (409, code AVERTISSEMENT_A_CONFIRMER), raison de l'avertissement absente ou
//   invalide (400).
// - Verrous : la pièce en partage (FOR SHARE, comme son envoi) ; pour l'annulation, puis la transmission (FOR UPDATE).
// ---------------------------------------------------------------------------
export const CANAUX_TRANSMISSION = ['PLATEFORME_AGREEE', 'CHORUS_PRO', 'COURRIER', 'REMISE_EN_MAIN_PROPRE', 'COURRIEL_HORS_IRIS'] as const;
export type CanalTransmission = typeof CANAUX_TRANSMISSION[number];

export const REFUS_CANAL_TRANSMISSION = 'Choisissez le canal de la transmission : plateforme agréée, Chorus Pro, courrier, remise en main propre ou courriel envoyé hors d’Iris.';
export const REFUS_DATE_TRANSMISSION = 'La date de la transmission doit être valide au format JJ-MM-AAAA.';
export const REFUS_PIECE_NON_EMISE = 'Seule une facture ou un avoir émis se transmet.';
export const refusDateAvantEmission = (emission: string) => `La transmission ne peut pas précéder l’émission de la pièce, le ${jourFr(emission)}.`;
export const refusDateFuture = (aujourdhui: string) => `La transmission ne peut pas être datée après aujourd’hui, le ${jourFr(aujourdhui)}.`;
export const REFUS_MOTIF_ANNULATION_TRANSMISSION = 'Indiquez le motif de l’annulation de la transmission (3 à 500 caractères, sans caractère de contrôle).';
export const REFUS_TRANSMISSION_INTROUVABLE = 'Transmission introuvable.';
export const REFUS_TRANSMISSION_DEJA_ANNULEE = 'Cette transmission est déjà annulée.';
export const REFUS_CONFIRMATION_INVALIDE = 'Confirmation de l’avertissement invalide : rouvrez le formulaire.';
export const REFUS_RAISON_AVERTISSEMENT = 'Indiquez la raison de la transmission malgré l’avertissement (3 à 500 caractères, sans caractère de contrôle).';
export const CODE_AVERTISSEMENT_A_CONFIRMER = 'AVERTISSEMENT_A_CONFIRMER';

// Textes de l'avertissement (choix 6), ceux de l'avis de l'expert-comptable sur #989 (guide pratique de la DGFiP sur la
// facturation électronique, mise à jour de décembre 2026, réponses 9, 10, 13, 14, 17 et 21). Client « B2B France » : texte daté
// (N-989-2) et, sans date d'obligation renseignée, texte qui invite à la renseigner (N-989-3). Client « Entité publique » :
// R-989-1 (Chorus Pro, directement ou, pour une facture simple, par la plateforme agréée ; module « facture de travaux »).
export const avertissementB2bFrance = (dateObligation: string) =>
  `Depuis le ${jourFr(dateObligation)}, date à laquelle la société doit émettre ses factures électroniques, une facture à un client assujetti établi en France se transmet par une plateforme agréée : une transmission par un autre canal (Chorus Pro, courrier, courriel, remise en main propre) ne satisfait plus à cette obligation, même quand elle sert à assurer la continuité (plateforme indisponible, facture rejetée, destinataire introuvable). Vérifiez le canal, ou le type du client s’il n’est pas un assujetti établi en France.`;
export const AVERTISSEMENT_B2B_FRANCE_SANS_DATE = 'La date à laquelle la société doit émettre ses factures électroniques n’est pas renseignée dans Iris. À partir de cette date, une facture à un client assujetti établi en France se transmet par une plateforme agréée, et une transmission par un autre canal (Chorus Pro, courrier, courriel, remise en main propre) ne satisfait plus à cette obligation ; avant elle, l’envoi habituel reste admis. Vérifiez le canal, ou le type du client s’il n’est pas un assujetti établi en France, et faites renseigner cette date dans l’écran Société (section « Identité fiscale »).';
export const AVERTISSEMENT_ENTITE_PUBLIQUE = 'Une facture à une entité publique (services de l’État, collectivités locales, établissements publics) se transmet par Chorus Pro : par dépôt direct sur Chorus Pro ou, pour une facture simple, par la plateforme agréée de la société, qui l’achemine vers Chorus Pro. Une demande de paiement d’un marché de travaux passe par le module « facture de travaux » de Chorus Pro. Un envoi direct (courrier, courriel, remise en main propre) n’est pas conforme. Vérifiez le canal, ou le type du client s’il n’est pas une entité publique.';

// JJ-MM-AAAA d'un jour AAAA-MM-JJ.
function jourFr(jour: string): string {
  return jour.split('-').reverse().join('-');
}

// Avertissement d'une transmission, ou null. Le type du client est celui figé à l'émission (clientTypeClient), à défaut celui
// de la fiche (pièce émise avant le lot FE-2a-2). Jours au format AAAA-MM-JJ.
export function avertissementTransmission(typeClient: string | null, canal: CanalTransmission, dateEmission: string, dateObligation: string | null): string | null {
  if (typeClient === 'B2B_FRANCE' && canal !== 'PLATEFORME_AGREEE') {
    if (!dateObligation) return AVERTISSEMENT_B2B_FRANCE_SANS_DATE;
    return dateEmission >= dateObligation ? avertissementB2bFrance(dateObligation) : null;
  }
  if (typeClient === 'ENTITE_PUBLIQUE' && canal !== 'PLATEFORME_AGREEE' && canal !== 'CHORUS_PRO') return AVERTISSEMENT_ENTITE_PUBLIQUE;
  return null;
}

export class TransmissionRefusee extends Error {
  statut: number;
  constructor(statut: number, message: string) { super(message); this.statut = statut; }
}
export class AvertissementTransmissionNonConfirme extends Error {
  avertissement: string;
  constructor(avertissement: string) { super(avertissement); this.avertissement = avertissement; }
}
const refuser = (statut: number, message: string): never => { throw new TransmissionRefusee(statut, message); };

const TRANSMISSION_LUE = {
  id: true, canal: true, dateTransmission: true, avertissement: true, raisonAvertissement: true, auteurNom: true, createdAt: true,
  motifAnnulation: true, annuleeLe: true, annuleeParNom: true,
} as const;
type TransmissionLue = Prisma.TransmissionFactureGetPayload<{ select: typeof TRANSMISSION_LUE }>;

// Forme exposée : la date déclarée en AAAA-MM-JJ, signalée si elle suit le jour d'émission de la pièce ; ni l'identifiant de
// l'auteur ni celui de l'auteur de l'annulation.
function exposer(transmission: TransmissionLue, dateEmission: string) {
  const jour = dateSeuleEnJourCivil(transmission.dateTransmission);
  return {
    id: transmission.id, canal: transmission.canal, dateTransmission: jour, apresEmission: jour > dateEmission,
    avertissement: transmission.avertissement, raisonAvertissement: transmission.raisonAvertissement,
    auteurNom: transmission.auteurNom, createdAt: transmission.createdAt,
    annulation: transmission.motifAnnulation
      ? { motif: transmission.motifAnnulation, le: transmission.annuleeLe, parNom: transmission.annuleeParNom }
      : null,
  };
}

const PIECE_TRANSMISE = { id: true, numero: true, statut: true, dateEmission: true, clientTypeClient: true, client: { select: { typeClient: true } } } as const;

// Pièce visible de l'auteur, sous verrou partagé : 404 hors périmètre, 409 si elle n'est pas émise.
async function pieceATransmettre(tx: Prisma.TransactionClient, id: string, role: string | undefined | null) {
  await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${id} FOR SHARE`;
  const piece = await tx.facture.findFirst({ where: pieceVisible(id, role), select: PIECE_TRANSMISE });
  if (!piece) return refuser(404, 'Facture introuvable.');
  if (!piece.numero || !STATUTS_DOCUMENT_FACTURE.includes(piece.statut)) return refuser(409, REFUS_PIECE_NON_EMISE);
  return piece;
}

// Nom de l'auteur copié, comme pour un envoi (documents/envois.ts) : son nom, à défaut son adresse, à défaut son identifiant.
async function nomAuteur(tx: Prisma.TransactionClient, auteur: { id: string; name: string }) {
  if (auteur.name.trim()) return auteur.name.trim();
  const compte = await tx.user.findUnique({ where: { id: auteur.id }, select: { email: true } });
  return compte?.email || auteur.id;
}

async function lireTransmissions(tx: Prisma.TransactionClient, factureId: string, dateEmission: string) {
  const transmissions = await tx.transmissionFacture.findMany({ where: { factureId }, select: TRANSMISSION_LUE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  return transmissions.map((transmission) => exposer(transmission, dateEmission));
}

export function enregistrerRoutesTransmissionsFactures(app: Express): void {
  // Transmissions notées d'une pièce, de la plus récente à la plus ancienne, annulées comprises.
  app.get('/api/factures/:id/transmissions', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const lu = await transactionVerifiee(async (tx) => {
        const piece = await tx.facture.findFirst({ where: pieceVisible(paramId(req), req.user?.role), select: PIECE_TRANSMISE });
        if (!piece) return refuser(404, 'Facture introuvable.');
        return { transmissions: await lireTransmissions(tx, piece.id, dateSeuleEnJourCivil(piece.dateEmission)) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json(lu);
    } catch (error) {
      if (error instanceof TransmissionRefusee) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Lecture des transmissions de la facture impossible.' });
    }
  });

  // Transmission notée : { canal, dateTransmission (JJ-MM-AAAA ou AAAA-MM-JJ), avertissementConfirme?, raisonAvertissement? } ;
  // l'avertissement se confirme par son texte exact, relu sous le verrou de la pièce (comme la confirmation d'une double saisie
  // de règlement), avec sa raison (K-2e).
  app.post('/api/factures/:id/transmissions', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    const corps = req.body ?? {};
    const canal = (CANAUX_TRANSMISSION as readonly string[]).includes(corps.canal) ? corps.canal as CanalTransmission : null;
    if (!canal) return res.status(400).json({ error: REFUS_CANAL_TRANSMISSION });
    const dateIso = dateIsoStricte(corps.dateTransmission);
    if (!dateIso) return res.status(400).json({ error: REFUS_DATE_TRANSMISSION });
    const jour = dateSeuleEnJourCivil(dateIso);
    const confirme = corps.avertissementConfirme;
    if (confirme !== undefined && (typeof confirme !== 'string' || confirme.length > 1000)) return res.status(400).json({ error: REFUS_CONFIRMATION_INVALIDE });
    const raisonEnvoyee = corps.raisonAvertissement;
    if (raisonEnvoyee !== undefined && (typeof raisonEnvoyee !== 'string' || raisonEnvoyee.length > 2000)) return res.status(400).json({ error: REFUS_RAISON_AVERTISSEMENT });
    try {
      const transmission = await transactionVerifiee(async (tx) => {
        const piece = await pieceATransmettre(tx, paramId(req), req.user?.role);
        const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true, dateObligation: true } });
        const fuseau = fuseauHoraireEntrepriseValide(societe?.fuseauHoraire) ? societe!.fuseauHoraire : FUSEAU_HORAIRE_PAR_DEFAUT;
        const emission = dateSeuleEnJourCivil(piece.dateEmission);
        const aujourdhui = aujourdHuiEntreprise(fuseau);
        if (jour < emission) return refuser(400, refusDateAvantEmission(emission));
        if (jour > aujourdhui) return refuser(400, refusDateFuture(aujourdhui));
        const obligation = societe?.dateObligation ? dateSeuleEnJourCivil(societe.dateObligation) : null;
        const avertissement = avertissementTransmission(piece.clientTypeClient ?? piece.client.typeClient, canal, emission, obligation);
        if (avertissement && confirme !== avertissement) throw new AvertissementTransmissionNonConfirme(avertissement);
        const raisonAvertissement = avertissement ? texteSansControle(raisonEnvoyee, 3, 500) : null;
        if (avertissement && !raisonAvertissement) return refuser(400, REFUS_RAISON_AVERTISSEMENT);
        const cree = await tx.transmissionFacture.create({
          data: { factureId: piece.id, canal, dateTransmission: new Date(`${jour}T00:00:00.000Z`), avertissement, raisonAvertissement, auteurId: req.user!.id, auteurNom: await nomAuteur(tx, req.user!) },
          select: TRANSMISSION_LUE,
        });
        return exposer(cree, emission);
      });
      return res.status(201).json(transmission);
    } catch (error) {
      if (error instanceof AvertissementTransmissionNonConfirme) return res.status(409).json({ error: error.message, code: CODE_AVERTISSEMENT_A_CONFIRMER, avertissement: error.avertissement });
      if (error instanceof TransmissionRefusee) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Enregistrement de la transmission de la facture impossible.' });
    }
  });

  // Annulation motivée d'une transmission notée par erreur : { motif } ; la transmission reste, barrée, avec son motif.
  app.post('/api/factures/:id/transmissions/:transmissionId/annulation', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    const motif = texteSansControle((req.body ?? {}).motif, 3, 500);
    if (!motif) return res.status(400).json({ error: REFUS_MOTIF_ANNULATION_TRANSMISSION });
    const transmissionId = String(req.params.transmissionId);
    try {
      const transmission = await transactionVerifiee(async (tx) => {
        const piece = await pieceATransmettre(tx, paramId(req), req.user?.role);
        await tx.$queryRaw`SELECT 1 FROM "TransmissionFacture" WHERE "id" = ${transmissionId} AND "factureId" = ${piece.id} FOR UPDATE`;
        const existante = await tx.transmissionFacture.findFirst({ where: { id: transmissionId, factureId: piece.id }, select: { id: true, motifAnnulation: true } });
        if (!existante) return refuser(404, REFUS_TRANSMISSION_INTROUVABLE);
        if (existante.motifAnnulation) return refuser(409, REFUS_TRANSMISSION_DEJA_ANNULEE);
        const annulee = await tx.transmissionFacture.update({
          where: { id: existante.id },
          data: { motifAnnulation: motif, annuleeLe: new Date(), annuleeParId: req.user!.id, annuleeParNom: await nomAuteur(tx, req.user!) },
          select: TRANSMISSION_LUE,
        });
        return exposer(annulee, dateSeuleEnJourCivil(piece.dateEmission));
      });
      return res.json(transmission);
    } catch (error) {
      if (error instanceof TransmissionRefusee) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Annulation de la transmission de la facture impossible.' });
    }
  });
}
