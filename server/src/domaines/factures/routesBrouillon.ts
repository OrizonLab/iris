import type { Express } from 'express';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { decimalToNumber } from '../../commun/montants';
import { jourFr } from '../contratsRecurrents/facturationCalcul';
import { type DatesBrouillonEcheance, REFUS_PERIODE_INVERSEE, controlerDatesBrouillonEcheance, refusDateHorsPeriode } from '../contratsRecurrents/facturation';
import { FactureRattachementRefuse, factureInclude } from './metier';
import { pieceVisible } from './droits';
import {
  type CategorieOperation, LIBELLES_CATEGORIE, REFUS_CATEGORIE_DEDUITE, REFUS_CATEGORIE_SANS_LIGNE, categorieDeduite, lireCategorie, lireReferenceAchat,
} from './enTete';

// En-tête du brouillon d'une facture (PATCH /api/factures/:id/brouillon ; K-1b-1 pour la facture d'échéance, ouverte à toute
// origine par FE-2c-1, cadrage FE-2c, § 2.1 à 2.3 ; route déplacée de contratsRecurrents/facturation.ts, qui garde les
// contrôles propres à l'échéance, MC-4, choix par défaut, à confirmer). Droits inchangés : requireGestionFactures, brouillon
// dans le périmètre du lecteur (pieceVisible, 404 sinon), brouillon seulement (409), sous le verrou de la facture, que
// l'émission prend aussi. Les montants, les lignes, l'origine et le client ne s'y modifient pas.
// - Toute origine : période couverte (les deux bornes), date de la prestation, référence du bon de commande (BT-13) et
//   catégorie d'opération (BT-23, seulement pour des natures de lignes mêlées, Q9 A et MC-2 ; 409 sinon). `null` efface la
//   référence et la catégorie ; hors échéance, il efface aussi une date. Les dates se jugent sur l'état obtenu.
// - Brouillon d'échéance : date de la facture et échéance de paiement en plus, toutes les dates obligatoires, contrôles,
//   avertissements et action du journal de K-1b inchangés (MODIFICATION_BROUILLON_ECHEANCE).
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
const REFUS_CLES = 'Seules la période couverte, la date de la prestation, la référence du bon de commande, la catégorie d’opération, la date de la facture et l’échéance de paiement d’un brouillon se modifient ici.';
const REFUS_VIDE = 'Aucune modification : indiquez la période couverte, la date de la prestation, la référence du bon de commande, la catégorie d’opération, la date de la facture ou l’échéance de paiement.';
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
    const cles = Object.keys(corps);
    if (cles.some((cle) => !(CHAMPS as readonly string[]).includes(cle))) return res.status(400).json({ error: REFUS_CLES });
    if (!cles.length) return res.status(400).json({ error: REFUS_VIDE });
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
          include: {
            echeancesFacturees: { select: { periodeDebut: true, periodeFin: true, dateFacturationPrevue: true, fin: true } },
            lignes: { select: { nature: true } },
          },
        });
        if (!facture) return refuser(404, 'Facture introuvable.');
        if (facture.statut !== 'BROUILLON') return refuser(409, 'Seul un brouillon se modifie.');
        const echeance = facture.origine === 'CONTRAT_RECURRENT';
        if (echeance && (facture.type !== 'FACTURE' || !facture.echeancesFacturees.length)) return refuser(409, 'Ce brouillon d’échéance n’a pas d’échéance facturée : il ne se modifie pas ici.');
        if (!echeance && CHAMPS_DATES_ECHEANCE.some((champ) => champ in demande)) return refuser(400, REFUS_DATES_HORS_ECHEANCE);
        if (echeance && [...CHAMPS_DATES, ...CHAMPS_DATES_ECHEANCE].some((champ) => champ in demande && demande[champ] === null)) return refuser(400, REFUS_DATE_OBLIGATOIRE_ECHEANCE);
        // Catégorie : un choix (B, S ou M) seulement sur des natures de lignes mêlées ; `null` l'efface toujours.
        if (demande.categorieOperation) {
          const natures = facture.lignes.map((ligne) => ligne.nature);
          if (!natures.length) return refuser(409, REFUS_CATEGORIE_SANS_LIGNE);
          const deduite = categorieDeduite(natures);
          if (deduite) return refuser(409, REFUS_CATEGORIE_DEDUITE(deduite));
        }
        const avant: Record<Champ, string | null> = {
          periodeDebut: jourOuNul(facture.periodeDebut), periodeFin: jourOuNul(facture.periodeFin), datePrestation: jourOuNul(facture.datePrestation),
          dateEmission: dateSeuleEnJourCivil(facture.dateEmission), dateEcheance: dateSeuleEnJourCivil(facture.dateEcheance),
          referenceAchat: facture.referenceAchat, categorieOperation: facture.categorieOperation,
        };
        const apres: Record<Champ, string | null> = { ...avant, ...demande };
        let avertissements: { code: string; message: string }[] = [];
        if (echeance) {
          avertissements = await controlerDatesBrouillonEcheance(tx, facture.echeancesFacturees, apres as DatesBrouillonEcheance);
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
        if (!changes.length) return refuser(409, 'Le brouillon est inchangé.');
        await tx.facture.update({
          where: { id: facture.id },
          data: Object.fromEntries(changes.map((champ) => {
            const valeur = apres[champ];
            return [champ, estChampDate(champ) && valeur !== null ? enDate(valeur) : valeur];
          })),
        });
        const detail = [
          ...changes.map((champ) => `${LIBELLES[champ]} : ${valeurLisible(champ, avant[champ])} → ${valeurLisible(champ, apres[champ])}`),
          ...avertissements.map((a) => `Avertissement : ${a.message}`),
        ].join(' ; ');
        await tx.journalFacture.create({ data: { factureId: facture.id, acteurId: req.user!.id, action: echeance ? 'MODIFICATION_BROUILLON_ECHEANCE' : 'MODIFICATION_BROUILLON', detail } });
        return { facture: await tx.facture.findUniqueOrThrow({ where: { id: facture.id }, include: factureInclude }), avertissements };
      });
      return res.json(decimalToNumber({ ...resultat.facture, avertissements: resultat.avertissements }));
    } catch (error) {
      if (error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Modification du brouillon impossible.' });
    }
  });
}
