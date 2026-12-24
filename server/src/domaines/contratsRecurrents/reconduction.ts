import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { ajouterJoursCivils, ajouterMoisUTC, dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { aujourdhuiSociete, texteSansControle, verrouillerContratRecurrent } from './metier';
import { dateEffetAuPlusTot } from './preavis';

// Information avant reconduction d'un contrat récurrent (lot K-3b-2 ; code de la consommation, art. L215-1 ; issue #995).
// Réponse de Nelson du 22-12-2026 à 21:00:33 UTC à la carte du choix 8, « Oui, liste et envoi noté ». Iris calcule, à la
// lecture et sans rien stocker, les dates de reconduction (depuis la date de début, choix 7), la date limite de
// non-reconduction et la fenêtre légale d'information ; il note l'envoi fait par la société, en ajout seul, et signale
// l'information manquante ou irrégulière. Avis de l'expert-comptable du 23-12-2026 sur K-3b-2 : une seule règle de préavis pour
// la résiliation et la date limite (A1, preavis.ts) ; borne « au plus tôt » de la fenêtre comptée prudemment (R-K3b2-2) ;
// seuls les envois datés dans la fenêtre valent information (R-K3b2-3) ; options incomplètes signalées (R-K3b2-4) ; client
// « Particulier » traité en consommateur, comme la résiliation (A5) ; textes T-A2, S1 à S4, alerte et T-A3. Mêmes droits que le
// registre (administration et assistante technique, en session). Lectures retenues et choix par défaut, à confirmer (corps de
// la PR) : reconductions suivies (la dernière atteinte, jusqu'à la suivante, et les prochaines dont la fenêtre est ouverte ou la
// première à venir), aucune entrée au journal du contrat (la table, en ajout seul, est la trace, comme les transmissions de
// K-2d), date d'envoi au plus tôt la date de début du contrat ou l'ouverture de la fenêtre, référence facultative.

export const CANAUX_INFORMATION_RECONDUCTION = ['LETTRE_NOMINATIVE', 'COURRIEL_DEDIE'] as const;
export type CanalInformationReconduction = typeof CANAUX_INFORMATION_RECONDUCTION[number];
export const CODE_AVERTISSEMENT_A_CONFIRMER = 'AVERTISSEMENT_A_CONFIRMER';

export const REFUS_INTROUVABLE = 'Contrat récurrent introuvable.';
export const REFUS_TERMINAL = 'Un contrat récurrent terminé ou annulé ne se modifie plus.';
export const REFUS_NON_CONCERNE = 'L’information avant reconduction (code de la consommation, art. L215-1) ne vaut que pour un contrat actif à reconduction tacite d’un client consommateur ou non-professionnel.';
export const REFUS_CANAL = 'Choisissez le canal de l’envoi : lettre nominative dédiée ou courrier électronique dédié.';
export const REFUS_DATE_ENVOI = 'La date de l’envoi doit être valide au format JJ-MM-AAAA.';
export const REFUS_DATE_RECONDUCTION = 'Indiquez la date de la reconduction visée par l’envoi (JJ-MM-AAAA).';
export const REFUS_REFERENCE = 'La référence de l’envoi compte de 3 à 100 caractères, sans caractère de contrôle (ou laissez-la vide).';
export const REFUS_MOTIF_ANNULATION = 'Indiquez le motif de l’annulation de l’envoi (3 à 500 caractères, sans caractère de contrôle).';
export const REFUS_ENVOI_INTROUVABLE = 'Envoi introuvable.';
export const REFUS_ENVOI_DEJA_ANNULE = 'Cet envoi est déjà annulé.';
export const REFUS_CONFIRMATION_INVALIDE = 'Confirmation de l’avertissement invalide : rouvrez le formulaire.';
export const ALERTE_PREAVIS_NON_RENSEIGNE = 'Préavis non renseigné : la date limite de non-reconduction et la fenêtre d’information ne peuvent pas être calculées. Renseignez les options du contrat.';
export const ALERTE_DUREE_RECONDUCTION_NON_RENSEIGNEE = 'Durée de reconduction non renseignée : les reconductions suivantes ne peuvent pas être calculées. Renseignez les options du contrat.';

const jourFr = (jour: string) => jour.split('-').reverse().join('-');
const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
const ajouterMois = (j: string, mois: number) => ajouterMoisUTC(enDate(j), mois).toISOString().slice(0, 10);
const ANNEE_MAX = 9000;

// Contrat concerné (N-K3-3 : jamais de courrier L215-1 à un client professionnel) : actif, à reconduction tacite, avec
// engagement, client consommateur ou non-professionnel (régime « Oui », ou client particulier, A5 ; même règle que la
// résiliation de #1000).
export type ContratPourReconduction = {
  statut: string; dateDebut: Date | string; dureeEngagementMois: number | null; reconductionTacite: boolean | null;
  dureeReconductionMois: number | null; preavisMois: number | null; regimeConsommateur: boolean | null;
  resiliationEffetLe: Date | string | null; client: { typeClient: string | null };
};
export const consommateur = (c: Pick<ContratPourReconduction, 'regimeConsommateur' | 'client'>) =>
  c.regimeConsommateur === true || c.client.typeClient === 'PARTICULIER';
export const contratConcerne = (c: ContratPourReconduction) =>
  c.statut === 'ACTIF' && c.reconductionTacite === true && Boolean(c.dureeEngagementMois) && consommateur(c);

// Date de la k-ième reconduction (k ≥ 1), toujours depuis la date de début (E1c : sans enchaîner des dates plafonnées) ; null
// sans durée de reconduction pour k ≥ 2, ou au-delà du calendrier.
export function dateReconduction(dateDebut: string, engagementMois: number, dureeReconductionMois: number | null, k: number): string | null {
  if (k > 1 && !dureeReconductionMois) return null;
  const date = ajouterMois(dateDebut, engagementMois + (k - 1) * (dureeReconductionMois ?? 0));
  return Number(date.slice(0, 4)) > ANNEE_MAX ? null : date;
}

// Date limite de non-reconduction (A1) : dernier jour de réception d'une résiliation ordinaire dont la date d'effet au plus tôt
// (preavis.ts) tombe au plus tard la veille de la reconduction ; sans préavis, la veille de la reconduction (E1d).
export function dateLimiteNonReconduction(reconduction: string, preavisMois: number): string {
  const veille = ajouterJoursCivils(reconduction, -1);
  if (preavisMois === 0) return veille;
  let jour = ajouterMois(reconduction, -preavisMois);
  while (dateEffetAuPlusTot(jour, 'ORDINAIRE', preavisMois) > veille) jour = ajouterJoursCivils(jour, -1);
  while (dateEffetAuPlusTot(ajouterJoursCivils(jour, 1), 'ORDINAIRE', preavisMois) <= veille) jour = ajouterJoursCivils(jour, 1);
  return jour;
}

// Fenêtre légale d'information : « au plus tôt trois mois et au plus tard un mois avant » la date limite (L215-1, al. 1). Borne
// « au plus tôt » : premier jour dont la date trois mois plus tard atteint la date limite (R-K3b2-2) ; borne « au plus tard » :
// même quantième un mois avant, ou le dernier jour du mois s'il n'existe pas (la plus prudente, R-K3b2-2).
export function fenetreInformation(dateLimite: string): { debut: string; fin: string } {
  let debut = ajouterMois(dateLimite, -3);
  while (ajouterMois(debut, 3) < dateLimite) debut = ajouterJoursCivils(debut, 1);
  while (ajouterMois(ajouterJoursCivils(debut, -1), 3) >= dateLimite) debut = ajouterJoursCivils(debut, -1);
  return { debut, fin: ajouterMois(dateLimite, -1) };
}

export type ReconductionSuivie = { dateReconduction: string; dateLimite: string; fenetreDebut: string; fenetreFin: string };
const suivie = (dateReconduction: string, preavisMois: number): ReconductionSuivie => {
  const dateLimite = dateLimiteNonReconduction(dateReconduction, preavisMois);
  const { debut, fin } = fenetreInformation(dateLimite);
  return { dateReconduction, dateLimite, fenetreDebut: debut, fenetreFin: fin };
};

// Reconductions suivies d'un contrat concerné, de la plus ancienne à la plus récente : la dernière atteinte (son alerte vaut
// jusqu'à la suivante), puis chaque reconduction à venir dont la fenêtre est ouverte (préavis long : N-K3b2-3), et toujours la
// première à venir. Aucune après la date d'effet d'une résiliation notée qui la précède. Options incomplètes : alerte (R-K3b2-4).
export function reconductionsSuivies(c: ContratPourReconduction, aujourdhui: string): { reconductions: ReconductionSuivie[]; alerteOptions: string | null } {
  if (!contratConcerne(c)) return { reconductions: [], alerteOptions: null };
  if (c.preavisMois === null || c.preavisMois === undefined) return { reconductions: [], alerteOptions: ALERTE_PREAVIS_NON_RENSEIGNE };
  const debut = dateSeuleEnJourCivil(c.dateDebut);
  const effet = c.resiliationEffetLe ? dateSeuleEnJourCivil(c.resiliationEffetLe) : null;
  const reconductions: ReconductionSuivie[] = [];
  let derniereAtteinte: ReconductionSuivie | null = null;
  let premiereAVenir = true;
  let alerteOptions: string | null = null;
  for (let k = 1; k <= 1200; k += 1) {
    const date = dateReconduction(debut, c.dureeEngagementMois!, c.dureeReconductionMois, k);
    if (!date) {
      // Sans durée de reconduction, la reconduction à venir ne se calcule pas : alerte (R-K3b2-4).
      if (k > 1 && !c.dureeReconductionMois && premiereAVenir) alerteOptions = ALERTE_DUREE_RECONDUCTION_NON_RENSEIGNEE;
      break;
    }
    if (effet && effet < date) break;
    const r = suivie(date, c.preavisMois);
    if (date <= aujourdhui) { derniereAtteinte = r; continue; }
    if (premiereAVenir || r.fenetreDebut <= aujourdhui) { reconductions.push(r); premiereAVenir = false; continue; }
    break;
  }
  return { reconductions: derniereAtteinte ? [derniereAtteinte, ...reconductions] : reconductions, alerteOptions };
}

export type EnvoiPourStatut = { dateReconduction: string; dateEnvoi: string; dateLimite: string; annule: boolean };
export type StatutReconduction = {
  code: 'A_INFORMER' | 'INFORME' | 'TARDIVE' | 'NON_INFORME'; libelle: string; fenetreOuverte: boolean; alerte: string | null;
};

export const alerteInformation = (dateReconduction: string) =>
  `Aucune information conforme n’est notée pour la reconduction du ${jourFr(dateReconduction)} : le client peut mettre fin gratuitement au contrat, à tout moment à compter de cette date (code de la consommation, art. L215-1, al. 2).`;

// Statut d'une reconduction suivie (S1 à S4 de l'avis) : seuls les envois non annulés datés dans la fenêtre valent information
// (R-K3b2-3), et seulement si la date limite qu'ils annoncent (copiée à l'envoi) est celle en vigueur : après un changement du
// préavis, un envoi qui annonçait une autre date limite est à renouveler (R-1006-1 de l'avis de l'expert-comptable sur la PR
// #1006, option (a)). Un envoi tardif ou l'absence d'envoi après la fin de la fenêtre donnent l'alerte.
export function statutReconduction(r: ReconductionSuivie, envois: EnvoiPourStatut[], aujourdhui: string): StatutReconduction {
  const valables = envois.filter((e) => !e.annule && e.dateReconduction === r.dateReconduction).sort((a, b) => a.dateEnvoi.localeCompare(b.dateEnvoi));
  const fenetreOuverte = aujourdhui >= r.fenetreDebut && aujourdhui <= r.fenetreFin;
  const dansFenetre = (d: string) => d >= r.fenetreDebut && d <= r.fenetreFin;
  const conforme = valables.find((e) => dansFenetre(e.dateEnvoi) && e.dateLimite === r.dateLimite);
  if (conforme) return { code: 'INFORME', libelle: `Informé le ${jourFr(conforme.dateEnvoi)}`, fenetreOuverte, alerte: null };
  const tardif = valables.find((e) => e.dateEnvoi > r.fenetreFin);
  if (tardif) {
    return {
      code: 'TARDIVE', fenetreOuverte, alerte: alerteInformation(r.dateReconduction),
      libelle: `Information tardive (envoi du ${jourFr(tardif.dateEnvoi)}) : le client peut mettre fin gratuitement au contrat, à tout moment à compter du ${jourFr(r.dateReconduction)}`,
    };
  }
  const autreLimite = valables.find((e) => dansFenetre(e.dateEnvoi) && e.dateLimite !== r.dateLimite);
  const mentionAutreLimite = autreLimite
    ? ` (envoi du ${jourFr(autreLimite.dateEnvoi)} : date limite annoncée le ${jourFr(autreLimite.dateLimite)}, différente de la date limite en vigueur : à renouveler)`
    : '';
  if (aujourdhui > r.fenetreFin) {
    return {
      code: 'NON_INFORME', fenetreOuverte, alerte: alerteInformation(r.dateReconduction),
      libelle: `Aucune information conforme notée (délai passé le ${jourFr(r.fenetreFin)})${mentionAutreLimite}`,
    };
  }
  const prematuree = valables.find((e) => e.dateEnvoi < r.fenetreDebut);
  return {
    code: 'A_INFORMER', fenetreOuverte, alerte: null,
    libelle: `À informer entre le ${jourFr(r.fenetreDebut)} et le ${jourFr(r.fenetreFin)}${prematuree ? ` (envoi du ${jourFr(prematuree.dateEnvoi)} prématuré : à renouveler)` : ''}${mentionAutreLimite}`,
  };
}

// Avertissement d'un envoi daté hors de la fenêtre (textes T-A2 de l'avis ; envoi noté tel qu'il a eu lieu, après confirmation).
export function avertissementEnvoi(r: ReconductionSuivie, dateEnvoi: string, aujourdhui: string): string | null {
  const limite = jourFr(r.dateLimite);
  const reconduction = jourFr(r.dateReconduction);
  const effet = `Le client peut mettre fin gratuitement au contrat, à tout moment à compter du ${reconduction}, date de sa reconduction (même article, al. 2).`;
  if (dateEnvoi < r.fenetreDebut) {
    return aujourdhui <= r.fenetreFin
      ? `L’information est prématurée : elle doit être adressée au plus tôt le ${jourFr(r.fenetreDebut)}, trois mois avant la date limite de non-reconduction du ${limite} (code de la consommation, art. L215-1). Envoyez une nouvelle information entre le ${jourFr(r.fenetreDebut)} et le ${jourFr(r.fenetreFin)}. Confirmez pour noter cet envoi tel qu’il a eu lieu.`
      : `L’information est prématurée : elle devait être adressée entre le ${jourFr(r.fenetreDebut)} et le ${jourFr(r.fenetreFin)}, de trois mois à un mois avant la date limite de non-reconduction du ${limite} (code de la consommation, art. L215-1). ${effet} Confirmez pour noter cet envoi tel qu’il a eu lieu.`;
  }
  if (dateEnvoi <= r.fenetreFin) return null;
  if (dateEnvoi <= r.dateLimite) {
    return `L’information est tardive : elle devait être adressée au plus tard le ${jourFr(r.fenetreFin)}, un mois avant la date limite de non-reconduction du ${limite} (code de la consommation, art. L215-1). ${effet} Confirmez pour noter cet envoi tel qu’il a eu lieu.`;
  }
  return `L’information est tardive : elle est adressée après la date limite de non-reconduction du ${limite}, alors qu’elle devait l’être au plus tard le ${jourFr(r.fenetreFin)} (code de la consommation, art. L215-1). ${effet} Confirmez pour noter cet envoi tel qu’il a eu lieu.`;
}

// Avertissements d'une résiliation (N-K3b2-1, texte T-N1) : résiliation ordinaire d'un client consommateur reçue après une
// reconduction sans envoi conforme noté ; à l'inverse, défaut d'information noté alors qu'un envoi conforme existe.
export function avertissementResiliationInformation(c: ContratPourReconduction, nature: string, dateDemande: string, envois: EnvoiPourStatut[]): string | null {
  if (nature !== 'ORDINAIRE' && nature !== 'DEFAUT_INFORMATION') return null;
  if (!contratConcerne(c) || c.preavisMois === null || c.preavisMois === undefined) return null;
  const { reconductions } = reconductionsSuivies({ ...c, resiliationEffetLe: null }, dateDemande);
  const atteinte = reconductions.filter((r) => r.dateReconduction <= dateDemande).pop();
  if (!atteinte) return null;
  const informe = statutReconduction(atteinte, envois, dateDemande).code === 'INFORME';
  if (nature === 'ORDINAIRE' && !informe) {
    return `Aucune information conforme n’est notée avant la reconduction du ${jourFr(atteinte.dateReconduction)} : le client peut mettre fin gratuitement au contrat, à tout moment à compter de cette date (code de la consommation, art. L215-1, al. 2). S’il l’invoque, notez le motif « défaut d’information », sans préavis.`;
  }
  if (nature === 'DEFAUT_INFORMATION' && informe) {
    return `Un envoi conforme de l’information est noté pour la reconduction du ${jourFr(atteinte.dateReconduction)} : vérifiez que le défaut d’information invoqué par le client est fondé.`;
  }
  return null;
}

class Refus extends Error {
  statut: number;
  constructor(statut: number, message: string) { super(message); this.statut = statut; }
}
class AvertissementNonConfirme extends Error {
  avertissement: string;
  constructor(avertissement: string) { super(avertissement); this.avertissement = avertissement; }
}
const refuser = (statut: number, message: string): never => { throw new Refus(statut, message); };

const CONTRAT_LU = {
  id: true, libelle: true, statut: true, dateDebut: true, dureeEngagementMois: true, reconductionTacite: true, dureeReconductionMois: true,
  preavisMois: true, regimeConsommateur: true, resiliationEffetLe: true, client: { select: { id: true, raisonSociale: true, typeClient: true } },
} as const;
const ENVOI_LU = {
  id: true, dateReconduction: true, dateLimite: true, fenetreDebut: true, fenetreFin: true, dateEnvoi: true, canal: true, reference: true,
  avertissement: true, auteurNom: true, createdAt: true, motifAnnulation: true, annuleeLe: true, annuleeParNom: true,
} as const;
type EnvoiLu = Prisma.InformationReconductionGetPayload<{ select: typeof ENVOI_LU }>;
const jour = (d: Date) => dateSeuleEnJourCivil(d);

// Forme exposée : dates en AAAA-MM-JJ ; ni l'identifiant de l'auteur ni celui de l'auteur de l'annulation.
function exposerEnvoi(e: EnvoiLu) {
  return {
    id: e.id, dateReconduction: jour(e.dateReconduction), dateLimite: jour(e.dateLimite), fenetreDebut: jour(e.fenetreDebut),
    fenetreFin: jour(e.fenetreFin), dateEnvoi: jour(e.dateEnvoi), canal: e.canal, reference: e.reference, avertissement: e.avertissement,
    auteurNom: e.auteurNom, createdAt: e.createdAt,
    annulation: e.motifAnnulation ? { motif: e.motifAnnulation, le: e.annuleeLe, parNom: e.annuleeParNom } : null,
  };
}
const pourStatut = (e: EnvoiLu): EnvoiPourStatut => ({
  dateReconduction: jour(e.dateReconduction), dateEnvoi: jour(e.dateEnvoi), dateLimite: jour(e.dateLimite), annule: Boolean(e.motifAnnulation),
});

type ContratLu = Prisma.ContratRecurrentGetPayload<{ select: typeof CONTRAT_LU }>;
function calendrier(contrat: ContratLu, envois: EnvoiLu[], aujourdhui: string) {
  const concerne = contratConcerne(contrat);
  const { reconductions, alerteOptions } = reconductionsSuivies(contrat, aujourdhui);
  const statuts = envois.map(pourStatut);
  return {
    concerne, alerteOptions,
    reconductions: reconductions.map((r) => ({ ...r, ...statutReconduction(r, statuts, aujourdhui) })),
  };
}

// Nom de l'auteur copié, comme une transmission (factures/transmissions.ts) : son nom, à défaut son adresse, à défaut son identifiant.
export async function nomAuteur(tx: Prisma.TransactionClient, auteur: { id: string; name: string }) {
  if (auteur.name.trim()) return auteur.name.trim();
  const compte = await tx.user.findUnique({ where: { id: auteur.id }, select: { email: true } });
  return compte?.email || auteur.id;
}

export function enregistrerRoutesReconduction(app: Express): void {
  // Contrats à informer et alertes, tous contrats concernés : fenêtre ouverte sans envoi conforme (« à informer »), information
  // manquante ou tardive (alerte), options incomplètes (alerte). Déclarée avant les routes /:id.
  app.get('/api/contrats-recurrents/reconductions', requireAuth, requireGestionContratsRecurrents, async (_req, res) => {
    try {
      const lu = await transactionVerifiee(async (tx) => {
        const aujourdhui = await aujourdhuiSociete(tx);
        const contrats = await tx.contratRecurrent.findMany({
          where: { statut: 'ACTIF', reconductionTacite: true, dureeEngagementMois: { not: null }, OR: [{ regimeConsommateur: true }, { client: { typeClient: 'PARTICULIER' } }] },
          select: { ...CONTRAT_LU, informationsReconduction: { select: ENVOI_LU } }, orderBy: [{ dateDebut: 'asc' }, { id: 'asc' }],
        });
        const aInformer: unknown[] = [];
        const alertes: unknown[] = [];
        for (const { informationsReconduction, ...contrat } of contrats) {
          const cal = calendrier(contrat, informationsReconduction, aujourdhui);
          const resume = { contratId: contrat.id, libelle: contrat.libelle, client: { id: contrat.client.id, raisonSociale: contrat.client.raisonSociale } };
          if (cal.alerteOptions) alertes.push({ ...resume, dateReconduction: null, message: cal.alerteOptions });
          for (const r of cal.reconductions) {
            // Le libellé du contrat nomme la ligne (comme l'alerte) ; celui du statut va dans `statut`.
            if (r.code === 'A_INFORMER' && r.fenetreOuverte) aInformer.push({ ...r, ...resume, statut: r.libelle });
            if (r.alerte) alertes.push({ ...resume, dateReconduction: r.dateReconduction, message: r.alerte, statut: r.libelle });
          }
        }
        return { aujourdhui, aInformer, alertes };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json(lu);
    } catch {
      return res.status(500).json({ error: 'Lecture des reconductions à informer impossible.' });
    }
  });

  // Calendrier de l'information d'un contrat et ses envois notés (annulés compris, du plus récent au plus ancien).
  app.get('/api/contrats-recurrents/:id/reconduction', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const lu = await transactionVerifiee(async (tx) => {
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: CONTRAT_LU });
        if (!contrat) return refuser(404, REFUS_INTROUVABLE);
        const envois = await tx.informationReconduction.findMany({ where: { contratRecurrentId: contrat.id }, select: ENVOI_LU, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
        const aujourdhui = await aujourdhuiSociete(tx);
        return { aujourdhui, ...calendrier(contrat, envois, aujourdhui), envois: envois.map(exposerEnvoi) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json(lu);
    } catch (error) {
      if (error instanceof Refus) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Lecture de l’information avant reconduction impossible.' });
    }
  });

  // Envoi noté : { dateReconduction, dateEnvoi (JJ-MM-AAAA ou AAAA-MM-JJ), canal, reference?, avertissementConfirme? }. Un envoi
  // hors de la fenêtre se note tel qu'il a eu lieu, après confirmation de l'avertissement par son texte exact (comme K-2d).
  app.post('/api/contrats-recurrents/:id/reconduction/envois', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    const corps = (req.body ?? {}) as Record<string, unknown>;
    const canal = typeof corps.canal === 'string' && (CANAUX_INFORMATION_RECONDUCTION as readonly string[]).includes(corps.canal) ? corps.canal as CanalInformationReconduction : null;
    if (!canal) return res.status(400).json({ error: REFUS_CANAL });
    const dateEnvoi = dateIsoStricte(corps.dateEnvoi)?.slice(0, 10);
    if (!dateEnvoi) return res.status(400).json({ error: REFUS_DATE_ENVOI });
    const dateVisee = dateIsoStricte(corps.dateReconduction)?.slice(0, 10);
    if (!dateVisee) return res.status(400).json({ error: REFUS_DATE_RECONDUCTION });
    let reference: string | null = null;
    if (corps.reference !== undefined && corps.reference !== null && corps.reference !== '') {
      reference = texteSansControle(corps.reference, 3, 100);
      if (!reference) return res.status(400).json({ error: REFUS_REFERENCE });
    }
    const confirme = corps.avertissementConfirme;
    if (confirme !== undefined && (typeof confirme !== 'string' || confirme.length > 2000)) return res.status(400).json({ error: REFUS_CONFIRMATION_INVALIDE });
    try {
      const cree = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: CONTRAT_LU });
        if (!contrat) return refuser(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refuser(409, REFUS_TERMINAL);
        if (!contratConcerne(contrat)) return refuser(409, REFUS_NON_CONCERNE);
        const aujourdhui = await aujourdhuiSociete(tx);
        const { reconductions, alerteOptions } = reconductionsSuivies(contrat, aujourdhui);
        if (alerteOptions && reconductions.length === 0) return refuser(409, alerteOptions);
        const r = reconductions.find((x) => x.dateReconduction === dateVisee);
        if (!r) {
          const admises = reconductions.map((x) => jourFr(x.dateReconduction)).join(', ');
          return refuser(400, `Cette date n’est pas une reconduction suivie du contrat${admises ? ` : choisissez ${reconductions.length > 1 ? 'parmi ' : ''}${admises}` : ''}.`);
        }
        if (dateEnvoi > aujourdhui) return refuser(400, `L’envoi ne peut pas être daté après aujourd’hui, le ${jourFr(aujourdhui)}.`);
        const debut = dateSeuleEnJourCivil(contrat.dateDebut);
        const auPlusTot = debut < r.fenetreDebut ? debut : r.fenetreDebut;
        if (dateEnvoi < auPlusTot) return refuser(400, `L’envoi ne peut pas précéder le ${jourFr(auPlusTot)} (date de début du contrat ou ouverture de la fenêtre d’information).`);
        // Avis de l'expert-comptable du 23-12-2026, section 5 : aucun avertissement T-A2 quand un envoi conforme non annulé existe
        // déjà pour la même reconduction (un rappel ne fait pas dire au texte que le client peut résilier gratuitement).
        const notes = await tx.informationReconduction.findMany({ where: { contratRecurrentId: contrat.id }, select: ENVOI_LU });
        const dejaInforme = statutReconduction(r, notes.map(pourStatut), aujourdhui).code === 'INFORME';
        const avertissement = dejaInforme ? null : avertissementEnvoi(r, dateEnvoi, aujourdhui);
        if (avertissement && confirme !== avertissement) throw new AvertissementNonConfirme(avertissement);
        const envoi = await tx.informationReconduction.create({
          data: {
            contratRecurrentId: contrat.id, dateReconduction: enDate(r.dateReconduction), dateLimite: enDate(r.dateLimite), fenetreDebut: enDate(r.fenetreDebut),
            fenetreFin: enDate(r.fenetreFin), dateEnvoi: enDate(dateEnvoi), canal, reference, avertissement, auteurId: req.user!.id, auteurNom: await nomAuteur(tx, req.user!),
          },
          select: ENVOI_LU,
        });
        return exposerEnvoi(envoi);
      });
      return res.status(201).json(cree);
    } catch (error) {
      if (error instanceof AvertissementNonConfirme) return res.status(409).json({ error: error.message, code: CODE_AVERTISSEMENT_A_CONFIRMER, avertissement: error.avertissement });
      if (error instanceof Refus) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Enregistrement de l’envoi de l’information impossible.' });
    }
  });

  // Annulation motivée d'un envoi noté par erreur : { motif } ; l'envoi reste, marqué annulé, avec son motif. Contrat actif seulement.
  app.post('/api/contrats-recurrents/:id/reconduction/envois/:envoiId/annulation', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    const motif = texteSansControle((req.body ?? {}).motif, 3, 500);
    if (!motif) return res.status(400).json({ error: REFUS_MOTIF_ANNULATION });
    const envoiId = String(req.params.envoiId);
    try {
      const annule = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: { id: true, statut: true } });
        if (!contrat) return refuser(404, REFUS_INTROUVABLE);
        // Comme la saisie : contrat actif seulement (choix par défaut, le plus restrictif, à confirmer ; règle 5).
        if (contrat.statut !== 'ACTIF') return refuser(409, REFUS_TERMINAL);
        await tx.$queryRaw`SELECT 1 FROM "InformationReconduction" WHERE "id" = ${envoiId} AND "contratRecurrentId" = ${contrat.id} FOR UPDATE`;
        const existant = await tx.informationReconduction.findFirst({ where: { id: envoiId, contratRecurrentId: contrat.id }, select: { id: true, motifAnnulation: true } });
        if (!existant) return refuser(404, REFUS_ENVOI_INTROUVABLE);
        if (existant.motifAnnulation) return refuser(409, REFUS_ENVOI_DEJA_ANNULE);
        const maj = await tx.informationReconduction.update({
          where: { id: existant.id },
          data: { motifAnnulation: motif, annuleeLe: new Date(), annuleeParId: req.user!.id, annuleeParNom: await nomAuteur(tx, req.user!) },
          select: ENVOI_LU,
        });
        return exposerEnvoi(maj);
      });
      return res.json(annule);
    } catch (error) {
      if (error instanceof Refus) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Annulation de l’envoi de l’information impossible.' });
    }
  });
}

// Envois d'un contrat, pour l'avertissement d'une résiliation (resiliation.ts).
export async function envoisPourStatut(tx: Prisma.TransactionClient, contratId: string): Promise<EnvoiPourStatut[]> {
  const envois = await tx.informationReconduction.findMany({ where: { contratRecurrentId: contratId }, select: ENVOI_LU });
  return envois.map(pourStatut);
}
