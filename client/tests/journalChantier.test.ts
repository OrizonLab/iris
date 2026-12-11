import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changementAffaire, clientLisible, titreEntreeJournal } from '../src/lib/journalChantier.ts';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JournalClient, LIBELLES_ACTION_CLIENT, type EntreeJournalClient } from '../src/components/JournalClient.tsx';
import { CompanyTimezoneContext } from '../src/companyTimezoneContext.ts';

test('titre des entrées : saisies Travaux et changement de client', () => {
  assert.equal(titreEntreeJournal({ cible: 'ACHAT', action: 'CORRECTION' }), 'Achat — correction');
  assert.equal(titreEntreeJournal({ cible: 'HEURE', action: 'ARCHIVAGE' }), 'Heures — archivage');
  assert.equal(titreEntreeJournal({ cible: 'CHANTIER', action: 'CHANGEMENT_CLIENT' }), 'Client de l’affaire — changement');
  assert.notEqual(changementAffaire({ cible: 'CHANTIER', action: 'CHANGEMENT_CLIENT' }), null);
  assert.equal(changementAffaire({ cible: 'ACHAT', action: 'CHANGEMENT_CLIENT' }), null);
  assert.equal(changementAffaire({ cible: 'CHANTIER', action: 'CORRECTION' }), null);
});

test('un côté du changement : la fiche, et le libellé de l’affaire s’il en diffère', () => {
  assert.equal(clientLisible({ clientId: 'a', raisonSociale: 'Société A', libelle: 'Société A' }), 'Société A');
  assert.equal(clientLisible({ clientId: 'a', raisonSociale: 'Société A', libelle: 'Ancien nom' }), 'Société A (libellé de l’affaire : « Ancien nom »)');
  assert.equal(clientLisible({ clientId: null, raisonSociale: null, libelle: 'Libellé libre' }), 'aucune fiche client liée (libellé de l’affaire : « Libellé libre »)');
  assert.equal(clientLisible(null), 'aucune fiche client liée');
});

// #181 : réattributions du titulaire et du commercial, et case « Encaissé », au journal de la fiche.
test('les changements de titulaire, de commercial et d’encaissement se lisent des deux côtés', () => {
  assert.equal(titreEntreeJournal({ cible: 'CHANTIER', action: 'CHANGEMENT_TITULAIRE' }), 'Titulaire — réattribution');
  assert.equal(titreEntreeJournal({ cible: 'CHANTIER', action: 'CHANGEMENT_COMMERCIAL' }), 'Commercial — réattribution');
  assert.equal(titreEntreeJournal({ cible: 'CHANTIER', action: 'CHANGEMENT_ENCAISSEMENT' }), 'Encaissement — changement');
  assert.deepEqual(changementAffaire({ cible: 'CHANTIER', action: 'CHANGEMENT_TITULAIRE', avant: { responsableId: 'a', nom: 'Alice' }, apres: { responsableId: 'b', nom: 'Bruno' } }), { avant: 'Alice', apres: 'Bruno' });
  assert.deepEqual(changementAffaire({ cible: 'CHANTIER', action: 'CHANGEMENT_COMMERCIAL', avant: { commercialId: null, nom: null }, apres: { commercialId: 'c', nom: null } }), { avant: 'aucun commercial', apres: 'compte supprimé' });
  assert.deepEqual(changementAffaire({ cible: 'CHANTIER', action: 'CHANGEMENT_ENCAISSEMENT', avant: { encaisse: false, dateEncaissement: null }, apres: { encaisse: true, dateEncaissement: '2026-10-21T08:00:00.000Z' } }), { avant: 'Non encaissé', apres: 'Encaissé' });
  assert.deepEqual(changementAffaire({ cible: 'CHANTIER', action: 'CHANGEMENT_CLIENT', avant: { raisonSociale: 'A', libelle: 'A' }, apres: { raisonSociale: 'B', libelle: 'B' } }), { avant: 'A', apres: 'B' });
  // Une saisie Travaux n'est pas un changement de l'affaire, même avec un nom d'action voisin.
  assert.equal(changementAffaire({ cible: 'ACHAT', action: 'CORRECTION' }), null);
  assert.equal(changementAffaire({ cible: 'ACHAT', action: 'CHANGEMENT_TITULAIRE' }), null);
  assert.equal(titreEntreeJournal({ cible: 'HEURE', action: 'CHANGEMENT_TITULAIRE' }), 'Heures — changement_titulaire');
});

// Lot AG-b (décision de Nelson du 26-11-2026, « 1. A ») : la clôture et la réouverture s'inscrivent au journal de la fiche
// (entrée CHANTIER CHANGEMENT_STATUT, avant et après { statut, dateFin }, dateFin en ISO ou null). Cadrage, périmètre 2 :
// titre « Statut — changement », chaque côté « <libellé du statut> » ou « <libellé>, date de fin JJ-MM-AAAA » (« Terminé,
// date de fin 26-11-2026 », « En cours »). Les tests unitaires tournent sous TZ=Pacific/Gambier (UTC−9) : une date de fin
// convertie dans le fuseau local (minuit UTC → la veille au soir) ou affichée en ISO se voit.
test('le changement de statut se lit des deux côtés : libellé du statut en français, date de fin en JJ-MM-AAAA', () => {
  const statut = (avant: unknown, apres: unknown) => changementAffaire({ cible: 'CHANTIER', action: 'CHANGEMENT_STATUT', avant, apres });
  assert.equal(titreEntreeJournal({ cible: 'CHANTIER', action: 'CHANGEMENT_STATUT' }), 'Statut — changement');
  // Clôture d'un chantier en cours sans date de fin : la date posée se lit après. Écarte le code brut (« TERMINE »), la
  // date ISO (« 2026-11-26 ») et une date sans le statut.
  assert.deepEqual(statut({ statut: 'EN_COURS', dateFin: null }, { statut: 'TERMINE', dateFin: '2026-11-26T00:00:00.000Z' }), { avant: 'En cours', apres: 'Terminé, date de fin 26-11-2026' });
  // Réouverture : la date de fin, gardée, se lit des deux côtés.
  assert.deepEqual(statut({ statut: 'TERMINE', dateFin: '2026-10-15T00:00:00.000Z' }, { statut: 'EN_COURS', dateFin: '2026-10-15T00:00:00.000Z' }), { avant: 'Terminé, date de fin 15-10-2026', apres: 'En cours, date de fin 15-10-2026' });
  // Reclôture par l'administration d'un chantier terminé sans date de fin (C4 du contrôle de mode 1) : même statut, la date
  // seule change.
  assert.deepEqual(statut({ statut: 'TERMINE', dateFin: null }, { statut: 'TERMINE', dateFin: '2025-12-15T00:00:00.000Z' }), { avant: 'Terminé', apres: 'Terminé, date de fin 15-12-2025' });
  // Date-seule à minuit UTC, un 1er janvier : lue sur ses dix premiers caractères, elle reste le 01-01-2026 ; une
  // conversion dans le fuseau local (UTC−9) donnerait le 31-12-2025.
  assert.deepEqual(statut({ statut: 'EN_COURS', dateFin: '2026-01-01T00:00:00.000Z' }, { statut: 'TERMINE', dateFin: '2026-01-01T00:00:00.000Z' }), { avant: 'En cours, date de fin 01-01-2026', apres: 'Terminé, date de fin 01-01-2026' });
  // Dernier jour d'un mois de 31 jours, fin d'année : ni décalage, ni inversion du jour et du mois.
  assert.equal(statut({ statut: 'EN_COURS', dateFin: null }, { statut: 'TERMINE', dateFin: '2026-12-31T00:00:00.000Z' })?.apres, 'Terminé, date de fin 31-12-2026');
  // Libellé partagé avec la fiche et Administration > Chantiers (statutsChantier.ts) : « Annulé ».
  assert.equal(statut({ statut: 'ANNULE', dateFin: null }, { statut: 'ANNULE', dateFin: null })?.avant, 'Annulé');
});

// Statut inconnu de la liste des libellés : rendu tel quel, plutôt que masqué (règle de libelleStatutChantier, lot V,
// #390, #392), avec sa date de fin. Instantané sans statut, ou absent : une phrase lisible, jamais « undefined » ni « null »
// (le texte de repli n'est pas fixé par le cadrage). Une entrée CHANGEMENT_STATUT d'une autre cible (le journal des
// interventions emploie la même action) n'est pas un changement de l'affaire.
test('statut inconnu, instantané incomplet, autre cible : le changement de statut reste lisible et réservé à la cible CHANTIER', () => {
  const statut = (avant: unknown, apres: unknown) => changementAffaire({ cible: 'CHANTIER', action: 'CHANGEMENT_STATUT', avant, apres });
  assert.deepEqual(statut({ statut: 'SUSPENDU', dateFin: null }, { statut: 'SUSPENDU', dateFin: '2026-02-01T00:00:00.000Z' }), { avant: 'SUSPENDU', apres: 'SUSPENDU, date de fin 01-02-2026' });
  // Clé héritée d'un objet : rendue telle quelle, et non une fonction convertie en texte.
  assert.equal(statut({ statut: 'toString', dateFin: null }, null)?.avant, 'toString');
  for (const incomplet of [null, undefined, {}, { dateFin: null }, { statut: null, dateFin: null }, 'TERMINE']) {
    const lu = statut(incomplet, incomplet);
    assert.ok(lu, `instantané ${JSON.stringify(incomplet)} : un changement lisible`);
    for (const cote of [lu.avant, lu.apres]) {
      assert.ok(cote.trim().length > 0, `instantané ${JSON.stringify(incomplet)} : côté non vide`);
      assert.doesNotMatch(cote, /undefined|null|NaN|\[object/, `instantané ${JSON.stringify(incomplet)} : ${cote}`);
    }
  }
  assert.equal(changementAffaire({ cible: 'INTERVENTION', action: 'CHANGEMENT_STATUT', avant: { statut: 'PLANIFIEE' }, apres: { statut: 'EN_COURS' } }), null);
  assert.equal(changementAffaire({ cible: 'CONTRAT', action: 'CHANGEMENT_STATUT', avant: { statut: 'TERMINE', dateFin: null }, apres: { statut: 'EN_COURS', dateFin: null } }), null);
  assert.notEqual(titreEntreeJournal({ cible: 'INTERVENTION', action: 'CHANGEMENT_STATUT' }), 'Statut — changement');
});

// Lot AG-c (décision de Nelson du 28-11-2026, « 1. Oui ») : l'annulation d'une affaire par son devis s'inscrit au journal de
// la fiche (entrée CHANTIER CHANGEMENT_STATUT, avant { statut, dateFin } lu sous le verrou, après { statut: 'ANNULE', dateFin }
// inchangée). Cadrage AG-c v2, choix par défaut, à confirmer (N3) : titre « Statut — changement » inchangé ; le côté
// « après » se lit « Annulé » ou « Annulé, date de fin JJ-MM-AAAA ». Écarte le code brut (« ANNULE »), la date ISO, et une
// date convertie dans le fuseau local (UTC−9 : minuit UTC d'un 1er janvier deviendrait le 31-12).
test('l’annulation par le devis se lit des deux côtés : « En cours » ou « Terminé, date de fin JJ-MM-AAAA » avant, « Annulé » à la même date après', () => {
  const annulation = (avant: unknown, apres: unknown) => ({ cible: 'CHANTIER', action: 'CHANGEMENT_STATUT', avant, apres });
  assert.equal(titreEntreeJournal(annulation({ statut: 'EN_COURS', dateFin: null }, { statut: 'ANNULE', dateFin: null })), 'Statut — changement');
  // Chantier en cours, sans date de fin.
  assert.deepEqual(changementAffaire(annulation({ statut: 'EN_COURS', dateFin: null }, { statut: 'ANNULE', dateFin: null })), { avant: 'En cours', apres: 'Annulé' });
  // Chantier en cours avec une date de fin saisie : gardée, lue des deux côtés.
  assert.deepEqual(changementAffaire(annulation({ statut: 'EN_COURS', dateFin: '2025-12-15T00:00:00.000Z' }, { statut: 'ANNULE', dateFin: '2025-12-15T00:00:00.000Z' })), { avant: 'En cours, date de fin 15-12-2025', apres: 'Annulé, date de fin 15-12-2025' });
  // Chantier terminé (cadrage v2, T1) : « Terminé, date de fin X » → « Annulé, date de fin X ».
  assert.deepEqual(changementAffaire(annulation({ statut: 'TERMINE', dateFin: '2026-10-15T00:00:00.000Z' }, { statut: 'ANNULE', dateFin: '2026-10-15T00:00:00.000Z' })), { avant: 'Terminé, date de fin 15-10-2026', apres: 'Annulé, date de fin 15-10-2026' });
  // Terminé sans date de fin : sans date des deux côtés.
  assert.deepEqual(changementAffaire(annulation({ statut: 'TERMINE', dateFin: null }, { statut: 'ANNULE', dateFin: null })), { avant: 'Terminé', apres: 'Annulé' });
  // Un 1er janvier à minuit UTC reste le 01-01-2026 sous UTC−9.
  assert.equal(changementAffaire(annulation({ statut: 'TERMINE', dateFin: '2026-01-01T00:00:00.000Z' }, { statut: 'ANNULE', dateFin: '2026-01-01T00:00:00.000Z' }))?.apres, 'Annulé, date de fin 01-01-2026');
});

// ---------------------------------------------------------------------------
// Journal des clients (réponse 3 de Nelson du 05-12-2026) : bloc « Journal » de la fiche client, ses libellés, la date
// (JJ-MM-AAAA) et l'heure au fuseau de la société, l'auteur ; texte vide et message d'échec. Rendu statique du composant
// (react-dom/server), sous TZ=Pacific/Gambier (UTC−9) : une date lue au fuseau du poste ou en UTC serait fausse.
// ---------------------------------------------------------------------------
// tsx lit tsconfig.json, qui ne renvoie qu'à tsconfig.app.json (jsx react-jsx) : il compile le JSX du composant en mode classique
// (React.createElement), d'où React exposé en global pour ce seul rendu ; Vite, lui, garde le mode automatique.
(globalThis as { React?: typeof React }).React = React;
const rendreJournalClient = (fuseau: string, props: { entrees: EntreeJournalClient[]; erreur: boolean; sites?: { id: string; nom: string }[] }) =>
  renderToStaticMarkup(React.createElement(CompanyTimezoneContext.Provider, { value: fuseau }, React.createElement(JournalClient, props)));
const lignesDuJournal = (html: string) => [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));

// Lot FE-1c (contrat commun : « L'écran du journal de la fiche affiche les libellés français : action « Modification de l’identité
// fiscale », champs et type en clair ») : une troisième action nommée. Lot FE-2a-1, #801 (contrat de FE-2a-1, « Écrans » :
// « libellé Pays de facturation changé pour CHANGEMENT_PAYS_FACTURATION », choix par défaut, à confirmer) : une quatrième.
test('journal du client : « Désactivation », « Réactivation », « Modification de l’identité fiscale » et « Pays de facturation changé », seules actions nommées, toute autre action lue « Écriture »', () => {
  assert.deepEqual(LIBELLES_ACTION_CLIENT, {
    DESACTIVATION: 'Désactivation', REACTIVATION: 'Réactivation', MODIFICATION_IDENTITE_FISCALE: 'Modification de l’identité fiscale',
    CHANGEMENT_PAYS_FACTURATION: 'Pays de facturation changé',
  });
  const html = rendreJournalClient('Europe/Paris', { erreur: false, entrees: [{ id: 'e1', action: 'MODIFICATION', auteurNom: 'Alice Martin', createdAt: '2026-03-10T09:00:00.000Z' }] });
  assert.deepEqual(lignesDuJournal(html), ['Écriture · 10-03-2026 10:00 · Alice Martin']);
});

test('journal du client : chaque ligne donne l’action, la date JJ-MM-AAAA et l’heure au fuseau de la société, puis l’auteur, dans l’ordre reçu du serveur', () => {
  const entrees: EntreeJournalClient[] = [
    // 31-12-2026 23:30 UTC : 01-01-2027 00:30 à Paris (UTC+1 en hiver) ; une lecture en UTC donnerait 31-12-2026 23:30,
    // une lecture au fuseau du poste (UTC−9) 31-12-2026 14:30.
    { id: 'e2', action: 'REACTIVATION', auteurNom: 'Bruno Lefèvre', createdAt: '2026-12-31T23:30:00.000Z' },
    // 30-06-2026 22:05 UTC : 01-07-2026 00:05 à Paris (UTC+2 en été) ; un décalage fixe d'une heure donnerait 30-06-2026 23:05.
    { id: 'e1', action: 'DESACTIVATION', auteurNom: 'Alice Martin', createdAt: '2026-06-30T22:05:00.000Z' },
  ];
  const paris = rendreJournalClient('Europe/Paris', { erreur: false, entrees });
  assert.match(paris, /<h2[^>]*>Journal<\/h2>/);
  assert.deepEqual(lignesDuJournal(paris), ['Réactivation · 01-01-2027 00:30 · Bruno Lefèvre', 'Désactivation · 01-07-2026 00:05 · Alice Martin']);
  // Le fuseau est celui de la société (contexte), et non une valeur fixe : à Cayenne (UTC−3), les mêmes instants.
  assert.deepEqual(lignesDuJournal(rendreJournalClient('America/Cayenne', { erreur: false, entrees })), ['Réactivation · 31-12-2026 20:30 · Bruno Lefèvre', 'Désactivation · 30-06-2026 19:05 · Alice Martin']);
  assert.doesNotMatch(paris, /Aucune désactivation/);
  assert.doesNotMatch(paris, /role="alert"/);
});

// Lot FE-1c : une modification de l'identité fiscale détaille chaque donnée changée, « Libellé : avant → après », le type et
// le pays en clair (aucun code brut), une valeur vide en « — », le site nommé pour son code pays. Une désactivation, même
// si son entrée porte un avant et un après, n'en détaille rien.
test('journal du client : une modification de l’identité fiscale détaille chaque donnée changée en clair, avant et après', () => {
  const entrees: EntreeJournalClient[] = [
    { id: 'e3', action: 'MODIFICATION_IDENTITE_FISCALE', auteurNom: 'Chloé Durand', createdAt: '2026-03-10T09:00:00.000Z', avant: { siteId: 's1', codePays: 'FR' }, apres: { siteId: 's1', codePays: 'BE' } },
    { id: 'e2', action: 'MODIFICATION_IDENTITE_FISCALE', auteurNom: 'Bruno Lefèvre', createdAt: '2026-03-09T09:00:00.000Z',
      avant: { typeClient: 'B2B_FRANCE', siret: null, adresseFacturationElectronique: '845845845' }, apres: { typeClient: 'ENTITE_PUBLIQUE', siret: '84584584500017', adresseFacturationElectronique: '845845845_ACHATS' } },
    { id: 'e1', action: 'DESACTIVATION', auteurNom: 'Alice Martin', createdAt: '2026-03-08T09:00:00.000Z', avant: { actif: true }, apres: { actif: false } },
  ];
  const html = rendreJournalClient('Europe/Paris', { erreur: false, entrees, sites: [{ id: 's1', nom: 'Siège de Bruxelles' }] });
  const lignes = [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((m) => [...m[1].matchAll(/<span[^>]*>(.*?)<\/span>/g)].map((s) => s[1]));
  assert.deepEqual(lignes, [
    ['Modification de l’identité fiscale', 'Pays du site « Siège de Bruxelles » : France → Belgique'],
    ['Modification de l’identité fiscale', 'Type de client : B2B France → Entité publique', 'SIRET : — → 84584584500017', 'Adresse électronique de facturation : 845845845 → 845845845_ACHATS'],
    ['Désactivation'],
  ]);
  assert.match(html, /10-03-2026 10:00 · Chloé Durand/);
  for (const code of ['B2B_FRANCE', 'ENTITE_PUBLIQUE', '>FR<', '>BE<', 'codePays', 'typeClient']) assert.ok(!html.includes(code), `aucun code brut : ${code}`);
});

// Lot FE-2a-1, #801 (contrat de FE-2a-1, « Écrans ») : un changement du pays du site de facturation se lit « Pays de facturation
// changé », puis « Site de facturation : « <nom avant> » (<pays avant>) → « <nom après> » (<pays après>) », le pays en clair, le
// site nommé par les sites de la fiche ; un site absent de la fiche, son pays seul. Écarte : l'action lue « Écriture » ; le
// détail de FE-1c (« Pays du site … ») appliqué à cette action ; un code brut ; un siteId affiché ; un détail ajouté à une
// autre action.
test('journal du client : un changement du pays du site de facturation se lit « Pays de facturation changé » et nomme les sites retenus avant et après, le pays en clair', () => {
  const entrees: EntreeJournalClient[] = [
    { id: 'e3', action: 'CHANGEMENT_PAYS_FACTURATION', auteurNom: 'Chloé Durand', createdAt: '2026-12-06T09:00:00.000Z', avant: { siteId: 's1', codePays: 'FR' }, apres: { siteId: 's2', codePays: 'DE' } },
    { id: 'e2', action: 'CHANGEMENT_PAYS_FACTURATION', auteurNom: 'Bruno Lefèvre', createdAt: '2026-12-05T09:00:00.000Z', avant: { siteId: 's1', codePays: 'FR' }, apres: { siteId: 'disparu', codePays: 'BE' } },
    { id: 'e1', action: 'REACTIVATION', auteurNom: 'Alice Martin', createdAt: '2026-12-04T09:00:00.000Z', avant: { siteId: 's1', codePays: 'FR' }, apres: { siteId: 's2', codePays: 'DE' } },
  ];
  const html = rendreJournalClient('Europe/Paris', { erreur: false, entrees, sites: [{ id: 's1', nom: 'Paris' }, { id: 's2', nom: 'Berlin' }] });
  const lignes = [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((m) => [...m[1].matchAll(/<span[^>]*>(.*?)<\/span>/g)].map((s) => s[1]));
  assert.deepEqual(lignes, [
    ['Pays de facturation changé', 'Site de facturation : « Paris » (France) → « Berlin » (Allemagne)'],
    ['Pays de facturation changé', 'Site de facturation : « Paris » (France) → Belgique'],
    ['Réactivation'],
  ]);
  assert.match(html, /06-12-2026 10:00 · Chloé Durand/);
  // Texte affiché, balises retirées : ni code pays, ni identifiant de site, ni nom de champ ou d'action.
  const texte = html.replace(/<[^>]+>/g, ' ');
  for (const brut of [/\bFR\b/, /\bDE\b/, /\bBE\b/, /disparu/, /\bs[12]\b/, /codePays|siteId/, /CHANGEMENT_PAYS_FACTURATION/]) assert.doesNotMatch(texte, brut);
});

// Lot FE-1c : le texte vide nomme aussi les modifications de l'identité fiscale.
test('journal du client : sans entrée, « Aucune désactivation, réactivation ni modification de l’identité fiscale de cette fiche. » ; en échec de lecture, l’alerte seule, même si des entrées sont connues', () => {
  const vide = rendreJournalClient('Europe/Paris', { erreur: false, entrees: [] });
  assert.match(vide, /<h2[^>]*>Journal<\/h2>/);
  assert.match(vide, /<p[^>]*>Aucune désactivation, réactivation ni modification de l’identité fiscale de cette fiche\.<\/p>/);
  assert.doesNotMatch(vide, /<ol|<li|role="alert"/);
  const echec = rendreJournalClient('Europe/Paris', { erreur: true, entrees: [{ id: 'e1', action: 'DESACTIVATION', auteurNom: 'Alice Martin', createdAt: '2026-06-30T22:05:00.000Z' }] });
  assert.match(echec, /<h2[^>]*>Journal<\/h2>/);
  assert.match(echec, /<p role="alert"[^>]*>Le journal du client n’a pas pu être chargé\. Rechargez la page pour réessayer\.<\/p>/);
  assert.doesNotMatch(echec, /<ol|<li|Aucune désactivation/);
});
