import { Prisma, type ContratMaintenance } from '@prisma/client';
import type { AuthRequest } from '../../http/auth';
import { INSTANTANE_CRENEAU, journaliserIntervention, retirerCreneauIntervention } from '../interventions/metier';
import { verrouillerIntervention } from '../interventions/comptesRendus';
import { journaliserContrat, verrouillerContratMaintenance } from '../contrats/metier';
import { journaliserChangementChantier } from '../chantiers/metier';
import { CONTRAT_RECURRENT_INCLUDE, journaliserContratRecurrent, verrouillerContratRecurrent } from '../contratsRecurrents/metier';
import { retirerRemplacementAvantAnnulation } from '../contratsRecurrents/remplacement';
import { verrouillerArretesPartage } from '../utilisateurs/finContrat';
import { contratAUneEcheanceFacturee, contratAUneFactureEngagementRestantVivante } from '../contratsRecurrents/facturation';
import { DevisConflitError, DevisIntrouvableError, DevisSaisieError, devisInclude, verrouillerDevis } from './metier';
import { journaliserStatutDevis } from './journal';

// --- Annulation d'un devis, en cascade sur ce qu'il a créé (lot 4 suite) ---
// Décisions de Nelson des 22 et 23-10-2026 : « Oui un devis converti en chantier s’annule avec
// lui », « si annulation chantier dans le devis le contrat est forcement annulé egalement », « Si
// devis annulé, le contrat de maintenace l’est aussi » (même un contrat commencé : « même avec une
// date anterieur »), « si devis annulé le sav egalement ». Dans la même transaction que le devis :
//  - le chantier est archivé (ANNULE, motif conservé), comme avant ce lot, et refusé dès qu'une heure
//    ou un achat y est saisi : une affaire commencée ne s'annule pas ; l'annulation s'écrit au journal
//    des saisies du chantier (statut et date de fin avant et après, motif ; décision de Nelson du
//    28-11-2026, « 1. Oui », lot AG-c) ;
//  - le contrat de maintenance passe ANNULE, avec la date, l'auteur et le motif du devis, et l'écrit
//    à son journal (action ANNULATION), même commencé (date de début passée, visites réalisées) ;
//    ses visites non réalisées (à planifier, planifiées) sont annulées, ses visites terminées
//    restent, et une visite en cours refuse l'annulation (choix par défaut, à confirmer) ;
//  - l'intervention SAV passe ANNULEE ; en cours ou terminée, elle refuse l'annulation (choix par
//    défaut, à confirmer, comme le chantier qui porte des heures). Seul son statut compte : des
//    coûts saisis sur une intervention pas encore commencée ne refusent pas l'annulation ;
//  - ses suites, toutes générations, sont annulées avec elle (décision de Nelson du 27-10-2026 à
//    15:50 UTC, « annule l'intervention initiale », lecture retenue, à confirmer) ; une suite en cours
//    ou terminée refuse l'annulation, comme l'intervention elle-même (choix par défaut, à confirmer).
//    Les suites d'une visite sont des visites du même contrat : elles suivent déjà la règle des visites ;
//  - les coûts des suites rattachées au chantier, qui entrent dans sa marge (#339), le disent commencé
//    comme ses heures et ses achats (choix par défaut, à confirmer), ainsi que ceux de l'intervention
//    issue du devis, rattachée au chantier quand le devis a ouvert les deux (rattachement.ts ; choix par
//    défaut, à confirmer, ses coûts entrant dans la marge du chantier) ;
//  - l'abonnement issu du devis (lot K-5a-2) passe ANNULE et l'écrit à son journal (action ANNULATION, motif de
//    l'annulation du devis), comme depuis le registre ; il refuse l'annulation tant qu'une échéance facturée non
//    annulée ou une facture de l'engagement restant vivante existe (réponse de Nelson du 24-12-2026, « Non, refusée
//    tant qu'une facture vit », #1033 ; mêmes gardes que l'annulation directe), quand il est clôturé (un contrat terminé
//    ne se modifie plus), et quand un contrat de maintenance qui ne vient pas de ce devis, actif ou suspendu, lui est
//    rattaché (choix par défaut, à confirmer, comme l'annulation directe : seuls les contrats étrangers au devis restent
//    en vie). Un contrat de maintenance issu du même devis et rattaché à l'abonnement est annulé avec lui, avant lui.
//    Un abonnement déjà annulé depuis le registre est laissé tel quel.
// Chaque intervention annulée l'est comme depuis sa fiche (changement de statut journalisé) : son
// créneau est retiré du planning, projection et affectations SAV, sous son verrou déjà pris, et son
// journal les garde dans l'« avant » (décision de Nelson du 24-10-2026, point 7). Les
// contrats et interventions qui ne sont pas issus de ce devis ne changent pas. Une intervention
// ou un contrat que la base ne contiendrait plus (aucune route n'en supprime) est laissé de côté ;
// un chantier ne se supprime pas (DELETE /api/chantiers/:id répond 410). Tous les contrôles
// précèdent toute écriture.
//
// Ordre des verrous, toujours le même : le verrou partagé des arrêtés de commissions (sous-lot I-4b-2b : l'abonnement annulé
// peut perdre la désignation de son contrat remplacé, contratsRecurrents/remplacement.ts), puis le devis (comme la conversion,
// qui l'attend), puis les
// interventions (SAV du devis, ses suites et visites du contrat, par identifiant croissant), puis
// l'abonnement (lot K-5a-2), puis le contrat de maintenance du devis et celui rattaché à l'abonnement (par
// identifiant croissant), enfin le chantier (FOR NO KEY UPDATE, le verrou que prenait sa mise à jour).
// L'abonnement passe avant les contrats de maintenance comme dans tous les parcours du registre
// (contratsRecurrents/metier.ts, verrouillerContratRecurrent) ; aucun parcours du registre ni de la
// facturation ne prend une intervention après un contrat récurrent. C'est l'ordre
// des coûts SAV (intervention, puis contrat, puis affaire en partage, affaireSuite.ts) et de la création
// d'une suite (intervention initiale, contrat, affaire) : l'intervention du devis et ses suites peuvent
// être rattachées au chantier (rattachement.ts). Les interventions passent avant le contrat comme dans
// le placement d'une visite ; le changement de statut d'une intervention ne prend que l'intervention,
// ceux du contrat et la génération des visites ne prennent que le contrat avant d'insérer, et la
// création d'une intervention rattachée, la clôture, la réouverture et le changement de client d'un
// chantier ne prennent, de ces lignes, que le chantier. Aucune de ces routes ne prend un verrou dans
// l'ordre inverse : pas d'interblocage. Seule la génération
// peut créer une visite entre la lecture des visites et le verrou du contrat : relue sous ce verrou,
// une visite nouvelle refuse l'annulation (409, à relancer) plutôt que d'être verrouillée hors ordre.
// De même, une suite créée entre la lecture des suites et leurs verrous (la création verrouille
// l'intervention initiale) refuse l'annulation, à relancer.
const STATUTS_NON_REALISES = ['A_PLANIFIER', 'PLANIFIEE'];

// Suites, toutes générations, d'une intervention : le lien est figé et ne boucle pas (garde en base),
// UNION écarte tout doublon.
export const lireSuites = (tx: Prisma.TransactionClient, interventionId: string | null) => interventionId
  ? tx.$queryRaw<Array<{ id: string; reference: string; statut: string }>>(Prisma.sql`
    WITH RECURSIVE chaine AS (
      SELECT "id", "reference", "statut" FROM "Intervention" WHERE "interventionInitialeId" = ${interventionId}
      UNION
      SELECT i."id", i."reference", i."statut" FROM "Intervention" i JOIN chaine c ON i."interventionInitialeId" = c."id"
    )
    SELECT "id", "reference", "statut" FROM chaine ORDER BY "id"`)
  : Promise.resolve([]);

export async function annulerDevisEnCascade(tx: Prisma.TransactionClient, devisId: string, motif: string, req: AuthRequest) {
  const auteur = req.user!;
  await verrouillerArretesPartage(tx);
  if (!await verrouillerDevis(tx, devisId)) throw new DevisIntrouvableError();
  const devis = await tx.devis.findUnique({ where: { id: devisId }, include: { conversions: { orderBy: { rang: 'asc' } } } });
  if (!devis) throw new DevisIntrouvableError();
  if (devis.statut === 'ANNULE') throw new DevisSaisieError('Ce devis est déjà annulé.');
  const cible = (type: string) => devis.conversions.find(c => c.cibleType === type)?.cibleId ?? null;
  const chantierId = cible('CHANTIER'), contratId = cible('CONTRAT'), interventionId = cible('INTERVENTION'), abonnementId = cible('ABONNEMENT');

  const lireVisites = () => contratId
    ? tx.intervention.findMany({ where: { contratMaintenanceId: contratId }, select: { id: true, reference: true, statut: true }, orderBy: { id: 'asc' } })
    : Promise.resolve([]);
  const aVerrouiller = [...new Set([...(interventionId ? [interventionId] : []), ...(await lireSuites(tx, interventionId)).map(s => s.id), ...(await lireVisites()).map(v => v.id)])].sort();
  for (const id of aVerrouiller) await verrouillerIntervention(tx, id, 'FOR UPDATE');
  // Abonnement, puis le contrat de maintenance qui lui est rattaché, relu sous son verrou (que prend aussi le rattachement).
  let abonnement: Prisma.ContratRecurrentGetPayload<{ include: typeof CONTRAT_RECURRENT_INCLUDE }> | null = null;
  if (abonnementId) {
    await verrouillerContratRecurrent(tx, abonnementId);
    abonnement = await tx.contratRecurrent.findUnique({ where: { id: abonnementId }, include: CONTRAT_RECURRENT_INCLUDE });
  }
  const rattacheId = abonnement?.contratMaintenance?.id ?? null;
  for (const id of [...new Set([contratId, rattacheId].filter((id): id is string => !!id))].sort()) await verrouillerContratMaintenance(tx, id);
  let contrat: ContratMaintenance | null = null;
  if (contratId) contrat = await tx.contratMaintenance.findUnique({ where: { id: contratId } });
  // L'« avant » du journal de l'abonnement porte le statut du contrat rattaché relu sous son verrou (comme l'annulation directe).
  if (abonnement?.contratMaintenance) {
    abonnement.contratMaintenance.statut = (await tx.contratMaintenance.findUniqueOrThrow({ where: { id: abonnement.contratMaintenance.id }, select: { statut: true } })).statut;
  }
  // Relu sous le verrou du chantier, que prend aussi l'encaissement (PATCH /api/chantiers/:id/encaisse).
  let chantierEncaisse = false;
  // Statut et date de fin lus sous le même verrou : l'« avant » de l'entrée du journal (lot AG-c).
  let chantierAvant: { statut: string; dateFin: Date | null } | null = null;
  if (chantierId) {
    const [chantier] = await tx.$queryRaw<Array<{ encaisse: boolean; statut: string; dateFin: Date | null }>>(Prisma.sql`SELECT "encaisse", "statut", "dateFin" FROM "Chantier" WHERE "id" = ${chantierId} FOR NO KEY UPDATE`);
    chantierEncaisse = !!chantier?.encaisse;
    chantierAvant = chantier ? { statut: chantier.statut, dateFin: chantier.dateFin } : null;
    // Le verrou porte sur les écritures VIVANTES : une ligne déjà archivée n'engage rien. Les
    // saisies ne verrouillent pas le chantier : course connue, non corrigée (constat « Saisie sur un
    // chantier pendant l'annulation de son devis » de docs/ROADMAP-PASSATION.md).
    const [heures, achats] = await Promise.all([
      tx.pointageHeure.count({ where: { chantierId, archivedAt: null } }),
      tx.achatReel.count({ where: { chantierId, archivedAt: null } }),
    ]);
    if (heures > 0 || achats > 0) {
      throw new DevisConflitError(`Annulation impossible : ce chantier porte déjà ${heures} pointage(s) d’heures et ${achats} achat(s). Une affaire commencée ne s’annule pas.`);
    }
    // Coûts de l'intervention du devis, rattachée au chantier, puis de ses suites : ils entrent dans sa
    // marge (avecCoutsSuites). Ceux de l'intervention ne sont lus que si elle est rattachée au chantier.
    if (interventionId) {
      const deLIntervention = { archivedAt: null, intervention: { id: interventionId, chantierId } };
      const coutsIntervention = (await tx.coutInterventionHeure.count({ where: deLIntervention })) + (await tx.coutInterventionAchat.count({ where: deLIntervention }));
      if (coutsIntervention > 0) {
        throw new DevisConflitError(`Annulation impossible : l’intervention issue de ce devis porte déjà ${coutsIntervention} coût(s), comptés dans la marge de son chantier. Une affaire commencée ne s’annule pas.`);
      }
    }
    const suitesDuChantier = { archivedAt: null, intervention: { chantierId, interventionInitialeId: { not: null } } };
    const coutsSuites = (await tx.coutInterventionHeure.count({ where: suitesDuChantier })) + (await tx.coutInterventionAchat.count({ where: suitesDuChantier }));
    if (coutsSuites > 0) {
      throw new DevisConflitError(`Annulation impossible : les suites SAV de ce chantier portent déjà ${coutsSuites} coût(s), comptés dans sa marge. Une affaire commencée ne s’annule pas.`);
    }
  }
  const visites = await lireVisites();
  if (visites.some(v => !aVerrouiller.includes(v.id))) {
    throw new DevisConflitError('Une visite vient d’être créée pour le contrat de ce devis : relancez l’annulation.');
  }
  const sav = interventionId ? await tx.intervention.findUnique({ where: { id: interventionId }, select: { id: true, reference: true, statut: true } }) : null;
  if (sav && ['EN_COURS', 'TERMINEE'].includes(sav.statut)) {
    throw new DevisConflitError(`Annulation impossible : l’intervention ${sav.reference} issue de ce devis est ${sav.statut === 'EN_COURS' ? 'en cours' : 'terminée'}. Une affaire commencée ne s’annule pas.`);
  }
  const suites = sav ? await lireSuites(tx, sav.id) : [];
  if (suites.some(s => !aVerrouiller.includes(s.id))) {
    throw new DevisConflitError('Une suite vient d’être créée pour l’intervention de ce devis : relancez l’annulation.');
  }
  const suiteCommencee = suites.find(s => ['EN_COURS', 'TERMINEE'].includes(s.statut));
  if (sav && suiteCommencee) {
    throw new DevisConflitError(`Annulation impossible : la suite ${suiteCommencee.reference} de l’intervention ${sav.reference} est ${suiteCommencee.statut === 'EN_COURS' ? 'en cours' : 'terminée'}. Une affaire commencée ne s’annule pas.`);
  }
  const visiteEnCours = visites.find(v => v.statut === 'EN_COURS');
  if (visiteEnCours) {
    throw new DevisConflitError(`Annulation impossible : la visite ${visiteEnCours.reference} du contrat issu de ce devis est en cours. Terminez-la ou annulez-la d’abord depuis sa fiche.`);
  }
  // Abonnement issu du devis (lot K-5a-2) : ses refus viennent après ceux des lignes déjà en place, dont les messages ne
  // changent pas.
  if (abonnement?.statut === 'TERMINE') {
    throw new DevisConflitError(`Annulation impossible : l’abonnement « ${abonnement.libelle} » issu de ce devis est clôturé. Une affaire commencée ne s’annule pas.`);
  }
  if (abonnement?.statut === 'ACTIF') {
    if (await contratAUneEcheanceFacturee(tx, abonnement.id)) {
      throw new DevisConflitError(`Annulation impossible : l’abonnement « ${abonnement.libelle} » issu de ce devis a une facture d’échéance non annulée. Abandonnez d’abord son brouillon (écran Factures), ou annulez par un avoir la facture émise.`);
    }
    if (await contratAUneFactureEngagementRestantVivante(tx, abonnement.id)) {
      throw new DevisConflitError(`Annulation impossible : l’abonnement « ${abonnement.libelle} » issu de ce devis a une facture de l’engagement restant non annulée. Abandonnez d’abord son brouillon (écran Factures), ou annulez par un avoir la facture émise.`);
    }
    const rattache = abonnement.contratMaintenance;
    if (rattache && rattache.id !== contratId && ['ACTIF', 'SUSPENDU'].includes(rattache.statut)) {
      throw new DevisConflitError(`Annulation impossible : le contrat de maintenance « ${rattache.titre} », qui ne vient pas de ce devis, est rattaché à son abonnement. Détachez-le ou clôturez-le d’abord.`);
    }
  }
  // Une affaire annulée ne peut pas être encaissée (décision de Nelson du 02-11-2026, #285) : un chantier
  // encaissé ne s'annule donc pas (l'encaissement ne compte plus dans les statistiques des commerciaux depuis I-3c-2, et le
  // refus reste). Ce refus vient après tous les autres, dont les messages ne changent pas.
  if (chantierEncaisse) {
    throw new DevisConflitError('Annulation impossible : ce chantier est déjà encaissé. Une affaire encaissée ne s’annule pas.');
  }

  // Écritures, une fois tous les contrôles passés.
  const maintenant = new Date();
  const motifCible = `Annulation du devis ${devis.numero} (version ${devis.version}) : ${motif}`;
  if (chantierId) {
    // L'annulation s'écrit au journal des saisies du chantier, dans la transaction qui l'enregistre, avant la ligne :
    // sans la trace, le changement n'a pas lieu (décision de Nelson du 28-11-2026, « 1. Oui », lot AG-c ; comme la
    // clôture, AG-b, et les réattributions, #181). Le motif est celui des journaux des interventions et du contrat
    // de la même annulation ; la date de fin n'est pas changée.
    const dateFin = chantierAvant?.dateFin?.toISOString() ?? null;
    await journaliserChangementChantier(tx, chantierId, auteur, 'CHANGEMENT_STATUT',
      { statut: chantierAvant?.statut ?? null, dateFin }, { statut: 'ANNULE', dateFin }, motifCible);
    await tx.chantier.update({ where: { id: chantierId }, data: { statut: 'ANNULE', annuleLe: maintenant, annuleParId: auteur.id, motifAnnulation: motif } });
  }
  const interventionsAnnulees: string[] = [];
  for (const intervention of [...(sav ? [sav] : []), ...suites, ...visites]) {
    if (!STATUTS_NON_REALISES.includes(intervention.statut)) continue;
    const avant = await tx.intervention.findUniqueOrThrow({ where: { id: intervention.id }, include: INSTANTANE_CRENEAU });
    await retirerCreneauIntervention(tx, intervention.id);
    const modifiee = await tx.intervention.update({ where: { id: intervention.id }, data: { statut: 'ANNULEE' }, include: INSTANTANE_CRENEAU });
    await journaliserIntervention(tx, req, 'CHANGEMENT_STATUT', modifiee, avant, motifCible);
    interventionsAnnulees.push(intervention.id);
  }
  let contratAnnule: string | null = null;
  if (contrat && contrat.statut !== 'ANNULE') {
    const maj = await tx.contratMaintenance.update({ where: { id: contrat.id }, data: { statut: 'ANNULE', annuleLe: maintenant, annuleParId: auteur.id, motifAnnulation: motif } });
    await journaliserContrat(tx, req, 'ANNULATION', maj, contrat, motifCible);
    contratAnnule = contrat.id;
  }
  // L'abonnement après le contrat de maintenance du devis, qui peut lui être rattaché : un abonnement annulé ne garde
  // rattaché qu'un contrat terminé ou annulé (comme l'annulation directe).
  let abonnementAnnule: string | null = null;
  if (abonnement?.statut === 'ACTIF') {
    await retirerRemplacementAvantAnnulation(tx, req, abonnement, motifCible);
    const annule = await tx.contratRecurrent.update({ where: { id: abonnement.id }, data: { statut: 'ANNULE' }, include: CONTRAT_RECURRENT_INCLUDE });
    await journaliserContratRecurrent(tx, req, 'ANNULATION', abonnement.id, abonnement, annule, motifCible);
    abonnementAnnule = abonnement.id;
  }
  // Journal du cycle de vie du devis (./journal.ts), avec le motif de l'annulation.
  await journaliserStatutDevis(tx, req, devis.id, devis.statut, 'ANNULE', motif);
  const maj = await tx.devis.update({
    where: { id: devis.id },
    data: { statut: 'ANNULE', annuleLe: maintenant, annuleParId: auteur.id, motifAnnulation: motif },
    include: devisInclude,
  });
  return { devis: maj, chantierArchive: chantierId, contratAnnule, abonnementAnnule, interventionsAnnulees };
}
