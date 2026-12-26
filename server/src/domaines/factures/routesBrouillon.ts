import type { Express } from 'express';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { decimalToNumber } from '../../commun/montants';
import { jourFr } from '../contratsRecurrents/facturationCalcul';
import { type DatesBrouillonEcheance, REFUS_PERIODE_INVERSEE, controlerDatesBrouillonEcheance, refusDateHorsPeriode } from '../contratsRecurrents/facturation';
import { controlerDatesBrouillonEngagementRestant } from '../contratsRecurrents/engagementRestant';
import { REFUS_CATEGORIE_LOCATION_MATERIEL, categorieRefuseeLocationMateriel } from '../contratsRecurrents/locationMateriel';
import { FactureRattachementRefuse, factureInclude } from './metier';
import { REFUS_LOCATION_HORS_AFFAIRE, exigerLocationDuFinanceur, lireLocationFinanceeId, locationLisible } from './locationFinancee';
import { pieceVisible } from './droits';
import { REFUS_PIECE_ABANDONNEE, STATUT_ABANDONNEE } from './abandon';
import {
  type CategorieOperation, LIBELLES_CATEGORIE, lireCategorie, lireReferenceAchat,
} from './enTete';

// En-tête du brouillon d'une facture (PATCH /api/factures/:id/brouillon ; K-1b-1 pour la facture d'échéance, ouverte à toute
// origine par FE-2c-1, cadrage FE-2c, § 2.1 à 2.3 ; route déplacée de contratsRecurrents/facturation.ts, qui garde les
// contrôles propres à l'échéance, MC-4, choix par défaut, à confirmer). Droits inchangés : requireGestionFactures, brouillon
// dans le périmètre du lecteur (pieceVisible, 404 sinon), brouillon seulement (409), sous le verrou de la facture, que
// l'émission prend aussi. Les montants, les lignes, l'origine et le client ne s'y modifient pas.
// - Toute origine : période couverte (les deux bornes), date de la prestation, référence du bon de commande (BT-13) et
//   catégorie d'opération (BT-23, B, S ou M sur tout brouillon, facture d'échéance comprise : « Qf-3:A » du 13-12-2026,
//   FE-2c-1b, qui remplace Q9 A et MC-2 sur ce point). `null` efface la référence et la catégorie ; hors échéance, il efface aussi une date. Les dates se jugent sur l'état obtenu.
// - Brouillon d'échéance : date de la facture et échéance de paiement en plus, toutes les dates obligatoires, contrôles,
//   avertissements et action du journal de K-1b inchangés (MODIFICATION_BROUILLON_ECHEANCE).
// - Facture de l'engagement restant (lot K-3a-3a) : date de la facture et échéance de paiement (obligatoires ; au plus tôt la
//   date d'effet, jamais future), référence et catégorie ; la période et la date de la prestation ne s'y modifient pas (400).
// - Autre origine : date de la facture et échéance refusées (400 ; #352 reste ouverte), bornes de la période par paire, date
//   de la prestation seule ou dans la période (Facture_periode_check, Facture_date_prestation_periode_check), action
//   MODIFICATION_BROUILLON au journal de la facture.
// Détail du journal : « <libellé> : <avant> → <après> » par champ changé, joints par « ; », dates en JJ-MM-AAAA, « — » pour une
// valeur vide, catégorie par son libellé.
const CHAMPS_DATES = ['periodeDebut', 'periodeFin', 'datePrestation'] as const;
const CHAMPS_DATES_ECHEANCE = ['dateEmission', 'dateEcheance'] as const;
const CHAMPS_TEXTE = ['referenceAchat', 'categorieOperation'] as const;
const CHAMPS = [...CHAMPS_DATES, ...CHAMPS_DATES_ECHEANCE, ...CHAMPS_TEXTE] as const;
type Champ = typeof CHAMPS[number];
type ChampDate = typeof CHAMPS_DATES[number] | typeof CHAMPS_DATES_ECHEANCE[number];
const estChampDate = (champ: Champ): champ is ChampDate => (CHAMPS_DATES as readonly string[]).includes(champ) || (CHAMPS_DATES_ECHEANCE as readonly string[]).includes(champ);

const LIBELLES: Record<Champ, string> = {
  periodeDebut: 'Début de la période couverte', periodeFin: 'Fin de la période couverte', datePrestation: 'Date de la prestation',
  dateEmission: 'Date de la facture', dateEcheance: 'Échéance de paiement',
  referenceAchat: 'Référence du bon de commande', categorieOperation: 'Catégorie d’opération',
};
const REFUS_CLES = 'Seules la période couverte, la date de la prestation, la référence du bon de commande, la catégorie d’opération, la date de la facture, l’échéance de paiement et la location financée d’un brouillon se modifient ici.';
const REFUS_VIDE = 'Aucune modification : indiquez la période couverte, la date de la prestation, la référence du bon de commande, la catégorie d’opération, la date de la facture, l’échéance de paiement ou la location financée.';
const CLE_LOCATION = 'locationFinanceeId';
const REFUS_DATES = 'Les dates doivent être valides au format JJ-MM-AAAA.';
const REFUS_DATES_HORS_ECHEANCE = 'La date de la facture et l’échéance de paiement ne se modifient ici que sur le brouillon d’une facture d’échéance d’un contrat récurrent.';
const REFUS_DATE_OBLIGATOIRE_ECHEANCE = 'La période couverte, la date de la prestation, la date de la facture et l’échéance de paiement d’une facture d’échéance sont obligatoires.';
const REFUS_PERIODE_PAIRE = 'La période couverte se donne par ses deux bornes, début et fin, ou pas du tout.';

const refuser = (statut: number, message: string): never => { throw new FactureRattachementRefuse(statut, message); };
const lireJour = (valeur: unknown): string | null => dateIsoStricte(valeur)?.slice(0, 10) ?? null;
const jourOuNul = (valeur: Date | null) => (valeur ? dateSeuleEnJourCivil(valeur) : null);
const enDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`);

function valeurLisible(champ: Champ, valeur: string | null): string {
  if (valeur === null) return '—';
  if (estChampDate(champ)) return jourFr(valeur);
  if (champ === 'categorieOperation') return LIBELLES_CATEGORIE[valeur as CategorieOperation] ?? valeur;
  return valeur;
}

export function enregistrerRouteBrouillonFacture(app: Express): void {
  app.patch('/api/factures/:id/brouillon', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    const corps = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    // Location financée liée (lot K-6d-1 ; ./locationFinancee.ts) : clé à part, ni date ni texte ; brouillon hors affaire seulement.
    const avecLocation = Object.prototype.hasOwnProperty.call(corps, CLE_LOCATION);
    const cles = Object.keys(corps).filter((cle) => cle !== CLE_LOCATION);
    if (cles.some((cle) => !(CHAMPS as readonly string[]).includes(cle))) return res.status(400).json({ error: REFUS_CLES });
    if (!cles.length && !avecLocation) return res.status(400).json({ error: REFUS_VIDE });
    let locationDemandee: string | null = null;
    try {
      if (avecLocation) locationDemandee = lireLocationFinanceeId(corps[CLE_LOCATION]);
    } catch (error) {
      if (error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      throw error;
    }
    // Lecture de la demande : une date valide ou `null` (effacement, refusé ensuite sur une échéance) ; un texte ou `null`.
    const demande: Partial<Record<Champ, string | null>> = {};
    for (const cle of cles as Champ[]) {
      if (estChampDate(cle)) {
        if (corps[cle] === null) { demande[cle] = null; continue; }
        const jour = lireJour(corps[cle]);
        if (!jour) return res.status(400).json({ error: REFUS_DATES });
        demande[cle] = jour;
      } else {
        const lecture = cle === 'referenceAchat' ? lireReferenceAchat(corps[cle]) : lireCategorie(corps[cle]);
        if (!lecture.ok) return res.status(400).json({ error: lecture.erreur });
        demande[cle] = lecture.valeur;
      }
    }
    try {
      const resultat = await transactionVerifiee(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${paramId(req)} FOR UPDATE`;
        const facture = await tx.facture.findFirst({
          where: pieceVisible(paramId(req), req.user?.role),
          include: { echeancesFacturees: { select: { periodeDebut: true, periodeFin: true, dateFacturationPrevue: true, debut: true, fin: true } } },
        });
        if (!facture) return refuser(404, 'Facture introuvable.');
        if (facture.statut === STATUT_ABANDONNEE) return refuser(409, REFUS_PIECE_ABANDONNEE);
        if (facture.statut !== 'BROUILLON') return refuser(409, 'Seul un brouillon se modifie.');
        // Facture de l'engagement restant (lot K-3a-3a) : date de la facture, échéance de paiement, référence et catégorie
        // seulement ; la période et la date de la prestation suivent la résiliation (controlerDatesBrouillonEngagementRestant).
        const engagement = facture.origine === 'CONTRAT_RECURRENT' && facture.type === 'FACTURE' && facture.engagementRestant;
        const echeance = facture.origine === 'CONTRAT_RECURRENT' && !engagement;
        if (echeance && (facture.type !== 'FACTURE' || !facture.echeancesFacturees.length)) return refuser(409, 'Ce brouillon d’échéance n’a pas d’échéance facturée : il ne se modifie pas ici.');
        if (!echeance && !engagement && CHAMPS_DATES_ECHEANCE.some((champ) => champ in demande)) return refuser(400, REFUS_DATES_HORS_ECHEANCE);
        if (echeance && [...CHAMPS_DATES, ...CHAMPS_DATES_ECHEANCE].some((champ) => champ in demande && demande[champ] === null)) return refuser(400, REFUS_DATE_OBLIGATOIRE_ECHEANCE);
        const avant: Record<Champ, string | null> = {
          periodeDebut: jourOuNul(facture.periodeDebut), periodeFin: jourOuNul(facture.periodeFin), datePrestation: jourOuNul(facture.datePrestation),
          dateEmission: dateSeuleEnJourCivil(facture.dateEmission), dateEcheance: dateSeuleEnJourCivil(facture.dateEcheance),
          referenceAchat: facture.referenceAchat, categorieOperation: facture.categorieOperation,
        };
        const apres: Record<Champ, string | null> = { ...avant, ...demande };
        let avertissements: { code: string; message: string }[] = [];
        if (echeance) {
          avertissements = await controlerDatesBrouillonEcheance(tx, facture.echeancesFacturees, apres as DatesBrouillonEcheance);
        } else if (engagement) {
          await controlerDatesBrouillonEngagementRestant(tx, facture, Object.keys(demande), apres);
        } else {
          if ((apres.periodeDebut === null) !== (apres.periodeFin === null)) return refuser(400, REFUS_PERIODE_PAIRE);
          if (apres.periodeDebut !== null && apres.periodeFin !== null) {
            if (apres.periodeDebut > apres.periodeFin) return refuser(400, REFUS_PERIODE_INVERSEE);
            if (apres.datePrestation !== null && (apres.datePrestation < apres.periodeDebut || apres.datePrestation > apres.periodeFin)) {
              return refuser(400, refusDateHorsPeriode(apres.periodeDebut, apres.periodeFin));
            }
          }
        }
        const changes = CHAMPS.filter((champ) => apres[champ] !== avant[champ]);
        // Location de matériel en propre (lot K-6c ; R-K6-1) : ni B ni M sur une facture du contrat ; la proposition (lignes
        // PRESTATION) et S restent admises. Même garde en base (garder_categorie_location_materiel).
        if (changes.includes('categorieOperation') && facture.type === 'FACTURE' && facture.contratRecurrentId && categorieRefuseeLocationMateriel(apres.categorieOperation)
          && await tx.contratRecurrent.count({ where: { id: facture.contratRecurrentId, locationMateriel: true } })) return refuser(400, REFUS_CATEGORIE_LOCATION_MATERIEL);
        if (avecLocation && facture.origine !== 'HORS_AFFAIRE') return refuser(400, REFUS_LOCATION_HORS_AFFAIRE);
        const locationChange = avecLocation && locationDemandee !== facture.locationFinanceeId;
        if (!changes.length && !locationChange) return refuser(409, 'Le brouillon est inchangé.');
        if (locationChange && locationDemandee) await exigerLocationDuFinanceur(tx, locationDemandee, facture.clientId);
        await tx.facture.update({
          where: { id: facture.id },
          data: {
            ...Object.fromEntries(changes.map((champ) => {
              const valeur = apres[champ];
              return [champ, estChampDate(champ) && valeur !== null ? enDate(valeur) : valeur];
            })),
            ...(locationChange ? { locationFinanceeId: locationDemandee } : {}),
          },
        });
        const detail = [
          ...changes.map((champ) => `${LIBELLES[champ]} : ${valeurLisible(champ, avant[champ])} → ${valeurLisible(champ, apres[champ])}`),
          ...(locationChange ? [`Location financée : ${await locationLisible(tx, facture.locationFinanceeId)} → ${await locationLisible(tx, locationDemandee)}`] : []),
          ...avertissements.map((a) => `Avertissement : ${a.message}`),
        ].join(' ; ');
        await tx.journalFacture.create({ data: { factureId: facture.id, acteurId: req.user!.id, action: echeance || engagement ? 'MODIFICATION_BROUILLON_ECHEANCE' : 'MODIFICATION_BROUILLON', detail } });
        return { facture: await tx.facture.findUniqueOrThrow({ where: { id: facture.id }, include: factureInclude }), avertissements };
      });
      return res.json(decimalToNumber({ ...resultat.facture, avertissements: resultat.avertissements }));
    } catch (error) {
      if (error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Modification du brouillon impossible.' });
    }
  });
}
