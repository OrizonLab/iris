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
const DEPART = 'comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient';
const conservees = (jours: number, duree = 'dix ans') => `Les entrées sont conservées ${jours} jours, sauf celles qui tracent un référentiel de facturation (identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal), conservées ${duree} ${DEPART} (obligation fiscale) ; tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées.`;
const reduction = (duree = 'dix ans') => `Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées ${duree} ${DEPART}. La durée conforme au RGPD reste à faire valider par le cabinet juridique.`;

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
  const lecture = await (await request.get(`${api}/journal-administration`, { headers })).json() as { conservationJours: number };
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
    await expect(page.getByText(conservees(lecture.conservationJours))).toBeVisible();
    await expect(page.getByText(reduction())).toHaveCount(0);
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
    await expect(conservation.getByText(reduction(), { exact: true })).toBeVisible();
    await expect(page.getByText('Réduire la durée supprime aussitôt les entrées plus anciennes.')).toHaveCount(0);
    await conservation.getByLabel(/^Durée de conservation des autres entrées \(jours, 90 au plus\)/).fill('60');
    await conservation.getByRole('button', { name: 'Enregistrer la durée' }).click();
    await expect(page.getByRole('status')).toHaveText('Durée de conservation : 60 jours.');
    await expect(page.getByText(conservees(60))).toBeVisible();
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
test('l’en-tête et l’avertissement du réglage écrivent la durée des référentiels de facturation que rend l’API, et non une durée écrite en dur (NC-2)', async ({ allerSurPageAdmin, page }) => {
  // Réponses du serveur, avant leur modification : durée réglée et durée des types protégés.
  const lectures: { jours: number; ans: number }[] = [];
  await page.route((url) => url.pathname === '/api/journal-administration', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const reponse = await route.fetch();
    const corps = await reponse.json() as { conservationJours: number; conservationReferentielsAns: number };
    lectures.push({ jours: corps.conservationJours, ans: corps.conservationReferentielsAns });
    await route.fulfill({ response: reponse, json: { ...corps, conservationReferentielsAns: 7 } });
  });
  const vue = await allerSurPageAdmin('/admin');
  await vue.getByRole('button', { name: 'Journal', exact: true }).click();
  await expect.poll(() => lectures.length, { message: 'journal lu par l’écran' }).toBeGreaterThan(0);
  // Témoin : le serveur rend bien dix ans, que la réponse modifiée remplace.
  expect(lectures.map((l) => l.ans)).toEqual(lectures.map(() => 10));
  const { jours } = lectures[lectures.length - 1];
  const conservation = vue.getByRole('form', { name: 'Conservation du journal' });
  await expect(vue.getByText(conservees(jours, 'sept ans'))).toBeVisible();
  await expect(conservation.getByText(reduction('sept ans'), { exact: true })).toBeVisible();
  await expect(vue.getByText(/conservées (dix|six) ans/)).toHaveCount(0);
});
