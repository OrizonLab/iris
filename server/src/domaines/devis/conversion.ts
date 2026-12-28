import type express from 'express';
import { transactionVerifiee } from '../../db';
import { coutPrevuSuitRentabilite, gereLesChantiersEnCours, gereLesContrats, gereLesContratsRecurrents } from '../../droits/roles';
import { voitPrixAchatDevis } from '../../droits/visibilite';
import type { AuthRequest } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { paramId } from '../../http/requete';
import { FUSEAU_HORAIRE_PAR_DEFAUT, anneeEntreprise, aujourdHuiEntreprise, dateIsoStricte } from '../../commun/dates';
import { decimalToNumber } from '../../commun/montants';
import { getParametres } from '../parametres/metier';
import { getCompanySettings } from '../administration/metier';
import { sanitizeTypes, refusTitulaire, refusCommercial } from '../chantiers/metier';
import { voitRentabilite } from '../chantiers/droits';
import { SaisieInterventionInvalide, creerInterventionNumerotee, estEncadrementCoutIntervention, exposerIntervention, lireDetailsIntervention } from '../interventions/metier';
import { SaisieContratInvalide, creerContratMaintenance, lireSaisieContrat } from '../contrats/metier';
import { SaisieContratRecurrentInvalide } from '../contratsRecurrents/metier';
import {
  DevisSaisieError, DevisConflitError, DevisIntrouvableError, verrouillerDevis, heuresPrevuesLignes, PLAFOND_HEURES_PREVUES, budgetsConversionDevis,
  refusClientDesactive, clientDuDevisActif, abonnementDevisInclude,
} from './metier';
import { chantierPourInterventionDuDevis, rattacherInterventionDuDevis } from './rattachement';
import { devisErreur } from './erreurs';
import { exigerDevisDuCommercial } from './commercial';
import { CHAMPS_SIGNES_ABONNEMENT, REFUS_CHAMPS_SIGNES_ABONNEMENT, creerAbonnementDuDevis } from './conversionAbonnement';

// Conversion d'un devis (POST /api/devis/:id/convertir et /api/v1/devis/:id/convertir), sortie de ./routes.ts sans
// changement de comportement (règle permanente 2 : fichiers de taille raisonnable), avant d'y ajouter l'abonnement (K-5a-2).
//
// Une conversion ne démarre qu'après acceptation. Elle ouvre le chantier de l'affaire, ou, depuis
// le lot pilote 4 (décision A7), crée son intervention SAV ou son contrat de maintenance, sans
// ressaisie du client ni de l'objet. La facture reste créée depuis l'écran Factures.
//
// Depuis le lot 4 suite (décisions de Nelson des 22 et 23-10-2026 : « je permet que les devis
// creer 2 choses », « Si chantier + intervention egalement »), une affaire se convertit au plus
// deux fois, en deux cibles de types différents, dans l'ordre que l'on veut : chantier + contrat,
// chantier + intervention, contrat + intervention. Un même type ne se crée qu'une fois par affaire
// (un seul chantier, décision du 14-10-2026), et les deux conversions partent du même devis. Sont
// refusés (409) : une cible déjà créée par le devis, une troisième conversion, un dossier dont une
// autre version est déjà convertie, une référence d'affaire portée par un autre chantier que celui
// du devis. Le verrou du devis fait passer l'une après l'autre deux conversions du même devis ; les
// contraintes de DevisConversion (un type par dossier et par devis, rang unique par dossier) restent
// le filet. Chantier + intervention : l'intervention et ses suites sont rattachées au chantier, dans les
// deux ordres (décision de Nelson du 27-10-2026 à 21:41 UTC, rattachement.ts).
//
// Depuis le lot K-5a-2 (décisions de Nelson du 24-12-2026, issue #1033 : « Oui, comme les autres paires », « Oui, trois
// avec un abonnement »), la cible ABONNEMENT crée un contrat récurrent d'abonnement qui recopie l'abonnement signé du devis
// (./conversionAbonnement.ts). Une affaire se convertit alors au plus trois fois quand l'une des conversions est un
// abonnement, deux fois sinon, jamais deux fois dans le même type (lecture retenue). L'abonnement ne se crée que d'un devis
// qui en porte un, depuis une session de la gestion du registre des contrats récurrents (cf. gereLesContratsRecurrents :
// administration et assistante technique, comme sa création directe), sans attendre l'acompte, qui ne porte que sur les
// prix uniques. Un devis qui ne porte que son abonnement (aucune ligne à prix unique) n'ouvre pas de chantier, dont le
// budget vendu serait nul (choix par défaut, à confirmer) ; il peut créer une intervention ou un contrat de maintenance.
//
// L'intervention et le contrat ne se créent que depuis une session : l'encadrement SAV pour
// l'intervention, la gestion des contrats (administration et assistante technique, cf. gereLesContrats)
// pour le contrat. Aucune clé d'intégration ne crée l'un ou l'autre, ni par cette route ni ailleurs.
//
// Depuis l'Administration, la même conversion ouvre le chantier avec son titulaire, son
// commercial, ses types et sa date de début. Ces choix ne sont acceptés que d'une session de
// l'administration ou d'une assistante technique (cf. gereLesChantiersEnCours). Sans eux, c'est la
// conversion de l'écran Devis, et le chantier s'attribue ensuite depuis sa fiche.
const CHAMPS_OUVERTURE_CHANTIER = ['responsableId', 'commercialId', 'types', 'dateDebut'];
// Limites décidées par Nelson, gardées dans le code et bornées en base (rang 1 à 3, le troisième avec un abonnement), dans
// la ligne de la règle C-16 (un chantier par affaire) de la proposition de paramétrage.
export const CONVERSIONS_PAR_AFFAIRE = 2;
export const CONVERSIONS_AVEC_ABONNEMENT = 3;
// Limite d'une affaire au vu des types de ses conversions, existantes et demandée.
export const limiteConversions = (cibles: string[]): number => cibles.includes('ABONNEMENT') ? CONVERSIONS_AVEC_ABONNEMENT : CONVERSIONS_PAR_AFFAIRE;
type CibleConversion = 'CHANTIER' | 'INTERVENTION' | 'CONTRAT' | 'ABONNEMENT';
const CIBLES_CONVERSION: CibleConversion[] = ['CHANTIER', 'INTERVENTION', 'CONTRAT', 'ABONNEMENT'];
const LIBELLES_CIBLE: Record<CibleConversion, { ouvrir: string; pasEncore: string; pas: string; dossier: string; dejaCree: string }> = {
  CHANTIER: { ouvrir: 'ouvrir de chantier', pasEncore: 'le chantier ne peut pas encore être ouvert', pas: 'le chantier ne peut pas être ouvert', dossier: 'son chantier', dejaCree: 'Ce devis a déjà été converti : chaque affaire n’ouvre qu’un seul chantier.' },
  INTERVENTION: { ouvrir: 'créer d’intervention', pasEncore: 'l’intervention ne peut pas encore être créée', pas: 'l’intervention ne peut pas être créée', dossier: 'son intervention', dejaCree: 'Ce devis a déjà créé son intervention : chaque affaire n’en crée qu’une.' },
  CONTRAT: { ouvrir: 'créer de contrat', pasEncore: 'le contrat ne peut pas encore être créé', pas: 'le contrat ne peut pas être créé', dossier: 'son contrat', dejaCree: 'Ce devis a déjà créé son contrat : chaque affaire n’en crée qu’un.' },
  ABONNEMENT: { ouvrir: 'créer d’abonnement', pasEncore: 'l’abonnement ne peut pas encore être créé', pas: 'l’abonnement ne peut pas être créé', dossier: 'son abonnement', dejaCree: 'Ce devis a déjà créé son abonnement : chaque affaire n’en crée qu’un.' },
};
const cibleConnue = (valeur: string): CibleConversion => (CIBLES_CONVERSION as string[]).includes(valeur) ? valeur as CibleConversion : 'CHANTIER';
// Refus d'une nouvelle conversion du devis, au vu de celles qu'il a déjà (dans leur ordre), ou null.
function refusDejaConverti(existantes: { cibleType: string }[], cible: CibleConversion): string | null {
  if (existantes.some(c => c.cibleType === cible)) return LIBELLES_CIBLE[cible].dejaCree;
  if (existantes.length >= limiteConversions([...existantes.map(c => c.cibleType), cible])) {
    const dossiers = existantes.map(c => LIBELLES_CIBLE[cibleConnue(c.cibleType)].dossier);
    const liste = `${dossiers.slice(0, -1).join(', ')} et ${dossiers[dossiers.length - 1]}`;
    return `Ce devis a déjà créé ${liste} : une affaire se convertit au plus deux fois, ou trois quand l’une des conversions est un abonnement.`;
  }
  return null;
}
// Le titulaire, le commercial et les types n'existent que sur un chantier.
const CHAMPS_CHANTIER_SEUL = ['responsableId', 'commercialId', 'types'];
async function ouvertureChantier(body: Record<string, unknown>): Promise<{ responsableId?: string; commercialId?: string | null; types?: string[]; dateDebut?: string }> {
  const ouverture: { responsableId?: string; commercialId?: string | null; types?: string[]; dateDebut?: string } = {};
  if ('responsableId' in body) {
    const responsableId = String(body.responsableId || '');
    const refus = await refusTitulaire(responsableId, null);
    if (refus) throw new DevisSaisieError(refus);
    ouverture.responsableId = responsableId;
  }
  if ('commercialId' in body) {
    const commercialId = String(body.commercialId || '');
    const refus = await refusCommercial(commercialId, null);
    if (refus) throw new DevisSaisieError(refus);
    ouverture.commercialId = commercialId || null;
  }
  if ('types' in body) ouverture.types = sanitizeTypes(body.types);
  // Une date présente mais vide est refusée, comme un titulaire vide : seule son absence laisse le
  // chantier commencer le jour de la conversion.
  if ('dateDebut' in body) {
    const dateDebut = dateIsoStricte(body.dateDebut);
    if (!dateDebut) throw new DevisSaisieError('La date de début doit être valide au format JJ-MM-AAAA.');
    ouverture.dateDebut = dateDebut;
  }
  return ouverture;
}
export const convertirDevis: express.RequestHandler = async (req, res) => { try {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const valeurCible = String(body.cible || '');
  if (!(CIBLES_CONVERSION as string[]).includes(valeurCible)) throw new DevisSaisieError('Cible de conversion non disponible.');
  const cible = valeurCible as CibleConversion;
  const auteur = (req as AuthRequest).user;
  // Titulaire, commercial, types et date de début à l'ouverture : l'administration et l'assistante technique
  // (réponse de Nelson du 06-11-2026, 5 : « Oui, comme l'admin » ; cf. gereLesChantiersEnCours).
  if (cible === 'CHANTIER' && CHAMPS_OUVERTURE_CHANTIER.some(cle => cle in body) && ((req as ApiRequest).apiKey || !gereLesChantiersEnCours(auteur?.role))) {
    return void res.status(403).json({ error: 'Seules l’administration et l’assistante technique choisissent le titulaire, le commercial, les types et la date de début à l’ouverture du chantier ; ils se modifient ensuite depuis sa fiche.' });
  }
  if (cible === 'ABONNEMENT') {
    // Abonnement (lot K-5a-2) : comme sa création directe, en session de la gestion du registre (cf. gereLesContratsRecurrents).
    if ((req as ApiRequest).apiKey || !auteur) return void res.status(403).json({ error: 'Un abonnement ne se crée depuis un devis que dans une session de l’application.' });
    if (!gereLesContratsRecurrents(auteur.role)) return void res.status(403).json({ error: 'La création d’un abonnement est réservée à l’administration et à l’assistante technique.' });
    if (CHAMPS_SIGNES_ABONNEMENT.some(cle => cle in body)) throw new DevisSaisieError(REFUS_CHAMPS_SIGNES_ABONNEMENT);
  }
  if (cible !== 'CHANTIER') {
    if ((req as ApiRequest).apiKey || !auteur) return void res.status(403).json({ error: 'Une intervention ou un contrat ne se crée depuis un devis que dans une session de l’application.' });
    if (cible === 'INTERVENTION' && !estEncadrementCoutIntervention(auteur.role)) return void res.status(403).json({ error: 'Création réservée à l’encadrement SAV.' });
    // Conversion en contrat : la gestion des contrats (réponses de Nelson du 06-11-2026, 3 et 9 ; cf. gereLesContrats).
    if (cible === 'CONTRAT' && !gereLesContrats(auteur.role)) return void res.status(403).json({ error: 'La création d’un contrat de maintenance est réservée à l’administration et à l’assistante technique.' });
    if (CHAMPS_CHANTIER_SEUL.some(cle => cle in body)) throw new DevisSaisieError('Le titulaire, le commercial et les types ne s’attribuent qu’à l’ouverture d’un chantier.');
  }
  const libelles = LIBELLES_CIBLE[cible];
  const ouverture = cible === 'CHANTIER' ? await ouvertureChantier(body) : {};
  // Sans date choisie, le chantier commence le jour civil de la société (décision de Nelson du
  // 14-10-2026), enregistré en date-seule comme une date saisie, et non à l'instant UTC.
  const societe = await getCompanySettings();
  const fuseau = societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
  const debutParDefaut = `${aujourdHuiEntreprise(fuseau)}T00:00:00.000Z`;
  const resultat = await transactionVerifiee(async tx => {
    // Verrou du devis, comme pour sa modification, sa révision, sa signature, son statut, son
    // acompte et son annulation : ces écritures et deux conversions simultanées du même devis
    // passent l'une après l'autre. La seconde conversion lit celle de la première (« déjà
    // converti »), au lieu de tomber, selon le moment, sur le contrôle du dossier ou de la
    // référence avec un message inexact.
    if (!await verrouillerDevis(tx, paramId(req))) throw new DevisIntrouvableError();
    const devis = await tx.devis.findUnique({ where: { id: paramId(req) }, include: { client: true, conversions: { orderBy: { rang: 'asc' } }, signature: true, lignes: true, abonnement: abonnementDevisInclude } });
    if (!devis) throw new DevisIntrouvableError();
    // Périmètre des devis d'un commercial (./commercial.ts), avant tout refus lu sous le verrou.
    exigerDevisDuCommercial(req, devis);
    if (devis.statut === 'ANNULE') throw new DevisSaisieError(`Ce devis est annulé : il ne peut plus ${libelles.ouvrir}.`);
    const versionPlusRecente = await tx.devis.findFirst({ where: { dossierId: devis.dossierId, version: { gt: devis.version }, statut: { not: 'ANNULE' } }, select: { id: true } });
    if (versionPlusRecente) throw new DevisConflitError('Seule la dernière version non annulée du dossier peut être convertie.');
    // L'acompte ne bloque que le chantier (décision de Nelson du 17-11-2026, « L'acompte ne bloque que le chantier ») :
    // une intervention ou un contrat se créent depuis un devis accepté, qu'il attende ou non son acompte.
    if (cible === 'CHANTIER' && devis.statut === 'EN_ATTENTE_ACOMPTE') throw new DevisSaisieError(`Ce devis attend son acompte : ${libelles.pasEncore}.`);
    if (devis.statut !== 'ACCEPTE' && !(cible !== 'CHANTIER' && devis.statut === 'EN_ATTENTE_ACOMPTE')) throw new DevisSaisieError('Seul un devis accepté peut être converti.');
    if (!devis.signature) throw new DevisSaisieError('Seul un devis signé en interne peut être converti.');
    const dejaConverti = refusDejaConverti(devis.conversions, cible);
    if (dejaConverti) throw new DevisConflitError(dejaConverti);
    // Verrou de fond, indépendant du statut : un devis qui exige un acompte n'ouvre pas de
    // chantier tant que sa réception n'a pas été constatée. Le statut peut être manipulé,
    // pas ce fait. Il ne vaut que pour le chantier (décision de Nelson du 17-11-2026).
    if (cible === 'CHANTIER' && devis.acompteExige && !devis.acompteRecuLe) throw new DevisSaisieError(`L’acompte exigé par ce devis n’a pas été constaté : ${libelles.pas}.`);
    // Devis d'abonnement seul (lot K-5a-2, choix par défaut, à confirmer) : pas de chantier, dont le budget vendu serait nul.
    if (cible === 'CHANTIER' && !devis.lignes.length) throw new DevisSaisieError('Ce devis ne porte que son abonnement, sans prix unique : il n’ouvre pas de chantier.');
    // Une autre version du dossier a déjà été convertie, puis a pu être annulée avec ce qu'elle a
    // créé : les conversions d'une affaire partent toutes du même devis. Sa reprise passe par la
    // duplication du devis, qui crée une nouvelle affaire (cf. POST /api/devis/:id/duplication).
    const conversionDuDossier = await tx.devisConversion.findFirst({ where: { dossierId: devis.dossierId, devisId: { not: devis.id } }, select: { cibleType: true } });
    if (conversionDuDossier) {
      throw new DevisConflitError(conversionDuDossier.cibleType === 'CHANTIER' && cible === 'CHANTIER'
        ? 'Une autre version de ce devis a déjà ouvert le chantier de l’affaire : chaque affaire n’en ouvre qu’un. Pour la reprendre, dupliquez le devis.'
        : 'Une autre version de ce devis a déjà été convertie : les conversions d’une affaire partent toutes de la même version. Pour la reprendre, dupliquez le devis.');
    }
    // Un chantier saisi à la main sous cette référence (fiche corrigée, par exemple) est déjà
    // celui de l'affaire : la fiche refuse de même un numéro déjà pris. Une affaire annulée ne
    // se modifie plus : on oriente alors vers la duplication, et non vers une correction. Le
    // chantier ouvert par ce devis porte, lui, sa référence : il ne bloque pas la seconde conversion.
    const chantiersDuDevis = devis.conversions.filter(c => c.cibleType === 'CHANTIER').map(c => c.cibleId);
    const chantierDeLaReference = await tx.chantier.findFirst({ where: { numeroDevis: devis.numero, id: { notIn: chantiersDuDevis } }, select: { statut: true } });
    if (chantierDeLaReference) {
      throw new DevisConflitError(chantierDeLaReference.statut === 'ANNULE'
        ? `L’affaire ${devis.numero} a déjà eu un chantier, annulé depuis : pour la reprendre, dupliquez le devis.`
        : `L’affaire ${devis.numero} a déjà un chantier : corrigez la référence de ce chantier avant de convertir le devis.`);
    }
    const motif = `Conversion du devis ${devis.numero} (version ${devis.version}).`;
    // Rang dans l'affaire : toutes ses conversions sont celles de ce devis (contrôle ci-dessus).
    const conversion = { devisId: devis.id, dossierId: devis.dossierId, rang: devis.conversions.length + 1 };
    // Un client désactivé n'ouvre plus de dossier : ni intervention ni contrat, comme leur création directe, ni chantier
    // depuis la décision de Nelson du 04-12-2026 (« A refusé … avant de pouvoir passer en chantier »).
    if (!await clientDuDevisActif(tx, devis.clientId)) throw new DevisConflitError(refusClientDesactive(libelles.pas));
    if (cible === 'ABONNEMENT') {
      const abonnement = await creerAbonnementDuDevis(tx, req as AuthRequest, devis, body, motif);
      await tx.devisConversion.create({ data: { ...conversion, cibleType: 'ABONNEMENT', cibleId: abonnement.id } });
      return abonnement;
    }
    if (cible !== 'CHANTIER') {
      const titre = typeof body.titre === 'string' && body.titre.trim() ? body.titre.trim() : devis.objet;
      if (cible === 'INTERVENTION') {
        const details = await lireDetailsIntervention(tx, body, devis.clientId, fuseau);
        // Devis qui a déjà ouvert son chantier : l'intervention naît rattachée à ce chantier (rattachement.ts).
        const chantierId = await chantierPourInterventionDuDevis(tx, devis);
        // Le marqueur du devis au temps passé est reporté sur l'intervention (décision de Nelson du
        // 25-10-2026, « Lot suivant ») ; la base vérifie ce report (migration 20261025120000).
        const intervention = await creerInterventionNumerotee(tx, req as AuthRequest, anneeEntreprise(new Date(), fuseau), { clientId: devis.clientId, titre, chantierId, ...details, auTempsPasse: devis.auTempsPasse }, motif);
        await tx.devisConversion.create({ data: { ...conversion, cibleType: 'INTERVENTION', cibleId: intervention.id } });
        return exposerIntervention(intervention);
      }
      const saisie = lireSaisieContrat({ ...body, titre });
      const siteId = typeof body.siteId === 'string' && body.siteId ? body.siteId : null;
      if (siteId && !await tx.clientSite.findFirst({ where: { id: siteId, clientId: devis.clientId }, select: { id: true } })) throw new SaisieInterventionInvalide(404, 'Site introuvable.');
      const contrat = await creerContratMaintenance(tx, req as AuthRequest, { clientId: devis.clientId, siteId, ...saisie }, motif);
      await tx.devisConversion.create({ data: { ...conversion, cibleType: 'CONTRAT', cibleId: contrat.id } });
      return contrat;
    }
    const { budgetMaterielVendu, budgetMainOeuvreVendu, coutMaterielPrevu } = budgetsConversionDevis(devis);
    // Heures vendues : les heures prévues du devis (./metier.ts, heuresPrevuesLignes), celles que son écran affiche.
    const heuresVendues = heuresPrevuesLignes(devis.lignes);
    if (heuresVendues.greaterThan(PLAFOND_HEURES_PREVUES)) throw new DevisSaisieError('Heures prévues du devis hors des limites acceptées : le chantier ne peut pas les porter.');
    const chantier = await tx.chantier.create({ data: {
      nom: devis.objet, client: devis.client.raisonSociale, clientId: devis.clientId, numeroDevis: devis.numero,
      dateDebut: ouverture.dateDebut ?? debutParDefaut, budgetGlobalVendu: devis.totalHt, budgetMaterielVendu, budgetMainOeuvreVendu, heuresVendues, coutMaterielPrevu,
      // Commercial : celui que l'administration ou l'assistante technique choisit à l'ouverture, sinon celui du devis (sous-lot
      // I-1c ; repris tel quel, même désactivé depuis la signature : il se change ensuite depuis la fiche du chantier).
      responsableId: ouverture.responsableId, commercialId: 'commercialId' in ouverture ? ouverture.commercialId : devis.commercialId, types: ouverture.types,
    } });
    await tx.devisConversion.create({ data: { ...conversion, cibleType: 'CHANTIER', cibleId: chantier.id } });
    // Devis qui a déjà créé son intervention : elle et ses suites sont rattachées au chantier (rattachement.ts).
    await rattacherInterventionDuDevis(tx, req as AuthRequest, devis, chantier.id);
    return chantier;
  });
  // Le coût matériel prévu d'un chantier ouvert se lit comme le prix d'achat prévu des devis dont il vient ;
  // pour le directeur et l'assistante technique, il suit la rentabilité du chantier (réponse de Nelson du
  // 06-11-2026, « Chantiers seulement », cf. voitCoutPrevuParPrixAchat et coutPrevuSuitRentabilite).
  const lu = decimalToNumber(resultat) as Record<string, unknown>;
  const suitRentabilite = !(req as ApiRequest).apiKey && coutPrevuSuitRentabilite((req as AuthRequest).user?.role);
  const coutPrevuVisible = suitRentabilite
    ? voitRentabilite(req, { responsableId: (lu.responsableId as string | null | undefined) ?? null }, await getParametres())
    : voitPrixAchatDevis(req);
  res.status(201).json('coutMaterielPrevu' in lu && !coutPrevuVisible ? { ...lu, coutMaterielPrevu: null } : lu);
} catch (error) {
  // Défense en profondeur : les contraintes uniques de DevisConversion (un type par dossier et par
  // devis, rang unique par dossier). Les verrous du devis (conversion, révision, annulation)
  // les rendent inatteignables en fonctionnement normal : deux conversions du même devis passent
  // l'une après l'autre, et une autre version du dossier ne se convertit qu'une fois la conversion
  // précédente visible, que le contrôle du dossier refuse. Si le filet servait malgré tout, la
  // seconde serait refusée et sa cible annulée avec la transaction.
  if ((error as { code?: string })?.code === 'P2002') {
    return void res.status(409).json({ error: 'Une conversion concurrente de cette affaire vient d’être enregistrée : actualisez la liste des devis.' });
  }
  if (error instanceof SaisieInterventionInvalide) return void res.status(error.status).json({ error: error.message });
  if (error instanceof SaisieContratInvalide) return void res.status(400).json({ error: error.message });
  if (error instanceof SaisieContratRecurrentInvalide) return void res.status(400).json({ error: error.message });
  devisErreur(res, error);
} };
