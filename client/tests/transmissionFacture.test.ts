// Lot K-2d : transmission d'une facture ou d'un avoir émis faite hors d'Iris, notée avec sa date et son canal, règles d'affichage
// du client (client/src/lib/transmissionFacture.ts). Réponse de Nelson du 22-12-2026 (10:34:07 UTC) à Q-981-5, mot pour mot :
// « Oui, date et canal » ; huit choix du commentaire 7953976007 de #980 (liste fermée des canaux, choix 1 ; annulation motivée,
// la transmission restant visible et barrée ; avertissement à confirmer, choix 6) ; pastille « après le jour d'émission »
// (section 7, point 6, de l'avis de l'expert-comptable sur #986).
//
// Ce fichier doit être inscrit au script `test:unit` de client/package.json, sans quoi il n'est pas lancé (demande faite à Claude
// Code : le rédacteur des tests ne modifie pas package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : une date lue
// au fuseau du processus, et non au fuseau de la société, y changerait de jour ou d'heure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CANAUX_TRANSMISSION, CODE_AVERTISSEMENT_A_CONFIRMER, LIBELLES_CANAL_TRANSMISSION, MOTIF_ANNULATION_MAX, MOTIF_ANNULATION_MIN,
  OPTIONS_CANAL_TRANSMISSION, PASTILLE_APRES_EMISSION, RAPPEL_DOUBLE_TRANSMISSION, libelleAnnulationTransmission, libelleTransmission,
  motifAnnulationValide, type CanalTransmission,
  LIBELLE_CHAMP_RAISON_AVERTISSEMENT, RAISON_AVERTISSEMENT_MAX, RAISON_AVERTISSEMENT_MIN, REFUS_RAISON_AVERTISSEMENT_ECRAN,
  libelleRaisonAvertissement, raisonAvertissementValide,
} from '../src/lib/transmissionFacture.ts';

// --- Source du serveur, pour vérifier que l'écran et l'API disent la même chose ---
const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const SOURCE_SERVEUR = readFileSync(path.join(racineServeur, 'src/domaines/factures/transmissions.ts'), 'utf8');
const COMPOSANT = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src/components/TransmissionsFacture.tsx'), 'utf8');
const constanteServeur = (nom: string): string => {
  const trouve = SOURCE_SERVEUR.match(new RegExp(`export const ${nom} = '([^']*)'`));
  assert.ok(trouve, `constante ${nom} introuvable dans server/src/domaines/factures/transmissions.ts`);
  return trouve[1];
};

test('K-2d, choix 1 : la liste fermée des canaux est celle du serveur, dans le même ordre, et chaque canal a son libellé en français', () => {
  const ligneServeur = SOURCE_SERVEUR.match(/export const CANAUX_TRANSMISSION = \[([^\]]*)\] as const;/);
  assert.ok(ligneServeur, 'liste des canaux introuvable côté serveur');
  const canauxServeur = [...ligneServeur[1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...CANAUX_TRANSMISSION], canauxServeur);
  assert.deepEqual([...CANAUX_TRANSMISSION], ['PLATEFORME_AGREEE', 'CHORUS_PRO', 'COURRIER', 'REMISE_EN_MAIN_PROPRE', 'COURRIEL_HORS_IRIS']);
  assert.deepEqual(LIBELLES_CANAL_TRANSMISSION, {
    PLATEFORME_AGREEE: 'plateforme agréée',
    CHORUS_PRO: 'Chorus Pro',
    COURRIER: 'courrier',
    REMISE_EN_MAIN_PROPRE: 'remise en main propre',
    // Le courriel noté ici est envoyé hors d'Iris : le libellé le dit, pour ne pas le confondre avec l'envoi par Iris.
    COURRIEL_HORS_IRIS: 'courriel envoyé hors d’Iris',
  });
  // Le refus du serveur (canal absent ou inconnu) énumère les mêmes libellés, dans le même ordre : l'écran et le refus
  // nomment les canaux de la même façon.
  const libelles = CANAUX_TRANSMISSION.map((canal) => LIBELLES_CANAL_TRANSMISSION[canal]);
  assert.equal(constanteServeur('REFUS_CANAL_TRANSMISSION'),
    `Choisissez le canal de la transmission : ${libelles.slice(0, -1).join(', ')} ou ${libelles.at(-1)}.`);
});

test('K-2d, choix 1 : la liste de choix reprend chaque canal avec une majuscule initiale, sans changer le reste du libellé', () => {
  assert.deepEqual(OPTIONS_CANAL_TRANSMISSION, [
    { valeur: 'PLATEFORME_AGREEE', libelle: 'Plateforme agréée' },
    { valeur: 'CHORUS_PRO', libelle: 'Chorus Pro' },
    { valeur: 'COURRIER', libelle: 'Courrier' },
    { valeur: 'REMISE_EN_MAIN_PROPRE', libelle: 'Remise en main propre' },
    // « d’Iris » garde sa majuscule et son apostrophe typographique : seule l'initiale change.
    { valeur: 'COURRIEL_HORS_IRIS', libelle: 'Courriel envoyé hors d’Iris' },
  ]);
});

test('K-2d, choix 6 : le code de la réponse 409 qui demande de confirmer l’avertissement est celui du serveur', () => {
  assert.equal(CODE_AVERTISSEMENT_A_CONFIRMER, 'AVERTISSEMENT_A_CONFIRMER');
  assert.equal(CODE_AVERTISSEMENT_A_CONFIRMER, constanteServeur('CODE_AVERTISSEMENT_A_CONFIRMER'));
});

test('K-2d : la pastille d’une transmission notée après le jour de l’émission (avis de l’expert-comptable sur #986, section 7, point 6)', () => {
  assert.equal(PASTILLE_APRES_EMISSION, 'Transmise après le jour de son émission');
});

// N-989-7 de l'avis de l'expert-comptable sur #989 (BOI-TVA-DECLA-30-20-30-20 § 120 : « veiller à ne pas envoyer accidentellement
// des duplicatas » ; guide pratique de la DGFiP, réponse 15) : quand la pièce a déjà une transmission non annulée, le panneau
// rappelle qu'une seconde transmission est un double. Texte de l'avis, mot pour mot (apostrophe typographique). Le panneau le prend
// de la bibliothèque, sans le réécrire, au-dessus du formulaire de saisie ; il ne s'affiche que s'il reste une transmission non
// annulée (le parcours factures-transmissions.spec.ts le vérifie dans le navigateur). Lectures écartées : un rappel affiché dès
// la première saisie, ou encore affiché quand la seule transmission est annulée (compter les transmissions annulées).
test('K-2d, N-989-7 : le rappel des doubles dit qu’une seconde transmission est un double, à présenter comme « duplicata », « copie » ou « copie de continuité », et le panneau ne le montre que si une transmission non annulée existe', () => {
  assert.equal(RAPPEL_DOUBLE_TRANSMISSION, 'Cette pièce a déjà une transmission notée : une seconde transmission est un double, à présenter au client comme « duplicata », « copie » ou « copie de continuité », et non comme une nouvelle facture.');
  assert.ok(!RAPPEL_DOUBLE_TRANSMISSION.includes('\''), 'apostrophe typographique');
  assert.equal(COMPOSANT.split('{RAPPEL_DOUBLE_TRANSMISSION}').length, 2, 'le panneau affiche le rappel une fois, depuis la bibliothèque');
  assert.ok(!COMPOSANT.includes('copie de continuité'), 'le panneau ne réécrit pas le texte');
  assert.match(COMPOSANT, /\{transmissions\?\.some\(\(transmission\) => !transmission\.annulation\) && <p [^>]*>\{RAPPEL_DOUBLE_TRANSMISSION\}<\/p>\}/,
    'condition : une transmission non annulée');
});

// N-989-8 de l'avis de l'expert-comptable sur #989, option (a) retenue par Claude Code (choix d'affichage par défaut, à
// confirmer) : la date de la transmission n'est plus préremplie au jour ; sans date, le panneau refuse avant tout appel au
// serveur ; après une saisie réussie, canal et date sont vidés. Lectures écartées : la date du jour proposée par défaut (une remise
// de la veille saisie distraitement serait datée du jour, sans signal) ; la date gardée d'une saisie à la suivante. Le parcours
// factures-transmissions.spec.ts le vérifie dans le navigateur (champ vide, refus sans requête, champs vidés).
test('K-2d, N-989-8 : la date de la transmission est vide par défaut, exigée avant l’appel au serveur, et vidée après une saisie réussie', () => {
  assert.match(COMPOSANT, /const \[date, setDate\] = useState\(''\);/, 'date vide par défaut');
  assert.ok(!COMPOSANT.includes('companyDateInputValue'), 'aucune date du jour proposée');
  const refus = 'if (!date.trim()) { setErreur(\'Indiquez la date de la transmission (JJ-MM-AAAA).\'); return; }';
  const appel = 'const resultat = await envoyer(`/factures/${encodeURIComponent(factureId)}/transmissions`';
  assert.ok(COMPOSANT.includes(refus), 'refus sans date');
  assert.ok(COMPOSANT.indexOf(refus) < COMPOSANT.indexOf(appel), 'le refus précède l’appel au serveur');
  assert.match(COMPOSANT, /setCanal\(''\);\n\s*setDate\(''\);\n\s*setSucces\(`Transmission de \$\{libellePiece\} notée\.`\);/, 'canal et date vidés après la saisie');
});

test('K-2d : une transmission se lit « Transmise le JJ-MM-AAAA par <canal> ; notée le JJ-MM-AAAA HH:MM par <auteur> », la date de transmission telle que saisie et l’heure de saisie au fuseau de la société', () => {
  // Saisie le 21-12-2026 à 23:30 UTC, soit le 22-12-2026 à 00:30 à Paris (UTC+1 en hiver). Lectures écartées : l'heure UTC
  // (« 21-12-2026 23:30 »), le fuseau du processus Pacific/Gambier (« 21-12-2026 14:30 »), le format à barres obliques
  // (« 22/12/2026 »), le jour de transmission relu comme un instant au fuseau du processus (« 20-12-2026 »).
  const courrier = { canal: 'COURRIER' as const, dateTransmission: '2026-12-21', auteurNom: 'TEST Alice Martin', createdAt: '2026-12-21T23:30:00.000Z' };
  assert.equal(libelleTransmission(courrier, 'Europe/Paris'),
    'Transmise le 21-12-2026 par courrier ; notée le 22-12-2026 00:30 par TEST Alice Martin');
  // Même saisie à Tahiti (UTC−10) : le jour de la transmission ne bouge pas, l'heure de saisie suit le fuseau de la société.
  assert.equal(libelleTransmission(courrier, 'Pacific/Tahiti'),
    'Transmise le 21-12-2026 par courrier ; notée le 21-12-2026 13:30 par TEST Alice Martin');
  // Chaque canal en minuscules dans la phrase (le libellé de la liste de choix porte, lui, une majuscule).
  const attendus: Record<CanalTransmission, string> = {
    PLATEFORME_AGREEE: 'par plateforme agréée',
    CHORUS_PRO: 'par Chorus Pro',
    COURRIER: 'par courrier',
    REMISE_EN_MAIN_PROPRE: 'par remise en main propre',
    COURRIEL_HORS_IRIS: 'par courriel envoyé hors d’Iris',
  };
  for (const canal of CANAUX_TRANSMISSION) {
    assert.equal(libelleTransmission({ ...courrier, canal }, 'Europe/Paris'),
      `Transmise le 21-12-2026 ${attendus[canal]} ; notée le 22-12-2026 00:30 par TEST Alice Martin`, canal);
  }
  // Un 1er janvier et une heure d'été (UTC+2) : ni décalage d'un jour, ni d'une heure.
  assert.equal(libelleTransmission({ canal: 'CHORUS_PRO', dateTransmission: '2027-01-01', auteurNom: 'TEST Bruno', createdAt: '2027-07-14T21:59:00.000Z' }, 'Europe/Paris'),
    'Transmise le 01-01-2027 par Chorus Pro ; notée le 14-07-2027 23:59 par TEST Bruno');
});

test('K-2d : un canal que l’écran ne connaît pas s’affiche par son code, jamais par « undefined »', () => {
  const inconnu = { canal: 'FAX' as unknown as CanalTransmission, dateTransmission: '2026-12-21', auteurNom: 'TEST Alice', createdAt: '2026-12-21T10:00:00.000Z' };
  assert.equal(libelleTransmission(inconnu, 'Europe/Paris'), 'Transmise le 21-12-2026 par FAX ; notée le 21-12-2026 11:00 par TEST Alice');
});

test('K-2d : une annulation se lit « Annulée le JJ-MM-AAAA HH:MM par <auteur> : <motif> », à l’heure du fuseau de la société', () => {
  // Annulée le 30-06-2026 à 22:15 UTC, soit le 01-07-2026 à 00:15 à Paris (UTC+2 en été). Lectures écartées : l'heure UTC
  // (« 30-06-2026 22:15 »), le fuseau du processus (« 30-06-2026 13:15 »), l'heure d'hiver appliquée toute l'année (« 23:15 »).
  const annulation = { motif: 'TEST Saisie en double', le: '2026-06-30T22:15:00.000Z', parNom: 'TEST Bruno Petit' };
  assert.equal(libelleAnnulationTransmission(annulation, 'Europe/Paris'), 'Annulée le 01-07-2026 00:15 par TEST Bruno Petit : TEST Saisie en double');
  assert.equal(libelleAnnulationTransmission(annulation, 'America/Martinique'), 'Annulée le 30-06-2026 18:15 par TEST Bruno Petit : TEST Saisie en double');
});

test('K-2d : le motif d’une annulation est rendu sans ses espaces de bord, et accepté de 3 à 500 caractères comptés en points de code (même règle que le serveur)', () => {
  assert.equal(MOTIF_ANNULATION_MIN, 3);
  assert.equal(MOTIF_ANNULATION_MAX, 500);
  // Le serveur applique texteSansControle(motif, 3, 500) : mêmes bornes que l'écran.
  assert.match(SOURCE_SERVEUR, /const motif = texteSansControle\(\(req\.body \?\? \{\}\)\.motif, 3, 500\);/);
  assert.equal(motifAnnulationValide('abc'), 'abc');
  assert.equal(motifAnnulationValide('   Saisie en double  '), 'Saisie en double');
  // Bornes comptées après retrait des espaces : « ab » entouré d'espaces reste trop court (lecture écartée : longueur brute).
  assert.equal(motifAnnulationValide('  ab  '), null);
  assert.equal(motifAnnulationValide('ab'), null);
  assert.equal(motifAnnulationValide(''), null);
  assert.equal(motifAnnulationValide('     '), null);
  assert.equal(motifAnnulationValide('é'.repeat(500)), 'é'.repeat(500));
  assert.equal(motifAnnulationValide('é'.repeat(501)), null);
  // Points de code et non unités UTF-16 (lecture écartée : `.length`) : 500 émojis font 1 000 unités, et passent ; 2 émojis
  // font 4 unités, et ne suffisent pas.
  assert.equal(motifAnnulationValide('😀'.repeat(500)), '😀'.repeat(500));
  assert.equal(motifAnnulationValide('😀'.repeat(501)), null);
  assert.equal(motifAnnulationValide('😀😀'), null);
  // 500 caractères utiles entourés d'espaces : acceptés, les espaces ne comptent pas.
  assert.equal(motifAnnulationValide(`  ${'a'.repeat(500)}  `), 'a'.repeat(500));
});

test('K-2d : un motif qui porte un caractère de contrôle ou de format (retour à la ligne, tabulation, espace sans chasse) est refusé', () => {
  for (const motif of ['Saisie\nen double', 'Saisie\ten double', 'Saisie\u0007en double', 'Saisie\u200ben double', 'Saisie\u00aden double', 'Saisie\u202een double']) {
    assert.equal(motifAnnulationValide(motif), null, JSON.stringify(motif));
  }
  // Une espace insécable (Zs, et non Cc ni Cf) et les lettres accentuées restent permises.
  assert.equal(motifAnnulationValide('Saisie\u00a0en double, erronée'), 'Saisie\u00a0en double, erronée');
});

// ---------------------------------------------------------------------------------------------------------------------------
// Lot K-2e : raison obligatoire quand un avertissement de transmission est confirmé. Réponse de Nelson du 22-12-2026 à
// 18:25:20 UTC à Q-989-1, carte « Exiger une raison quand un avertissement de transmission est confirmé ? », mot pour mot :
// « Oui, une raison obligatoire » ; option (c) de l'avis de l'expert-comptable sur #989 (N-989-6) : « une précision obligatoire,
// de 3 à 500 caractères, gardée avec la transmission et conservée de même ». Textes du champ et des refus : D2 du cadrage (choix
// par défaut, à confirmer, à relire par l'expert-comptable).
// ---------------------------------------------------------------------------------------------------------------------------

// L'écran et le serveur appliquent les mêmes bornes (3 à 500) et la même règle (texteSansControle) ; le refus du serveur les nomme.
// Lectures écartées : une borne de l'écran qui différerait de celle du serveur (l'écran laisserait partir une raison que le
// serveur refuse, ou l'inverse) ; un libellé sans « (obligatoire) » ; l'apostrophe droite.
test('K-2e : bornes de la raison (3 à 500) et textes du champ et des refus, identiques côté écran et côté serveur', () => {
  assert.equal(RAISON_AVERTISSEMENT_MIN, 3);
  assert.equal(RAISON_AVERTISSEMENT_MAX, 500);
  assert.match(SOURCE_SERVEUR, /const raisonAvertissement = avertissement \? texteSansControle\(raisonEnvoyee, 3, 500\) : null;/,
    'le serveur contrôle la raison par texteSansControle, de 3 à 500 caractères, avec l’avertissement seulement');
  assert.equal(LIBELLE_CHAMP_RAISON_AVERTISSEMENT, 'Raison de la transmission malgré l’avertissement (obligatoire)');
  assert.equal(REFUS_RAISON_AVERTISSEMENT_ECRAN, 'La raison doit compter de 3 à 500 caractères, sans caractère de contrôle.');
  assert.equal(constanteServeur('REFUS_RAISON_AVERTISSEMENT'),
    'Indiquez la raison de la transmission malgré l’avertissement (3 à 500 caractères, sans caractère de contrôle).');
  for (const texte of [LIBELLE_CHAMP_RAISON_AVERTISSEMENT, REFUS_RAISON_AVERTISSEMENT_ECRAN, constanteServeur('REFUS_RAISON_AVERTISSEMENT')]) {
    assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);
  }
});

// Même règle que le serveur (texteSansControle) et que le motif d'une annulation : espaces de bord retirés, 3 à 500 caractères
// comptés en points de code. Lectures écartées : une longueur brute (« ␣␣ab␣␣ » admise) ; `.length` en unités UTF-16 (500 émojis
// refusés, deux émojis admis) ; une borne haute de 255 ; une raison tronquée au lieu d'être refusée ; les espaces gardés.
test('K-2e : la raison est rendue sans ses espaces de bord, et acceptée de 3 à 500 caractères comptés en points de code', () => {
  assert.equal(raisonAvertissementValide('abc'), 'abc');
  assert.equal(raisonAvertissementValide('   Plateforme du client indisponible  '), 'Plateforme du client indisponible');
  for (const raison of ['', '   ', 'ab', '  ab  ', '😀😀']) assert.equal(raisonAvertissementValide(raison), null, JSON.stringify(raison));
  assert.equal(raisonAvertissementValide('😀😀😀'), '😀😀😀');
  assert.equal(raisonAvertissementValide('é'.repeat(500)), 'é'.repeat(500));
  assert.equal(raisonAvertissementValide('é'.repeat(501)), null);
  assert.equal(raisonAvertissementValide('😀'.repeat(500)), '😀'.repeat(500));
  assert.equal(raisonAvertissementValide('😀'.repeat(501)), null);
  assert.equal(raisonAvertissementValide(`  ${'a'.repeat(500)}  `), 'a'.repeat(500));
});

// Sans caractère de contrôle ni de format (\p{Cc}, \p{Cf}), comme le serveur : retour à la ligne (le champ de l'écran tient sur
// une ligne ; envoyé à l'API, il est refusé), tabulation, sonnerie, espace sans chasse, trait d'union conditionnel, inversion de sens.
// Une espace insécable (Zs) et les lettres accentuées restent permises.
test('K-2e : une raison qui porte un caractère de contrôle ou de format est refusée ; espace insécable et accents permis', () => {
  for (const raison of ['Plateforme\nindisponible', 'Plateforme\r\nindisponible', 'Plateforme\tindisponible', 'Plateforme\u0007indisponible', 'Plateforme\u200bindisponible', 'Plateforme\u00adindisponible', 'Plateforme\u202eindisponible']) {
    assert.equal(raisonAvertissementValide(raison), null, JSON.stringify(raison));
  }
  assert.equal(raisonAvertissementValide('Plateforme\u00a0indisponible, facture rejetée'), 'Plateforme\u00a0indisponible, facture rejetée');
  // Un retour à la ligne final est un espace de bord : retiré, la raison passe.
  assert.equal(raisonAvertissementValide('Plateforme indisponible\n'), 'Plateforme indisponible');
});

// Liste des transmissions : la raison suit l'avertissement confirmé, « Raison de la transmission malgré l’avertissement : … »,
// telle qu'enregistrée (le parcours factures-transmissions.spec.ts le vérifie dans le navigateur).
test('K-2e : la raison d’une transmission notée se lit « Raison de la transmission malgré l’avertissement : <raison> »', () => {
  assert.equal(libelleRaisonAvertissement('TEST Plateforme du client indisponible'), 'Raison de la transmission malgré l’avertissement : TEST Plateforme du client indisponible');
  assert.equal(libelleRaisonAvertissement('😀😀😀'), 'Raison de la transmission malgré l’avertissement : 😀😀😀');
});
