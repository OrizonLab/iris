import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Même procédé que les autres parcours : un jeton signé avec le secret du backend jetable ouvre
// une session dans un rôle autre que super administrateur.
const base64url = (valeur: object) => Buffer.from(JSON.stringify(valeur)).toString('base64url');
function jetonPour(userId: string) {
  const corps = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ id: userId })}`;
  return `${corps}.${createHmac('sha256', 'secret-e2e-uniquement').update(corps).digest('base64url')}`;
}

// NC-2 : textes de l'en-tête (l. 159) et de l'avertissement du réglage (l. 240), au mot près (contrat, section 2). Durée des
// types protégés : dix ans (avis de l'expert-comptable du 06-12-2026 sur la PR #811 : LPF art. L102 B, I, al. 1, rédaction issue
// de l'art. 36 de la loi n° 2026-534 du 25-06-2026 ; réponse de Nelson « QC3 : A », option « gardées au moins six ans »), écrite
// par l'écran d'après conservationReferentielsAns. Lecture écartée : six ans, l'ancienne durée. Lot « Date de clôture de l'exercice »
// (cadrage v3, § 3 : « la phrase de conservation suit ») : le type SOCIETE s'y nomme « identité et exercice comptable de la société ».
// E6 (2) (avis de l'expert-comptable du 12-12-2026 sur #846, point 3, option (c) ; réponse de Nelson « E6: ok » du 13-12-2026 ;
// cadrage du lot, périmètre 3) : la durée se compte depuis la clôture de l'exercice qui contient l'entrée, et l'en-tête dit
// qu'une entrée n'est pas supprimée tant que cet exercice n'est pas connu. Lecture écartée : dix ans sans point de départ.
// Petit lot « Conservation : la date la plus tardive » (option (d) de l'erratum E-1 ; réponse de Nelson du 17-12-2026, « Oui, la
// date la plus tardive » ; cadrage du petit lot, périmètre 3, choix par défaut, à confirmer, C1) : les dix ans se comptent
// « depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l'exercice qui les contient », dans l'en-tête et
// dans l'avertissement du réglage. Lecture écartée : « après la clôture de l’exercice qui les contient », la phrase d'E6 (2).
// Lot « trace d'un gel gardée cinq ans » (QN-964-1 ; réponse de Nelson du 21-12-2026, « Cinq ans, gardée pendant le gel » ;
// cadrage du lot, compléments B2 et B6, textes fixés mot pour mot) : l'en-tête est suivi de la phrase des entrées d'un gel, et
// l'avertissement du réglage les nomme, avec la durée des données sans lien comptable que rend l'API
// (conservationSansLienComptableAns : la valeur réglée par le jeu, lue avant chaque contrôle, et non cinq ans écrits ici).
const DEPART = 'comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient';
const ANS_SANS_LIEN = ['', 'un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans'];
const dureeGel = (ansSansLien: number) => ANS_SANS_LIEN[ansSansLien] ?? `${ansSansLien} ans`;
// Accord du participe de la phrase du gel (tranché par Claude Code le 21-12-2026) : « un an compté », « N ans comptés » de deux à
// cinq. La durée lue de l'API peut valoir un an : l'attendu suit l'accord. Lecture écartée : « un an comptés » (pluriel figé).
const comptesGel = (ansSansLien: number) => (ansSansLien === 1 ? 'compté' : 'comptés');
// Sous-lot I-2b-1 (cadrage d'I-2b, version 3, § 4 ; R-C6) : les entrées de la rémunération des commerciaux (types que rend l'API,
// typesRemuneration) sont gardées comme les référentiels de facturation ; leur phrase (texte du commit du code, 8f655a9b) suit
// donc celle des référentiels, avant celle du gel : après celle du gel, son « de même » renverrait à la règle du gel (écart signalé
// à Claude Code ; position attendue à confirmer). Lecture écartée : la rémunération rattachée à la règle du gel.
const REMUNERATION = 'Celles de la rémunération des commerciaux (rémunération commerciale, prime mensuelle d’un commercial) sont conservées de même.';
const conservees = (jours: number, ansSansLien: number, duree = 'dix ans') => `Les entrées sont conservées ${jours} jours, sauf celles qui tracent un référentiel de facturation (identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal), conservées ${duree} ${DEPART} (obligation fiscale) ; tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées. ${REMUNERATION} Les entrées d’un gel en cas de litige sont conservées ${dureeGel(ansSansLien)} ${comptesGel(ansSansLien)} depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.`;
const reduction = (ansSansLien: number, duree = 'dix ans') => `Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées ${duree} ${DEPART} ; celles de la rémunération des commerciaux (rémunération commerciale, prime mensuelle d’un commercial) de même ; celles d’un gel en cas de litige restent conservées ${dureeGel(ansSansLien)} ${comptesGel(ansSansLien)} depuis le 31-12 de leur année, et tant que le client est gelé. La durée conforme au RGPD reste à faire valider par le cabinet juridique.`;

// Lot (a), décision de Nelson du 13-10-2026 : Administration > Journal indique qui a changé quoi,
// avant et après, filtrable et exportable en CSV ; un simple administrateur n'y voit pas
// l'historique des clés d'intégration, réservé au super administrateur (14-10-2026).
test('un administrateur consulte, filtre et exporte le journal, sans les entrées réservées au super administrateur', async ({ browser, request, session }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  const creation = await request.post(`${api}/users`, { headers, data: { email: `journal.e2e.${suffixe}@iris.test`, name: `Admin journal ${suffixe}`, role: 'ADMIN' } });
  expect(creation.ok(), await creation.text()).toBeTruthy();
  const admin = await creation.json() as { id: string; name: string; email: string; role: string };
  const adminHeaders = { Authorization: `Bearer ${jetonPour(admin.id)}` };
  const avant = await (await request.get(`${api}/parametres`, { headers })).json() as { joursSansSaisie: number | null };
  const jours = avant.joursSansSaisie === 17 ? 18 : 17;
  const lecture = await (await request.get(`${api}/journal-administration`, { headers })).json() as { conservationJours: number; conservationSansLienComptableAns: number };
  const cle = await request.post(`${api}/admin/api-keys`, { headers, data: { nom: `Clé journal ${suffixe}`, scopes: ['clients:read'] } });
  expect(cle.ok(), await cle.text()).toBeTruthy();
  const { key } = await cle.json() as { key: { id: string } };
  const contexte = await browser.newContext({ acceptDownloads: true });
  try {
    const reglage = await request.put(`${api}/parametres`, { headers: adminHeaders, data: { joursSansSaisie: jours } });
    expect(reglage.ok(), await reglage.text()).toBeTruthy();

    const page = await contexte.newPage();
    await page.addInitScript(([token, user]) => {
      localStorage.setItem('token', token as string);
      localStorage.setItem('user', user as string);
    }, [jetonPour(admin.id), JSON.stringify({ ...admin, permissions: [] })]);
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const tableau = page.getByRole('table', { name: 'Entrées du journal' });
    const ligne = tableau.locator('tr', { hasText: `Admin journal ${suffixe}` }).filter({ hasText: 'Jours sans saisie' }).first();
    // Lot FE-2b-2 (cadrage v2, § 2.5, D9) : le type PARAMETRES nomme aussi les cas de TVA à 0 % et les codes d'unité.
    await expect(ligne).toContainText('Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %, codes d’unité)');
    await expect(ligne).toContainText(`Jours sans saisie : ${avant.joursSansSaisie ?? '—'}`);
    await expect(ligne).toContainText(`Jours sans saisie : ${jours}`);
    await expect(ligne.locator('td').first()).toHaveText(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/);
    // La création du compte de l'administrateur par le super administrateur lui reste visible :
    // elle ne concerne pas un compte super administrateur.
    await expect(tableau).toContainText(`Admin journal ${suffixe} (journal.e2e.${suffixe}@iris.test)`);
    // Historique des clés d'intégration : ni dans le tableau, ni proposé au filtre.
    await expect(page.getByText(`Clé journal ${suffixe}`)).toHaveCount(0);
    const filtres = page.getByRole('form', { name: 'Filtres du journal' });
    await expect(filtres.getByLabel(/^Type/).locator('option', { hasText: 'Clés d’intégration' })).toHaveCount(0);
    // Pas de réglage de la conservation pour un simple administrateur ; NC-2 : il lit la règle des dix ans, avec la durée réglée.
    await expect(page.getByRole('form', { name: 'Conservation du journal' })).toHaveCount(0);
    await expect(page.getByText(conservees(lecture.conservationJours, lecture.conservationSansLienComptableAns))).toBeVisible();
    await expect(page.getByText(reduction(lecture.conservationSansLienComptableAns))).toHaveCount(0);
    await expect(page.getByText(/conservées six ans/)).toHaveCount(0);

    // Filtre par auteur et par type. Les champs se désignent par le début de leur libellé : une fois un auteur choisi,
    // getByLabel lit aussi le texte des options du <select> enveloppé par le <label> (constaté avec Playwright 1.63), et
    // un auteur dont le nom contient « Type » (comptes de types-compte.spec.ts, restés sur une base conservée) ferait
    // désigner deux champs par getByLabel('Type').
    await filtres.getByLabel(/^Auteur/).selectOption({ label: `Admin journal ${suffixe}` });
    await filtres.getByLabel(/^Type/).selectOption({ label: 'Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %, codes d’unité)' });
    await filtres.getByRole('button', { name: 'Filtrer' }).click();
    await expect(tableau.locator('tbody tr')).toHaveCount(1);
    await expect(tableau.locator('tbody tr')).toContainText(`Jours sans saisie : ${jours}`);
    await expect(page.getByText('1 entrée', { exact: true })).toBeVisible();

    // Export CSV des entrées filtrées.
    const telechargement = page.waitForEvent('download');
    await filtres.getByRole('button', { name: 'Exporter en CSV' }).click();
    const fichier = await telechargement;
    expect(fichier.suggestedFilename()).toMatch(/^journal-parametres-droits-\d{2}-\d{2}-\d{4}\.csv$/);
    const contenu = await readFile(await fichier.path() as string, 'utf8');
    expect(contenu.startsWith('﻿Date;Heure;Auteur;Domaine;Type;Action;Cible;Avant;Après;Détail\n')).toBeTruthy();
    expect(contenu).toContain(`"Admin journal ${suffixe}";"REGLAGES";"PARAMETRES";"MODIFICATION"`);
    expect(contenu).toContain(`"joursSansSaisie : ${jours}"`);

    // Export sans filtre : toujours aucune entrée de clé d'intégration.
    await filtres.getByLabel(/^Auteur/).selectOption({ label: 'Tous' });
    await filtres.getByLabel(/^Type/).selectOption({ label: 'Tous' });
    await filtres.getByRole('button', { name: 'Filtrer' }).click();
    await expect(tableau.locator('tbody tr').nth(1)).toBeVisible();
    const telechargementComplet = page.waitForEvent('download');
    await filtres.getByRole('button', { name: 'Exporter en CSV' }).click();
    const complet = await readFile(await (await telechargementComplet).path() as string, 'utf8');
    expect(complet).toContain(`Admin journal ${suffixe} (journal.e2e.${suffixe}@iris.test)`);
    expect(complet).not.toContain(`Clé journal ${suffixe}`);
    expect(complet).not.toContain('"CLE_INTEGRATION"');
  } finally {
    await contexte.close();
    await request.put(`${api}/parametres`, { headers, data: { joursSansSaisie: avant.joursSansSaisie } });
    await request.post(`${api}/admin/api-keys/${key.id}/revoke`, { headers });
  }
});

test('le super administrateur voit l’historique des clés d’intégration et règle la conservation des entrées autres que celles des référentiels de facturation, gardées dix ans depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (NC-2, E6 (2), petit lot (d))', async ({ allerSurPageAdmin, request, session }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  const cle = await request.post(`${api}/admin/api-keys`, { headers, data: { nom: `Clé super ${suffixe}`, scopes: ['clients:read'] } });
  expect(cle.ok(), await cle.text()).toBeTruthy();
  const { key } = await cle.json() as { key: { id: string } };
  // Durée des données sans lien comptable réglée sur la base (QN-964-1 : durée de la trace d'un gel), lue avant l'écran.
  const { conservationSansLienComptableAns: ansSansLien } = await (await request.get(`${api}/journal-administration`, { headers })).json() as { conservationSansLienComptableAns: number };
  try {
    const page = await allerSurPageAdmin('/admin');
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const ligne = page.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: `Clé super ${suffixe}` });
    await expect(ligne).toContainText('Clés d’intégration');
    await expect(ligne).toContainText('Création');
    await expect(ligne).toContainText('scopes : clients:read');
    const conservation = page.getByRole('form', { name: 'Conservation du journal' });
    // NC-2 (issue #809 ; réponse de Nelson « QC3 : A » du 06-12-2026 ; cadrage v2, critère 5, libellés des l. 159, 235 et 240,
    // choix par défaut, à confirmer) : le réglage ne vaut plus que pour les autres entrées, et l'avertissement le dit.
    await expect(conservation.getByText('Durée de conservation des autres entrées (jours, 90 au plus)', { exact: true })).toBeVisible();
    await expect(conservation.getByText(reduction(ansSansLien), { exact: true })).toBeVisible();
    await expect(page.getByText('Réduire la durée supprime aussitôt les entrées plus anciennes.')).toHaveCount(0);
    await conservation.getByLabel(/^Durée de conservation des autres entrées \(jours, 90 au plus\)/).fill('60');
    await conservation.getByRole('button', { name: 'Enregistrer la durée' }).click();
    await expect(page.getByRole('region', { name: 'Journal des paramètres et des droits' }).getByRole('status')).toHaveText('Durée de conservation : 60 jours.');
    await expect(page.getByText(conservees(60, ansSansLien))).toBeVisible();
    // L'ancienne phrase, sans l'exception des référentiels de facturation, a disparu, comme toute mention de six ans.
    await expect(page.getByText('Les entrées sont conservées 60 jours.')).toHaveCount(0);
    await expect(page.getByText(/conservées six ans/)).toHaveCount(0);
    // Petit lot (d) : plus aucune phrase qui compterait les dix ans depuis la seule clôture de l'exercice.
    await expect(page.getByText(/après la clôture de l’exercice qui les contient/)).toHaveCount(0);
  } finally {
    await request.put(`${api}/journal-administration/conservation`, { headers, data: { jours: 90 } });
    await request.post(`${api}/admin/api-keys/${key.id}/revoke`, { headers });
  }
});

// NC-2, durée des types protégés : l'écran l'écrit d'après conservationReferentielsAns, sans la fixer lui-même (retrait du repli
// « ?? 6 » ; avertissement écrit par texteReductionConservation). La réponse de GET /api/journal-administration est relue du
// serveur puis rendue au navigateur avec une durée de sept ans, que le serveur ne rend pas (il rend dix ans) : l'en-tête et
// l'avertissement doivent dire « sept ans ». Lectures écartées : « dix ans » écrit en dur dans l'en-tête ou dans
// l'avertissement (code de l'écran ou de lib/conservationJournal.ts) ; six ans, l'ancienne durée, en repli.
// Lot QN-964-1 : la durée de la trace d'un gel est aussi relue puis rendue autre (un an, ou deux si le serveur rend déjà un an).
// Lectures écartées : cinq ans écrits en dur pour le gel ; la durée des référentiels (sept ans) reprise pour le gel ; pour un an,
// « un an comptés » (pluriel figé ; accord tranché par Claude Code le 21-12-2026 : « un an compté »), dans l'en-tête comme dans
// l'avertissement.
test('l’en-tête et l’avertissement du réglage écrivent la durée des référentiels de facturation et celle de la trace d’un gel que rend l’API, et non une durée écrite en dur (NC-2, QN-964-1)', async ({ allerSurPageAdmin, page }) => {
  // Réponses du serveur, avant leur modification : durée réglée, durée des types protégés et durée sans lien comptable.
  const lectures: { jours: number; ans: number; sansLien: number; sansLienServi: number }[] = [];
  await page.route((url) => url.pathname === '/api/journal-administration', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const reponse = await route.fetch();
    const corps = await reponse.json() as { conservationJours: number; conservationReferentielsAns: number; conservationSansLienComptableAns: number };
    const sansLienServi = corps.conservationSansLienComptableAns === 1 ? 2 : 1;
    lectures.push({ jours: corps.conservationJours, ans: corps.conservationReferentielsAns, sansLien: corps.conservationSansLienComptableAns, sansLienServi });
    await route.fulfill({ response: reponse, json: { ...corps, conservationReferentielsAns: 7, conservationSansLienComptableAns: sansLienServi } });
  });
  const vue = await allerSurPageAdmin('/admin');
  await vue.getByRole('button', { name: 'Journal', exact: true }).click();
  await expect.poll(() => lectures.length, { message: 'journal lu par l’écran' }).toBeGreaterThan(0);
  // Témoin : le serveur rend bien dix ans, que la réponse modifiée remplace.
  expect(lectures.map((l) => l.ans)).toEqual(lectures.map(() => 10));
  const { jours, sansLien, sansLienServi } = lectures[lectures.length - 1];
  const conservation = vue.getByRole('form', { name: 'Conservation du journal' });
  await expect(vue.getByText(conservees(jours, sansLienServi, 'sept ans'))).toBeVisible();
  await expect(conservation.getByText(reduction(sansLienServi, 'sept ans'), { exact: true })).toBeVisible();
  await expect(vue.getByText(/conservées (dix|six) ans/)).toHaveCount(0);
  // La durée du gel servie par le serveur n'est pas affichée : seule celle de la réponse modifiée l'est.
  await expect(vue.getByText(`Les entrées d’un gel en cas de litige sont conservées ${dureeGel(sansLien)} ${comptesGel(sansLien)}`)).toHaveCount(0);
  // Pour un an servi (cas ordinaire : le serveur rend cinq ans à l'installation), le participe est au singulier dans les deux textes.
  if (sansLienServi === 1) {
    await expect(vue.getByText('Les entrées d’un gel en cas de litige sont conservées un an compté depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.')).toBeVisible();
    await expect(conservation.getByText('celles d’un gel en cas de litige restent conservées un an compté depuis le 31-12 de leur année, et tant que le client est gelé.')).toBeVisible();
  }
  await expect(vue.getByText(/un an comptés/)).toHaveCount(0);
});

// Durées de conservation, lot B : durée des entrées de journal sans lien comptable (désactivations et réactivations de fiches
// clients, passages de la génération des visites). Sources : réponse de Nelson du 18-12-2026 (« Oui, toutes les
// recommandations » : QN-C4 A, cinq ans à l'installation) ; cadrage du lot B, version 1, périmètres 3 (super administrateur seul,
// entier de 1 à 10, sinon 400, journalisé) et 4 (écran, à côté de la durée du journal) ; version 2, points 6 et 8 ; avis de
// l'expert-comptable du 18-12-2026 sur #955 : réserve RB-955-1 (plafond ramené de 10 à 5 ans, choix par défaut, à confirmer) et
// note N-955-4 (aide et avertissement, affichés mot pour mot sous le champ ; constantes prouvées aussi par
// conservationJournal.test.ts). Le parcours prouve le comportement : formulaire du seul super administrateur, bornes du champ,
// textes affichés, enregistrement, message, valeur relue après rechargement, entrée du journal, refus du serveur affiché, rien
// d'enregistré sur un refus. Lectures écartées : un réglage offert à l'administrateur ; une valeur affichée mais non enregistrée
// (perdue au rechargement) ; un refus 400 silencieux ; une valeur hors bornes envoyée par le navigateur sans contrôle ; le plafond
// de 10 ans d'avant la réserve (6 admis par le navigateur ou par le serveur, message « de 1 à 10 ») ; l'aide ou l'avertissement
// d'avant N-955-4.
const EN_LETTRES = ['', 'un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans'];
const REFUS_DUREE_SANS_LIEN = 'La durée de conservation des entrées sans lien comptable est un nombre entier d’années, de 1 à 5.';
// Lot C-a des durées de conservation : l'aide nomme aussi l'historique d'une chaîne d'interventions sans pièce émise, une fois
// close, compté depuis sa dernière activité (règle 2 du cadrage du lot C-a ; texte du code, prouvé par conservationJournal.test.ts).
// Lot QN-964-1 (B6, texte fixé mot pour mot) : et les entrées d'un gel en cas de litige, jamais supprimées tant que le client est gelé.
const AIDE_SANS_LIEN = 'Désactivations et réactivations de fiches clients, passages de la génération des visites, historique d’une chaîne d’interventions sans facture ni avoir émis, une fois close, entrées d’un gel en cas de litige (jamais supprimées tant que le client est gelé) : durée comptée depuis le 31-12 de l’année de l’entrée (de la dernière activité, pour une chaîne d’interventions). Les entrées liées à la comptabilité sont gardées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (règle légale). Aucune fiche, pièce, intervention ni aucun compte rendu n’est supprimé.';
const AVERTISSEMENT_SANS_LIEN = 'Réduire la durée supprime aussitôt les entrées sans lien comptable devenues plus anciennes que la nouvelle durée. La durée conforme au RGPD reste à faire valider par le cabinet juridique.';
test('le super administrateur règle la durée de conservation des entrées sans lien comptable, de 1 à 5 ans, sous l’aide et l’avertissement de la note N-955-4 : enregistrée, annoncée, relue après rechargement et journalisée ; 0 et 6 ans retenus par le navigateur, 6 ans refusés par le serveur et le refus affiché ; un administrateur ne voit pas le réglage (lot B des durées de conservation)', async ({ allerSurPageAdmin, connexion, request, session }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  const lire = async () => (await (await request.get(`${api}/journal-administration`, { headers })).json() as { conservationSansLienComptableAns: number }).conservationSansLienComptableAns;
  const avant = await lire();
  const cible = avant === 3 ? 4 : 3;
  const creation = await request.post(`${api}/users`, { headers, data: { email: `journal.sans-lien.e2e.${suffixe}@iris.test`, name: `Admin sans lien ${suffixe}`, role: 'ADMIN' } });
  expect(creation.ok(), await creation.text()).toBeTruthy();
  const admin = await creation.json() as { id: string };
  try {
    const page = await allerSurPageAdmin('/admin');
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const formulaire = page.getByRole('form', { name: 'Conservation des entrées sans lien comptable' });
    await expect(formulaire).toBeVisible();
    const champ = formulaire.getByRole('spinbutton');
    await expect(champ).toHaveValue(String(avant));
    await expect(champ).toHaveAttribute('min', '1');
    await expect(champ).toHaveAttribute('max', '5');
    await expect(formulaire.getByText(AIDE_SANS_LIEN, { exact: true })).toBeVisible();
    await expect(formulaire.getByText(AVERTISSEMENT_SANS_LIEN, { exact: true })).toBeVisible();
    // Textes d'avant N-955-4 : plus affichés.
    await expect(page.getByText('Les entrées liées à la comptabilité sont gardées dix ans (règle légale).')).toHaveCount(0);
    await expect(page.getByText('Réduire la durée supprime aussitôt les entrées devenues plus anciennes.')).toHaveCount(0);
    const enregistrer = formulaire.getByRole('button', { name: 'Enregistrer la durée' });

    // Le navigateur retient une durée au-dessus du plafond de 5 ans, ou en dessous d'un an : aucune requête envoyée.
    const envois: string[] = [];
    page.on('request', (requete) => { if (requete.method() === 'PUT' && requete.url().endsWith('/api/journal-administration/conservation-sans-lien')) envois.push(requete.postData() ?? ''); });
    await champ.fill('6');
    await enregistrer.click();
    expect(await champ.evaluate((el: HTMLInputElement) => el.validity.rangeOverflow)).toBe(true);
    await champ.fill('0');
    await enregistrer.click();
    expect(await champ.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
    expect(envois).toEqual([]);
    await champ.fill('6');

    // Le serveur refuse ce que le navigateur aurait laissé passer : refus affiché, durée inchangée.
    await formulaire.evaluate((form: HTMLFormElement) => { form.noValidate = true; });
    await enregistrer.click();
    await expect(page.getByRole('region', { name: 'Journal des paramètres et des droits' }).getByRole('alert')).toHaveText(REFUS_DUREE_SANS_LIEN);
    await expect(page.getByRole('region', { name: 'Journal des paramètres et des droits' }).getByRole('status')).toHaveCount(0);
    expect(envois).toEqual([JSON.stringify({ ans: '6' })]);
    expect(await lire()).toBe(avant);

    // Durée valide : enregistrée, annoncée en lettres, refus effacé, entrée au journal (avant et après, date JJ-MM-AAAA).
    await champ.fill(String(cible));
    await enregistrer.click();
    await expect(page.getByRole('region', { name: 'Journal des paramètres et des droits' }).getByRole('status')).toHaveText(`Conservation des entrées sans lien comptable : ${EN_LETTRES[cible]}.`);
    await expect(page.getByRole('region', { name: 'Journal des paramètres et des droits' }).getByRole('alert')).toHaveCount(0);
    expect(await lire()).toBe(cible);
    const ligne = page.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: 'Conservation du journal' })
      .filter({ hasText: new RegExp(`sans lien comptable \\(années\\) : ${avant}`) })
      .filter({ hasText: new RegExp(`sans lien comptable \\(années\\) : ${cible}`) }).first();
    await expect(ligne).toBeVisible();
    await expect(ligne.locator('td').first()).toHaveText(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/);

    // Après rechargement, le champ relit la durée enregistrée.
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Conservation des entrées sans lien comptable' }).getByRole('spinbutton')).toHaveValue(String(cible));

    // Un administrateur lit le journal, sans le réglage.
    const vueAdmin = await connexion(admin);
    await vueAdmin.goto('/admin', { waitUntil: 'networkidle' });
    await vueAdmin.getByRole('button', { name: 'Journal', exact: true }).click();
    await expect(vueAdmin.getByRole('table', { name: 'Entrées du journal' })).toBeVisible();
    await expect(vueAdmin.getByRole('form', { name: 'Conservation des entrées sans lien comptable' })).toHaveCount(0);
    await expect(vueAdmin.getByRole('spinbutton')).toHaveCount(0);
  } finally {
    await request.put(`${api}/journal-administration/conservation-sans-lien`, { headers, data: { ans: avant } });
  }
});
