import { randomInt } from 'node:crypto';
import type { Locator, Page, Response } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-3b-2 : information avant reconduction d'un contrat récurrent (code de la consommation, art. L215-1).
// Réponse de Nelson du 22-12-2026 (21:00:33 UTC) au choix 8, mot pour mot : « Oui, liste et envoi noté » (#995) : « Iris affiche la
// date de reconduction, la date limite de non-reconduction et la fenêtre légale d'information (de 3 mois à 1 mois avant la date
// limite), liste les contrats à informer dans cette fenêtre et note l'envoi (date, canal, compte) en ajout seul, avec une alerte
// s'il manque. » Textes de l'avis de l'expert-comptable du 23-12-2026 sur K-3b-2 (T-A2-1, statuts S1 et S2, libellés A3). Choix
// par défaut, à confirmer (corps de la PR) : avertissement d'un envoi hors de la fenêtre confirmé par son texte exact ; annulation
// motivée, l'envoi restant listé ; mêmes droits que le registre.
//
// Parcours critique (document de preuve de l'information du client, droits), dans Chromium, par l'assistante technique :
//  1. fiche d'un abonnement d'un client « Particulier » à reconduction tacite, commencé le 15 du mois, neuf mois avant ce mois-ci
//     (engagement et reconduction de 12 mois, préavis de 1 mois) : reconduction le 15 du troisième mois à venir, date limite le
//     14 du deuxième, fenêtre du 14 du mois dernier au 14 du mois prochain (ouverte ce jour, quel qu'il soit), en JJ-MM-AAAA ;
//     noter un envoi daté du 1er du mois dernier : l'avertissement « prématuré » s'affiche, au texte de l'avis ; le confirmer ;
//     l'envoi apparaît (« Lettre nominative dédiée », avertissement gardé), le statut reste « à informer », à renouveler ; noter
//     un envoi du jour par courrier électronique : « Informé le … » ; l'annuler avec un motif : il reste listé, barré par son
//     motif, et le contrat redevient « à informer » ;
//  2. la page « Reconductions à informer », ouverte par le lien du registre, liste le contrat (client, libellé, dates), et son lien
//     mène à la fiche ;
//  3. un technicien n'a ni le lien (le registre ne lui est pas ouvert) ni la page (retour à l'accueil, aucune réponse de la liste),
//     et la route lui répond 403.
// Données propres au fichier (clients, comptes et contrats créés ici) : aucun autre parcours n'en dépend.

// --- Dates du parcours, relatives au jour de la société (fixtures.dateDuJour, Europe/Paris), au 15 et au 14 de chaque mois ---
const [, moisCourant, anneeCourante] = dateDuJour().split('-').map(Number);
// Le 1er ou le 14/15 du mois courant décalé de n mois, en JJ-MM-AAAA (jamais de fin de mois : aucun plafonnement).
const leDuMois = (jour: number, n: number) => {
  const total = anneeCourante * 12 + (moisCourant - 1) + n;
  return `${String(jour).padStart(2, '0')}-${String((total % 12) + 1).padStart(2, '0')}-${Math.floor(total / 12)}`;
};
const DEBUT = leDuMois(15, -9);
const RECONDUCTION = leDuMois(15, 3);
// Préavis de 1 mois, « de date à date » : une demande reçue le 14 du deuxième mois prend effet le 14 du troisième, veille de la
// reconduction ; reçue le 15, le jour même. Fenêtre : trois mois à un mois avant la date limite.
const DATE_LIMITE = leDuMois(14, 2);
const FENETRE_DEBUT = leDuMois(14, -1);
const FENETRE_FIN = leDuMois(14, 1);
const ENVOI_PREMATURE = leDuMois(1, -1);

const TEXTES = {
  // T-A2-1 de l'avis (fenêtre ouverte).
  prematuree: `L’information est prématurée : elle doit être adressée au plus tôt le ${FENETRE_DEBUT}, trois mois avant la date limite de non-reconduction du ${DATE_LIMITE} (code de la consommation, art. L215-1). Envoyez une nouvelle information entre le ${FENETRE_DEBUT} et le ${FENETRE_FIN}. Confirmez pour noter cet envoi tel qu’il a eu lieu.`,
  aInformer: `À informer entre le ${FENETRE_DEBUT} et le ${FENETRE_FIN}`,
  aRenouveler: `À informer entre le ${FENETRE_DEBUT} et le ${FENETRE_FIN} (envoi du ${ENVOI_PREMATURE} prématuré : à renouveler)`,
  informe: (jour: string) => `Informé le ${jour}`,
};

const section = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Information avant reconduction', exact: true }) });
// Termes et valeurs des listes de définitions de la section, tels qu'affichés.
const definitions = (portee: Locator) => portee.locator('dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? '']));
// Rangées du tableau des envois : [reconduction, date d'envoi, canal, référence, noté, état], textes tels qu'affichés (innerText :
// l'avertissement confirmé, sur sa propre ligne, est séparé du nom de l'auteur).
const envois = (page: Page) => section(page).getByRole('table', { name: 'Envois de l’information notés' }).locator('tbody tr')
  .evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td as HTMLElement).innerText.replace(/\s+/g, ' ').trim())));

type Contrat = { id: string; libelle: string };

test.describe('information avant reconduction d’un contrat récurrent (K-3b-2, L215-1)', () => {
  test('fiche : reconduction, date limite et fenêtre en JJ-MM-AAAA ; un envoi prématuré se note après confirmation de l’avertissement de l’avis et reste « à renouveler » ; un envoi du jour donne « Informé le … » ; son annulation motivée le laisse listé, barré, et le contrat redevient « à informer »', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async <T>(path: string, data: object, statut = 201): Promise<T> => {
      const reponse = await request.post(`${api}${path}`, { headers, data });
      expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
      return reponse.json() as Promise<T>;
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await envoyer<{ id: string; raisonSociale: string }>('/clients', { raisonSociale: `Particulier reconduction ${suffixe}`, typeClient: 'PARTICULIER' });
    const contrat = await envoyer<Contrat>('/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement à informer ${suffixe}`, dateDebut: DEBUT, periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
      dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1,
    });
    const assistante = await envoyer<{ id: string; name: string }>('/users', { email: `k3b2.at.${suffixe}@iris.test`, name: `Assistante reconduction ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    const aujourdhui = dateDuJour();

    const page = await connexion(assistante);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: contrat.libelle })).toBeVisible();
    const bloc = section(page);
    await expect(bloc).toBeVisible();
    expect(await definitions(bloc)).toEqual([
      ['Reconduction le', RECONDUCTION], ['Date limite de non-reconduction', DATE_LIMITE],
      ['Fenêtre d’information', `du ${FENETRE_DEBUT} au ${FENETRE_FIN}`], ['Statut', TEXTES.aInformer],
    ]);
    await expect(bloc.getByRole('alert')).toHaveCount(0);
    await expect(bloc.getByRole('table', { name: 'Envois de l’information notés' })).toHaveCount(0);

    // Envoi prématuré : l'avertissement de l'avis (T-A2-1) s'affiche ; rien n'est noté avant la confirmation.
    await bloc.getByRole('button', { name: 'Noter un envoi', exact: true }).click();
    const formulaire = bloc.getByRole('form', { name: 'Noter un envoi de l’information' });
    await expect(formulaire.getByLabel('Reconduction visée')).toHaveValue(`${RECONDUCTION.slice(6)}-${RECONDUCTION.slice(3, 5)}-${RECONDUCTION.slice(0, 2)}`);
    await expect(formulaire.getByLabel('Reconduction visée').locator('option')).toHaveText([RECONDUCTION]);
    await formulaire.getByLabel('Date de l’envoi (JJ-MM-AAAA)').fill(ENVOI_PREMATURE);
    await formulaire.getByRole('radio', { name: 'Lettre nominative dédiée', exact: true }).check();
    await formulaire.getByLabel('Référence (facultative)').fill(`1A 000 ${suffixe}`);
    const refus = page.waitForResponse((r) => r.url().endsWith(`/contrats-recurrents/${contrat.id}/reconduction/envois`) && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Noter l’envoi', exact: true }).click();
    expect((await refus).status()).toBe(409);
    await expect(formulaire.getByRole('alert')).toHaveText(TEXTES.prematuree);
    await expect(bloc.getByRole('table', { name: 'Envois de l’information notés' })).toHaveCount(0);
    const confirmation = page.waitForResponse((r) => r.url().endsWith(`/contrats-recurrents/${contrat.id}/reconduction/envois`) && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Confirmer l’envoi', exact: true }).click();
    expect((await confirmation).status()).toBe(201);
    await expect(formulaire).toHaveCount(0);
    await expect.poll(() => envois(page)).toHaveLength(1);
    const [premier] = await envois(page);
    expect([premier[0], premier[1], premier[2], premier[3]]).toEqual([RECONDUCTION, ENVOI_PREMATURE, 'Lettre nominative dédiée', `1A 000 ${suffixe}`]);
    expect(premier[4]).toMatch(new RegExp(`^${aujourdhui} \\d{2}:\\d{2} par ${assistante.name} Avertissement confirmé : `));
    expect(premier[4]).toContain(TEXTES.prematuree);
    expect(premier[5]).toBe('Annuler l’envoi');
    await expect(bloc.locator('dd').filter({ hasText: 'À informer' })).toHaveText(TEXTES.aRenouveler);

    // Envoi conforme, daté du jour, par courrier électronique, sans référence : aucun avertissement, « Informé le … ».
    await bloc.getByRole('button', { name: 'Noter un envoi', exact: true }).click();
    await formulaire.getByLabel('Date de l’envoi (JJ-MM-AAAA)').fill(aujourdhui);
    await formulaire.getByRole('radio', { name: 'Courrier électronique dédié', exact: true }).check();
    await formulaire.getByRole('button', { name: 'Noter l’envoi', exact: true }).click();
    await expect(formulaire).toHaveCount(0);
    await expect.poll(() => envois(page)).toHaveLength(2);
    const [conforme] = await envois(page);
    expect([conforme[0], conforme[1], conforme[2], conforme[3]]).toEqual([RECONDUCTION, aujourdhui, 'Courrier électronique dédié', '—']);
    expect(conforme[4]).toMatch(new RegExp(`^${aujourdhui} \\d{2}:\\d{2} par ${assistante.name}$`));
    expect(await definitions(bloc)).toEqual([
      ['Reconduction le', RECONDUCTION], ['Date limite de non-reconduction', DATE_LIMITE],
      ['Fenêtre d’information', `du ${FENETRE_DEBUT} au ${FENETRE_FIN}`], ['Statut', TEXTES.informe(aujourdhui)],
    ]);

    // Annulation motivée de l'envoi conforme : il reste listé, barré par son motif ; le contrat redevient « à informer ».
    const motif = `Courriel envoyé à une mauvaise adresse ${suffixe}`;
    await bloc.getByRole('row').filter({ hasText: 'Courrier électronique dédié' }).getByRole('button', { name: 'Annuler l’envoi', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Annuler l’envoi noté' });
    await expect(dialogue).toBeVisible();
    await dialogue.getByLabel('Motif (obligatoire)').fill(motif);
    const annulation = page.waitForResponse((r) => r.url().includes(`/contrats-recurrents/${contrat.id}/reconduction/envois/`) && r.url().endsWith('/annulation'));
    await dialogue.getByRole('button', { name: 'Annuler l’envoi', exact: true }).click();
    expect((await annulation).status()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    await expect.poll(async () => (await envois(page))[0]?.[5]).toMatch(new RegExp(`^Annulé le ${aujourdhui} \\d{2}:\\d{2} par ${assistante.name} : ${motif}$`));
    expect(await envois(page)).toHaveLength(2);
    expect((await envois(page))[1][5]).toBe('Annuler l’envoi');
    await expect(bloc.locator('dd').filter({ hasText: 'À informer' })).toHaveText(TEXTES.aRenouveler);
    // Ni code, ni date AAAA-MM-JJ, ni valeur brute dans la section (texte rendu, cellules séparées ; les suffixes chiffrés des
    // noms ne se collent pas aux dates).
    expect(await bloc.innerText()).not.toMatch(/(?<![\d-])\d{4}-\d{2}-\d{2}(?!\d)|LETTRE_NOMINATIVE|COURRIEL_DEDIE|A_INFORMER|INFORME\b|null|undefined/);
  });

  test('liste : la page « Reconductions à informer », ouverte depuis le registre, liste le contrat dans sa fenêtre (client, libellé du contrat, reconduction, date limite, fin de la fenêtre, en JJ-MM-AAAA), et son lien mène à la fiche', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async <T>(path: string, data: object, statut = 201): Promise<T> => {
      const reponse = await request.post(`${api}${path}`, { headers, data });
      expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
      return reponse.json() as Promise<T>;
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await envoyer<{ id: string; raisonSociale: string }>('/clients', { raisonSociale: `Particulier liste reconduction ${suffixe}`, typeClient: 'PARTICULIER' });
    const contrat = await envoyer<Contrat>('/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement listé ${suffixe}`, dateDebut: DEBUT, periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
      dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1,
    });
    const assistante = await envoyer<{ id: string }>('/users', { email: `k3b2.liste.${suffixe}@iris.test`, name: `Assistante liste ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });

    const page = await connexion(assistante);
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents/reconductions');
    await page.getByRole('link', { name: 'Reconductions à informer', exact: true }).click();
    expect((await lecture).status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'Reconductions à informer' })).toBeVisible();
    const tableau = page.getByRole('table', { name: 'Reconductions à informer' });
    const rangee = tableau.locator('tbody tr').filter({ hasText: client.raisonSociale });
    await expect(rangee).toHaveCount(1);
    const cellules = await rangee.locator('td').allTextContents();
    expect([cellules[0], cellules[2], cellules[3], cellules[4]]).toEqual([client.raisonSociale, RECONDUCTION, DATE_LIMITE, FENETRE_FIN]);
    await expect(page.getByRole('heading', { level: 2, name: 'Alertes' })).toBeVisible();
    expect(await page.locator('main').innerText()).not.toMatch(/(?<![\d-])\d{4}-\d{2}-\d{2}(?!\d)/);
    // Le contrat est nommé par son libellé (et non par le libellé de son statut, « À informer entre le … »).
    expect(cellules[1], 'colonne « Contrat »').toBe(contrat.libelle);
    await rangee.getByRole('link', { name: contrat.libelle, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/contrats-recurrents/${contrat.id}$`));
    await expect(page.getByRole('heading', { level: 1, name: contrat.libelle })).toBeVisible();
  });

  test('droits : un technicien n’a ni le lien « Reconductions à informer » ni la page (retour à l’accueil, aucune réponse de la liste), et les routes de la liste, du calendrier et de l’envoi lui répondent 403', async ({ connexion, request, session }) => {
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async <T>(path: string, data: object, statut = 201): Promise<T> => {
      const reponse = await request.post(`${api}${path}`, { headers, data });
      expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
      return reponse.json() as Promise<T>;
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await envoyer<{ id: string }>('/clients', { raisonSociale: `Particulier refus reconduction ${suffixe}`, typeClient: 'PARTICULIER' });
    const contrat = await envoyer<Contrat>('/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement refusé au technicien ${suffixe}`, dateDebut: DEBUT, periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
      dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1,
    });
    const technicien = await envoyer<{ id: string }>('/users', { email: `k3b2.tech.${suffixe}@iris.test`, name: `Technicien reconduction ${suffixe}`, role: 'TECHNICIEN' });

    const page = await connexion(technicien);
    const reponses: Response[] = [];
    page.on('response', (r) => { if (new URL(r.url()).pathname.startsWith('/api/contrats-recurrents')) reponses.push(r); });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByRole('link', { name: 'Reconductions à informer' })).toHaveCount(0);
    for (const chemin of ['/contrats-recurrents', '/contrats-recurrents/reconductions', `/contrats-recurrents/${contrat.id}`]) {
      await page.goto(chemin, { waitUntil: 'networkidle' });
      await expect.poll(() => new URL(page.url()).pathname, chemin).toBe('/');
      await expect(page.getByRole('link', { name: 'Reconductions à informer' }), chemin).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Reconductions à informer' }), chemin).toHaveCount(0);
      await expect(page.locator('main'), chemin).not.toContainText(contrat.libelle);
    }
    expect(reponses.filter((r) => r.ok()).map((r) => r.url()), 'aucune réponse des contrats récurrents pour le technicien').toEqual([]);
    const jeton = { Authorization: `Bearer ${jetonPour(technicien.id)}` };
    const garde = 'Accès réservé à l’administration et à l’assistante technique.';
    for (const [methode, chemin, data] of [
      ['get', '/contrats-recurrents/reconductions', undefined], ['get', `/contrats-recurrents/${contrat.id}/reconduction`, undefined],
      ['post', `/contrats-recurrents/${contrat.id}/reconduction/envois`, { dateReconduction: RECONDUCTION, dateEnvoi: dateDuJour(), canal: 'LETTRE_NOMINATIVE' }],
    ] as const) {
      const refus = methode === 'get' ? await request.get(`${api}${chemin}`, { headers: jeton }) : await request.post(`${api}${chemin}`, { headers: jeton, data });
      expect(refus.status(), chemin).toBe(403);
      expect((await refus.json()).error, chemin).toBe(garde);
    }
    const calendrier = await request.get(`${api}/contrats-recurrents/${contrat.id}/reconduction`, { headers });
    expect((await calendrier.json()).envois, 'aucun envoi noté par le technicien').toEqual([]);
  });
});
