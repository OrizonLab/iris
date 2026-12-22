import { createRequire } from 'node:module';
import { randomInt } from 'node:crypto';
import type { Locator, Page, Response } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-4b : calcul et pose des augmentations annuelles des abonnements. Réponses de Nelson du 21-12-2026 (« Oui,
// les huit choix prudents » : pas d'augmentation rétroactive, délai de douze mois par ligne, lignes sans date de fin seulement,
// période déjà facturée et prix inchangé sans augmentation, alertes ; pose par une tâche du serveur (le choix 5 parlait d'une
// tâche quotidienne) et à la création d'une facture d'échéance ; arrondi au centime le plus proche, demi au-dessus ; ligne
// augmentée close la veille, ligne nouvelle au nouveau prix, journal AUGMENTATION_LIGNE au nom du compte qui crée la facture ;
// à 15:37:45 UTC, « Non, pas le jour de sa saisie » : une ligne saisie un 1er janvier n'est pas augmentée ce jour-là). La tâche
// passe au démarrage du serveur puis toutes les heures : intervalle d'une heure, choix par défaut C1 de la PR #976, à
// confirmer. Cadrage de K-4, point 7 : liste des augmentations à venir, mêmes droits que le registre, pour que la société
// informe ses clients (aucun envoi automatique).
//
// Parcours critique (montants : le prix d'une ligne change ; facture d'échéance ; droits), dans Chromium. Données créées par
// l'API, libellés suffixés (base conservée entre deux passages). Les années se déduisent du jour de la société (A) : le parcours
// ne dépend pas de la date réelle. Un abonnement mensuel à échoir, à 2,5 %, commencé le 01-01-(A-1), dont le contrat, les lignes
// et les entrées du journal sont vieillis par SQL au 01-06-(A-1) (la date de création est figée en base ; écriture le temps
// d'une transaction, déclencheurs suspendus, comme les tests du serveur) : sans ce vieillissement, les lignes créées aujourd'hui
// ne seraient jamais augmentées au 01-01-A (pas d'augmentation rétroactive ; ni le jour même de leur saisie, « Non, pas le jour de
// sa saisie »).
//  - L1 : 3 × 49,80 € HT par mois, TVA 20 %, sans date de fin : due au 01-01-A, 49,80 × 1,025 = 51,045 → 51,05 € (demi-centime
//    au-dessus). Janvier A : 3 × 51,05 = 153,15 €. Écarte la troncature (51,04 € : 153,12 €), l'arrondi sur le total de la ligne
//    (149,40 × 1,025 = 153,135 → 153,14 €) et l'aperçu sans augmentation (149,40 €). Prochaine augmentation, au 01-01-(A+1) :
//    51,05 × 1,025 = 52,32625 → 52,33 €, que l'échéancier ne montre pas encore (janvier A+1 reste à 153,15 €, et non 156,99 €).
//  - L2 : 1 × 20,00 € HT par mois, close au 30-06-A : pas augmentée (date de fin), alerte. Janvier A : 20,00 €.
//  Janvier A : 173,15 € HT, TVA 34,63 €, TTC 207,78 € (sans augmentation : 169,40 €, 33,88 €, 203,28 €) ; décembre A-1 :
//  169,40 € (augmentation appliquée avant sa date d'effet : 173,15 €).
// Étapes :
//  1. l'assistante technique ouvre « Augmentations à venir » depuis la liste des contrats : client et type, contrat, ligne et
//     quantité, date d'effet JJ-MM-AAAA, taux et prix au format français, état et message du serveur ;
//  2. la fiche : phrases de l'augmentation, alerte de la ligne close, échéancier (janvier A au nouveau prix sur une ligne
//     provisoire, décembre A-1 à l'ancien), aperçu de la facture de janvier A au nouveau prix ; rien n'est écrit par ces lectures ;
//  3. « Créer le brouillon » pose l'augmentation : ligne close au 31-12-(A-1), ligne nouvelle à 51,05 € au 01-01-A ; l'historique
//     montre « Augmentation annuelle d’une ligne », son résumé, son motif et son auteur ; la liste ne montre plus que la suivante ;
//  4. un technicien n'a ni la page (retour à l'accueil) ni la route (403).
// Point de vigilance (rapport du lot) : la tâche des augmentations tourne aussi dans le serveur des parcours (au démarrage, puis
// toutes les heures, choix par défaut C1, à confirmer) ; ce parcours suppose qu'aucun de ses passages ne tombe entre le
// vieillissement et la création du brouillon (le serveur d'une part de la CI ne tourne pas une heure).

type ResultatSql = { rowCount: number | null; rows: Record<string, unknown>[] };
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<ResultatSql>; end(): Promise<void> };
// Pilote PostgreSQL du serveur (comme pdf-parse dans acompte-devis.spec.ts) : le client n'en dépend pas.
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };

const NBSP = /[\u00a0\u202f]/g; // espaces insécables d'Intl (montants en devise, milliers), lues comme des espaces
const normaliser = (texte: string) => texte.replace(NBSP, ' ').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
// Messages du serveur (augmentation.ts, augmentationsPose.ts), nommés comme ses constantes.
const MESSAGE_A_POSER = 'Augmentation due, posée au prochain passage de la tâche ou à la prochaine facture.';
const MESSAGE_DATE_DE_FIN = 'Ligne avec une date de fin : elle n’est pas augmentée.';
const EN_TETES_LISTE = ['Client', 'Contrat', 'Ligne', 'Date d’effet', 'Taux', 'Prix unitaire HT par mois', 'Prix de la période HT saisi, par unité', 'État'];
// Première phrase du bloc de l'échéancier (texte de l'avis de l'expert-comptable du 21-12-2026 sur #976) : date d'effet du
// 01-01 de l'année donnée, lignes commencées au plus tard le 01-01 de l'année précédente. Écarte : la date d'effet reprise comme
// date de début au plus tard ; la veille un an plus tôt.
const phraseAugmentation = (anneeEffet: number) => `Augmentation annuelle de 2,5 % : le 01-01-${anneeEffet}, les lignes sans date de fin commencées au plus tard le 01-01-${anneeEffet - 1} seront augmentées, sauf exclusion signalée ; d’ici là, l’échéancier les montre au prix en cours.`;
const TITRE_ECHEANCIER = 'Échéancier de facturation (prévisionnel)';
const QTE = '1 période';

const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: TITRE_ECHEANCIER, exact: true }) });
const rangEcheance = (page: Page, periode: string) => sectionEcheancier(page).locator('tbody tr').filter({ hasText: periode });
const detailRang = (rang: Locator) => rang.locator('td').nth(2).locator('li');
const celluleMontant = (rang: Locator) => rang.locator('td').nth(3);
const blocAugmentation = (page: Page) => page.locator('[aria-label="Augmentation annuelle"]');
const panneauApercu = (page: Page) => page.getByRole('region', { name: 'Préparation de la facture de l’échéance' });
const lignesApercu = (panneau: Locator) => panneau.getByRole('table', { name: 'Lignes de la facture de l’échéance' }).locator('tbody tr').evaluateAll((trs) => trs.map((tr) => {
  const td = [...tr.querySelectorAll('td')];
  return {
    designation: [...td[0].childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join(''),
    dessous: [...td[0].querySelectorAll('span')].map((s) => s.textContent ?? ''),
    colonnes: td.slice(1).map((c) => c.textContent ?? ''),
  };
}));
const totauxApercu = (panneau: Locator) => panneau.locator('[aria-label="Totaux de la facture de l’échéance"] p').allTextContents();
// Rangs de la liste des augmentations pour un contrat : le texte de chaque cellule, ligne par ligne (le type du client, la
// quantité et le message sont en dessous).
const rangsListe = (page: Page, libelle: string) => page.getByRole('table', { name: 'Augmentations annuelles à venir' }).locator('tbody tr')
  .filter({ has: page.getByRole('link', { name: libelle, exact: true }) })
  .evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td as HTMLElement).innerText)));

test('augmentations annuelles des abonnements : la liste « Augmentations à venir » et l’échéancier montrent la hausse de 49,80 € à 51,05 € au 01-01, la création de la facture de janvier la pose au nom de l’assistante technique et l’historique le dit ; un technicien n’a pas la page', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'post' | 'put', path: string, data?: object) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const lire = async <T>(path: string) => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const A = Number(dateDuJour().slice(6));
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const client = await creerClient(`augmentations K4B ${suffixe}`);
  const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k4b.at.${suffixe}@iris.test`, name: `Assistante technique K4B ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
  const technicien = await envoyer<{ id: string }>('post', '/users', { email: `k4b.tech.${suffixe}@iris.test`, name: `Technicien K4B ${suffixe}`, role: 'TECHNICIEN' });
  const libelle = `Télésurveillance augmentée K4B ${suffixe}`;
  const d1 = `Télésurveillance K4B ${suffixe}`;
  const d2 = `Option vidéo K4B ${suffixe}`;
  const contrat = await envoyer<{ id: string; tauxAugmentation: number; lignes: { id: string; designation: string }[] }>('post', '/contrats-recurrents', {
    clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: `01-01-${A - 1}`, periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
    dureeEngagementMois: null, tauxRemise: null, tauxAugmentation: '2,5', preavisMois: 1, regimeConsommateur: false,
    lignes: [
      { designation: d1, nature: 'PRESTATION', quantite: '3', prixUnitaireHt: '49,80', periodePrix: 'MOIS', tauxTva: '20', dateDebut: `01-01-${A - 1}` },
      { designation: d2, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '20', periodePrix: 'MOIS', tauxTva: '20', dateDebut: `01-01-${A - 1}` },
    ],
  });
  expect(contrat.tauxAugmentation).toBe(2.5);
  const [l1, l2] = contrat.lignes;
  expect([l1.designation, l2.designation]).toEqual([d1, d2]);
  await envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${l2.id}/cloture`, { dateFin: `30-06-${A}`, motif: 'Option arrêtée par le client à la fin juin' });

  // Vieillissement : contrat, lignes et entrées de son journal créés le 01-06-(A-1).
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  await pg.connect();
  try {
    await pg.query('BEGIN');
    await pg.query('SET LOCAL session_replication_role = replica');
    const vieilli = `${A - 1}-06-01 10:00:00`;
    expect((await pg.query('UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [contrat.id, vieilli])).rowCount).toBe(1);
    expect((await pg.query('UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [contrat.id, vieilli])).rowCount).toBe(2);
    expect((await pg.query('UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [contrat.id, vieilli])).rowCount).toBeGreaterThanOrEqual(2);
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  } finally {
    await pg.end();
  }
  const journalAvant = await lire<{ id: string }[]>(`/contrats-recurrents/${contrat.id}/journal-saisies`);

  // 1. Liste des augmentations à venir, depuis la liste des contrats.
  const page = await connexion(assistante);
  const ecritures: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/')) ecritures.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
  const lectureListe = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents/augmentations');
  await page.getByRole('link', { name: 'Augmentations à venir', exact: true }).click();
  expect((await lectureListe).status()).toBe(200);
  await expect.poll(() => new URL(page.url()).pathname).toBe('/contrats-recurrents/augmentations');
  await expect(page.getByRole('heading', { level: 1, name: 'Augmentations annuelles à venir' })).toBeVisible();
  const tableau = page.getByRole('table', { name: 'Augmentations annuelles à venir' });
  expect(await tableau.locator('thead th').allTextContents()).toEqual(EN_TETES_LISTE);
  // L1 : due au 01-01-A (49,80 → 51,05 : demi-centime au-dessus, et non 51,04 tronqué), puis prévue au 01-01-(A+1) depuis le
  // prix que la pose ouvrira (51,05 → 52,33, et non 49,80 → 51,05 une seconde fois) ; L2 : non posée (date de fin), sans prix.
  // Le type du client est montré (un particulier doit avoir accepté la clause d'augmentation).
  const client1 = `${client.raisonSociale}\nB2B France`;
  await expect.poll(async () => (await rangsListe(page, libelle)).map((rang) => rang.map(normaliser))).toEqual([
    [client1, libelle, `${d1}\nQuantité 3`, `01-01-${A}`, '2,5 %', '49,80 € → 51,05 €', '—', `Due, à enregistrer\n${MESSAGE_A_POSER}`],
    [client1, libelle, `${d1}\nQuantité 3`, `01-01-${A + 1}`, '2,5 %', '51,05 € → 52,33 €', '—', 'Prévue'],
    [client1, libelle, `${d2}\nQuantité 1`, `01-01-${A}`, '2,5 %', '—', '—', `Non posée cette année\n${MESSAGE_DATE_DE_FIN}`],
  ]);
  const texteListe = (await page.locator('main').innerText()).replace(NBSP, ' ');
  expect(texteListe).not.toMatch(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|\d\.\d{2}(?!\d)|NaN|undefined|null|A_POSER|PREVUE|NON_POSEE|SANS_AUGMENTATION|DATE_DE_FIN|B2B_FRANCE/);

  // 2. Fiche du contrat, par le lien de la liste : phrases, alerte, échéancier, aperçu ; aucune écriture.
  const lectureEcheancier = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/echeancier`);
  await tableau.getByRole('link', { name: libelle, exact: true }).first().click();
  expect((await lectureEcheancier).status()).toBe(200);
  await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${contrat.id}`);
  await expect(sectionEcheancier(page)).toBeVisible();
  await expect(blocAugmentation(page).locator('p')).toHaveText([
    phraseAugmentation(A + 1),
    `Augmentation du 01-01-${A} comprise pour 1 ligne : elle sera enregistrée au prochain passage de la tâche des augmentations ou à la prochaine facture.`,
    `Ligne « ${d2} », augmentation du 01-01-${A} : ${MESSAGE_DATE_DE_FIN}`,
    'Voir les augmentations à venir',
  ]);
  // Échéancier : décembre A-1 à l'ancien prix, janvier A au nouveau (ligne provisoire, même désignation, au rang de la ligne
  // nouvelle que la pose ouvrira : après L2), janvier A+1 sans l'augmentation suivante.
  const decembre = rangEcheance(page, `du 01-12-${A - 1} au 31-12-${A - 1}`);
  const janvier = rangEcheance(page, `du 01-01-${A} au 31-01-${A}`);
  const janvierSuivant = rangEcheance(page, `du 01-01-${A + 1} au 31-01-${A + 1}`);
  await expect(detailRang(decembre)).toHaveText([`${d1} : 149,40 € (TVA 20 %)`, `${d2} : 20,00 € (TVA 20 %)`]);
  await expect(celluleMontant(decembre)).toHaveText('169,40 €');
  await expect(detailRang(janvier)).toHaveText([`${d2} : 20,00 € (TVA 20 %)`, `${d1} : 153,15 € (TVA 20 %)`]);
  await expect(celluleMontant(janvier)).toHaveText('173,15 €');
  await expect(detailRang(janvierSuivant)).toHaveText([`${d1} : 153,15 € (TVA 20 %)`]);
  await expect(celluleMontant(janvierSuivant)).toHaveText('153,15 €');
  // Aperçu de la facture de janvier A : le nouveau prix, sans rien enregistrer.
  const lectureApercu = page.waitForResponse((r) => /\/apercu-facture$/.test(new URL(r.url()).pathname));
  await janvier.getByRole('button', { name: 'Préparer la facture', exact: true }).click();
  expect((await lectureApercu).status()).toBe(200);
  const panneau = panneauApercu(page);
  await expect(panneau.getByRole('button', { name: 'Créer le brouillon', exact: true })).toBeVisible();
  expect(await lignesApercu(panneau)).toEqual([
    { designation: `${d2} du 01-01-${A} au 31-01-${A}`, dessous: [], colonnes: [QTE, '20,00 €', '20 %', '20,00 €'] },
    { designation: `${d1} (3) du 01-01-${A} au 31-01-${A}`, dessous: ['3 × 51,05 € HT par mois'], colonnes: [QTE, '153,15 €', '20 %', '153,15 €'] },
  ]);
  expect(await totauxApercu(panneau)).toEqual(['Total HT : 173,15 €', 'TVA 20 % sur 173,15 € : 34,63 €', 'TVA totale : 34,63 €', 'Total TTC : 207,78 €']);
  const textePage = await page.locator('main').innerText();
  expect(textePage).not.toContain('augmentation:');
  expect(ecritures, 'aucune écriture par la liste, l’échéancier ni l’aperçu').toEqual([]);
  expect((await lire<{ id: string }[]>(`/contrats-recurrents/${contrat.id}/journal-saisies`)).map((e) => e.id), 'journal inchangé').toEqual(journalAvant.map((e) => e.id));
  expect((await lire<{ lignes: { id: string }[] }>(`/contrats-recurrents/${contrat.id}`)).lignes.map((l) => l.id), 'lignes inchangées').toEqual([l1.id, l2.id]);

  // 3. Création du brouillon de janvier A : la pose, puis la facture au total de l'aperçu.
  const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
  await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
  const reponseCreation = await creation;
  expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
  expect(reponseCreation.request().postDataJSON()).toMatchObject({ totalHtAttendu: 173.15 });
  const brouillon = await reponseCreation.json() as { numero: string | null; statut: string; totalHt: number; totalTva: number; totalTtc: number };
  expect([brouillon.numero, brouillon.statut, brouillon.totalHt, brouillon.totalTva, brouillon.totalTtc]).toEqual([null, 'BROUILLON', 173.15, 34.63, 207.78]);
  // Lignes relues : L1 close la veille de la date d'effet, ligne nouvelle à 51,05 € du 01-01-A, sans fin, au nom de l'assistante.
  const relu = await lire<{ lignes: { id: string; designation: string; quantite: number; prixUnitaireHt: number; dateDebut: string; dateFin: string | null; createdById: string }[] }>(`/contrats-recurrents/${contrat.id}`);
  expect(relu.lignes.map((l) => [l.id === l1.id ? 'L1' : l.id === l2.id ? 'L2' : 'nouvelle', l.designation, l.quantite, l.prixUnitaireHt, l.dateDebut.slice(0, 10), l.dateFin?.slice(0, 10) ?? null])).toEqual([
    ['L1', d1, 3, 49.8, `${A - 1}-01-01`, `${A - 1}-12-31`],
    ['L2', d2, 1, 20, `${A - 1}-01-01`, `${A}-06-30`],
    ['nouvelle', d1, 3, 51.05, `${A}-01-01`, null],
  ]);
  expect(relu.lignes[2].createdById).toBe(assistante.id);
  // Échéancier relu : janvier A en brouillon, au montant posé ; plus d'augmentation due, l'alerte de L2 demeure.
  await expect(janvier.locator('td').nth(4).locator('span').first()).toHaveText('Brouillon');
  await expect(celluleMontant(janvier)).toContainText('173,15 €');
  await expect(detailRang(janvier)).toHaveText([`${d2} : 20,00 € (TVA 20 %)`, `${d1} : 153,15 € (TVA 20 %)`]);
  await expect(detailRang(decembre)).toHaveText([`${d1} : 149,40 € (TVA 20 %)`, `${d2} : 20,00 € (TVA 20 %)`]);
  await expect(blocAugmentation(page).locator('p')).toHaveText([
    phraseAugmentation(A + 1),
    `Ligne « ${d2} », augmentation du 01-01-${A} : ${MESSAGE_DATE_DE_FIN}`,
    'Voir les augmentations à venir',
  ]);
  // Historique : l'augmentation, la plus récente, une seule fois, avec son résumé, son motif et son auteur.
  const historique = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
  const entrees = historique.locator('li');
  await expect(entrees.first().locator('span').first()).toHaveText('Augmentation annuelle d’une ligne');
  expect((await entrees.evaluateAll((items) => items.map((li) => li.querySelector('span')?.textContent ?? ''))).filter((l) => l === 'Augmentation annuelle d’une ligne')).toHaveLength(1);
  await expect(entrees.first()).toContainText(`Ligne « ${d1} » augmentée de 2,5 % au 01-01-${A} : prix unitaire HT 49,80 € → 51,05 € par mois`);
  await expect(entrees.first()).toContainText(`Motif : Augmentation annuelle de 2,5 % au 01-01-${A} (taux du contrat), posée à la création d’une facture d’échéance.`);
  await expect(entrees.first()).toContainText(new RegExp(` · \\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2} · ${assistante.name}`));
  const texteHistorique = (await historique.innerText()).replace(NBSP, ' ');
  expect(texteHistorique).not.toMatch(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|\d\.\d{2}(?!\d)|NaN|undefined|null|AUGMENTATION_LIGNE|augmentation:/);
  expect(ecritures, 'une seule écriture : la création du brouillon').toEqual([`POST /api/contrats-recurrents/${contrat.id}/echeances/${A}-01-01/facture`]);
  // La liste, par le lien de l'échéancier : L2 toujours non posée ; la ligne nouvelle, prévue au 01-01-(A+1) ; L1 close absente.
  const relectureListe = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents/augmentations');
  await blocAugmentation(page).getByRole('link', { name: 'Voir les augmentations à venir', exact: true }).click();
  expect((await relectureListe).status()).toBe(200);
  await expect.poll(async () => (await rangsListe(page, libelle)).map((rang) => rang.map(normaliser))).toEqual([
    [client1, libelle, `${d2}\nQuantité 1`, `01-01-${A}`, '2,5 %', '—', '—', `Non posée cette année\n${MESSAGE_DATE_DE_FIN}`],
    [client1, libelle, `${d1}\nQuantité 3`, `01-01-${A + 1}`, '2,5 %', '51,05 € → 52,33 €', '—', 'Prévue'],
  ]);

  // 4. Technicien : ni la page (retour à l'accueil, aucune réponse de la liste) ni la route (403).
  const pageTechnicien = await connexion(technicien);
  const reponsesTechnicien: Response[] = [];
  pageTechnicien.on('response', (r) => { if (new URL(r.url()).pathname === '/api/contrats-recurrents/augmentations') reponsesTechnicien.push(r); });
  await pageTechnicien.goto('/contrats-recurrents/augmentations', { waitUntil: 'networkidle' });
  await expect.poll(() => new URL(pageTechnicien.url()).pathname).toBe('/');
  await expect(pageTechnicien.locator('main')).not.toContainText(libelle);
  expect(reponsesTechnicien.filter((r) => r.ok()).map((r) => r.url()), 'aucune réponse de la liste pour le technicien').toEqual([]);
  const refus = await request.get(`${api}/contrats-recurrents/augmentations`, { headers: { Authorization: `Bearer ${jetonPour(technicien.id)}` } });
  expect(refus.status()).toBe(403);
});
