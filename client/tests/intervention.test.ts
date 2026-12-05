import assert from 'node:assert/strict';
import test from 'node:test';
import { actionsDeStatut, adresseIntervention, interventionDAffaireAnnulee, joursPlanifies, libelleCreneau, lienTelephone, nomContact, noteAffaireAnnulee } from '../src/lib/intervention.ts';

// Coordonnées d'une intervention (lot pilote 3b-4) : adresse du site, à défaut celle de l'affaire.
test('l’adresse affichée est celle du site, à défaut celle de l’affaire', () => {
  const site = { nom: 'Siège', adresse: ' 2 rue du Parcours ', complementAdresse: 'Bâtiment B', codePostal: '14000', ville: 'Caen' };
  assert.equal(adresseIntervention({ site, chantier: { adresse: '9 avenue de l’Affaire' } }), '2 rue du Parcours, Bâtiment B, 14000 Caen');
  assert.equal(adresseIntervention({ site: { ...site, complementAdresse: null, codePostal: '' } }), '2 rue du Parcours, Caen');
  assert.equal(adresseIntervention({ site: { ...site, adresse: '  ' }, chantier: { adresse: '9 avenue de l’Affaire' } }), '9 avenue de l’Affaire', 'un site sans adresse laisse place à l’affaire');
  assert.equal(adresseIntervention({ site: null, chantier: { adresse: ' ' } }), null);
  assert.equal(adresseIntervention({}), null);
});

test('le lien d’appel ne garde que les chiffres et un « + » initial', () => {
  assert.equal(lienTelephone('06 12 34 56 78'), 'tel:0612345678');
  assert.equal(lienTelephone(' +33 (0)6.12.34.56.78 '), 'tel:+33612345678', 'le « (0) » ne se compose pas depuis l’international');
  assert.equal(lienTelephone('poste 12'), null, 'moins de trois chiffres : pas de lien');
  assert.equal(lienTelephone('javascript:alert(1)'), null);
  assert.equal(lienTelephone(''), null);
  assert.equal(lienTelephone(null), null);
  // Texte libre : seul le premier numéro est appelé, sans poste ni second numéro accolés.
  assert.equal(lienTelephone('06 12 34 56 78 / 01 23 45 67 89'), 'tel:0612345678');
  assert.equal(lienTelephone('01 23 45 67 89 poste 212'), 'tel:0123456789');
  assert.equal(lienTelephone('Standard : 01 23 45 67 89'), 'tel:0123456789');
  assert.equal(lienTelephone('0612345678 0712345678'), null, 'plus de 15 chiffres : pas de lien');
  // Le « + » reste, même séparé de l'indicatif par un espace ou une parenthèse.
  assert.equal(lienTelephone('+ 33 6 12 34 56 78'), 'tel:+33612345678');
  assert.equal(lienTelephone('+(33) 6 12 34 56 78'), 'tel:+33612345678');
  assert.equal(lienTelephone('(0)1 23 45 67 89'), 'tel:0123456789', 'un numéro national garde son 0');
  assert.equal(lienTelephone('(01) 23 45 67 89'), 'tel:0123456789');
  assert.equal(nomContact({ prenom: ' Alice ', nom: 'Martin' }), 'Alice Martin');
  assert.equal(nomContact({ prenom: null, nom: 'Martin' }), 'Martin');
});

test('créneau et jours planifiés se lisent en dates-seules, sans fuseau', () => {
  const planif = { dateDebut: '2026-10-20T00:00:00.000Z', dateFin: '2026-10-20T00:00:00.000Z', creneau: 'HEURES', heureDebut: '08:30', heureFin: '09:30' };
  assert.equal(libelleCreneau(planif), '08:30–09:30');
  assert.equal(libelleCreneau({ ...planif, creneau: 'MATIN' }), 'Matin');
  assert.equal(libelleCreneau({ ...planif, creneau: 'APRES_MIDI' }), 'Après-midi');
  assert.equal(libelleCreneau({ ...planif, creneau: 'JOURNEE' }), 'Journée');
  assert.equal(libelleCreneau({ ...planif, heureFin: null }), 'Journée', 'heures incomplètes : la journée');
  // Sous TZ=Pacific/Gambier (UTC-9), une lecture locale afficherait le 19.
  assert.equal(joursPlanifies(planif), 'mar. 20-10-2026');
  assert.equal(joursPlanifies({ ...planif, dateFin: '2026-10-22T00:00:00.000Z' }), 'du 20-10-2026 au 22-10-2026');
});

// Lot « Intervention d'une affaire annulée » (réponse 4 de Nelson du 05-12-2026 et précisions du même jour ; cadrage v2,
// section « Écrans ») : l'intervention dont l'affaire est annulée porte la mention « Affaire annulée » et sa note ; seule son
// annulation reste offerte (sauf terminée, aucune action) ; le serveur refuse le reste (409).
test('interventionDAffaireAnnulee : seule une affaire au statut ANNULE la désigne', () => {
  assert.equal(interventionDAffaireAnnulee({ chantier: { statut: 'ANNULE' } }), true);
  // Lectures écartées : un chantier clôturé ou en cours, et une intervention sans affaire, ne sont pas « annulés ».
  assert.equal(interventionDAffaireAnnulee({ chantier: { statut: 'TERMINE' } }), false);
  assert.equal(interventionDAffaireAnnulee({ chantier: { statut: 'EN_COURS' } }), false);
  assert.equal(interventionDAffaireAnnulee({ chantier: { statut: null } }), false);
  assert.equal(interventionDAffaireAnnulee({ chantier: null }), false);
  assert.equal(interventionDAffaireAnnulee({}), false);
});

test('actionsDeStatut : pour une intervention d’une affaire annulée, la seule annulation ; sinon, les actions inchangées', () => {
  const planifier = { statut: 'PLANIFIEE', libelle: 'Planifier' };
  const demarrer = { statut: 'EN_COURS', libelle: 'Démarrer' };
  const terminer = { statut: 'TERMINEE', libelle: 'Terminer' };
  const annuler = { statut: 'ANNULEE', libelle: 'Annuler' };
  // Ni « Planifier », ni « Démarrer », ni « Terminer » : « Annuler » seul.
  assert.deepEqual(actionsDeStatut([planifier, annuler], true), [annuler]);
  assert.deepEqual(actionsDeStatut([demarrer, annuler], true), [annuler]);
  assert.deepEqual(actionsDeStatut([terminer, annuler], true), [annuler]);
  // Le technicien n'annule pas : ses seules actions (démarrer, terminer) disparaissent toutes.
  assert.deepEqual(actionsDeStatut([demarrer], true), []);
  // Terminée : aucune transition, donc aucune action.
  assert.deepEqual(actionsDeStatut([], true), []);
  // Affaire non annulée : toutes les actions, dans leur ordre.
  assert.deepEqual(actionsDeStatut([planifier, annuler], false), [planifier, annuler]);
  assert.deepEqual(actionsDeStatut([terminer, annuler], false), [terminer, annuler]);
});

test('noteAffaireAnnulee : la note dit ce qui reste possible, l’annulation pour une intervention ouverte, rien pour une intervention terminée', () => {
  const ouverte = 'L’affaire de cette intervention est annulée : elle ne se planifie, ne se démarre ni ne se termine plus, et ne reçoit plus ni compte rendu, ni signature, ni heures, ni matériel. Seule son annulation reste possible.';
  const terminee = 'L’affaire de cette intervention est annulée : elle ne reçoit plus ni compte rendu, ni signature, ni heures, ni matériel, ni marque « à suivre », ni envoi.';
  for (const statut of ['A_PLANIFIER', 'PLANIFIEE', 'EN_COURS']) assert.equal(noteAffaireAnnulee(statut), ouverte, statut);
  assert.equal(noteAffaireAnnulee('TERMINEE'), terminee);
  // Une intervention terminée ne s'annule plus : sa note ne propose pas l'annulation.
  assert.equal(noteAffaireAnnulee('TERMINEE').includes('annulation'), false);
});
