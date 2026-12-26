import { randomInt } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot J-1 : Administration → Calendrier (cadrage : #1065 et son commentaire de réponses). Réponses de Nelson du 26-12-2026 :
// Q-J-4 « Faut-il distinguer les heures de nuit, de week-end et fériées ? » : « Non » (« Les horaires servent au planning : heures
// proposées, jours non ouvrés et fériés grisés. ») ; Q-986-1 « Confirmez-vous les jours ouvrés livrés : lundi au vendredi, hors
// fériés légaux ? » : « Oui, tel quel ».
// Cadrage de Claude Code : nouvel onglet « Calendrier » d'Administration, seul éditeur des jours ouvrés et fériés (lot K-2c,
// auparavant réglés depuis la facturation automatique) et des horaires du matin et de l'après-midi : « Modifier les horaires »,
// champs « Début du matin »…, « Enregistrer les horaires », « Horaires de la société enregistrés. » ; PUT /api/parametres réservé à
// l'administration (requireAdmin ; isAdminRole à l'écran, directeur compris), refus 400 du serveur affichés, journal des
// paramètres. Droits : choix par défaut, à confirmer (règle 5 ; docs/MODELE-DROITS-COMPTES.md).
//
// Parcours critique (réglage journalisé de l'administration), dans Chromium. État partagé (calendrier, horaires) lu avant, mis à
// l'installation au départ, rétabli à la fin : le parcours ne dépend d'aucun autre fichier.
// Étapes :
//  1. l'onglet « Calendrier » : jours ouvrés de l'installation, « Aucun horaire réglé… », boutons des deux éditeurs ;
//  2. horaires refusés par le serveur, message affiché, rien d'enregistré : plage incomplète, fin avant le début, matin qui finit
//     après le début de l'après-midi ;
//  3. horaires enregistrés : un seul PUT, des horaires seuls ; « Horaires de la société enregistrés. », résumé relu ; « Annuler »
//     n'envoie rien ; une plage vidée envoie null ;
//  4. jours ouvrés réglés dans le même onglet, horaires gardés ;
//  5. le directeur a l'onglet et ses boutons ; l'assistante technique ne l'a pas ;
//  6. journal d'administration : le changement des horaires, en français, sans nom technique de champ.

type Parametres = {
  joursOuvres: number[]; joursFeries: string[];
  horaireMatinDebut: string | null; horaireMatinFin: string | null; horaireApresMidiDebut: string | null; horaireApresMidiFin: string | null;
};
const FERIES_LEGAUX = ['JOUR_DE_L_AN', 'LUNDI_DE_PAQUES', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945', 'ASCENSION', 'LUNDI_DE_PENTECOTE', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL'];
const LIBELLE_FERIES_LEGAUX = '1er janvier, lundi de Pâques, 1er mai, 8 mai, Ascension, lundi de Pentecôte, 14 juillet, 15 août, 1er novembre, 11 novembre et 25 décembre';
// Textes de l'écran (CalendrierSociete.tsx, CalendrierHorairesSociete.tsx, lib/horaires.ts) et du serveur (commun/horaires.ts).
const texteJoursOuvres = (jours: string) => `Jours ouvrés de la société : ${jours}, hors jours fériés retenus (${LIBELLE_FERIES_LEGAUX}). La facturation automatique n’émet rien un jour non ouvré ; le planning grise ces jours.`;
const SUITE_HORAIRES = ' Ils servent seulement à proposer des heures au planning.';
const SANS_HORAIRES = `Aucun horaire réglé : le planning propose 09:00 pour placer une intervention et 08:00 à 12:00 pour des heures précises.${SUITE_HORAIRES}`;
const REFUS_PLAGE = 'Une plage se saisit avec son heure de début et son heure de fin, la fin après le début, ou reste vide.';
const REFUS_ORDRE = 'Le matin finit au plus tard quand l’après-midi commence.';
const NOMS_TECHNIQUES = ['horaireMatinDebut', 'horaireMatinFin', 'horaireApresMidiDebut', 'horaireApresMidiFin'];

const section = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Calendrier et horaires de la société', exact: true }) });
const plage = (debut: string | null, fin: string | null) => (debut && fin ? { debut, fin } : null);

test('Administration → Calendrier : l’administration règle les horaires du matin et de l’après-midi (refus du serveur affichés, plage vidée, annulation sans envoi) et les jours ouvrés, journalisés en français ; le directeur a l’onglet, l’assistante technique non', async ({ connexion, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post' | 'put', path: string, data?: object) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const lireHoraires = async () => {
    const p = await envoyer<Parametres>('get', '/parametres');
    return [p.horaireMatinDebut, p.horaireMatinFin, p.horaireApresMidiDebut, p.horaireApresMidiFin];
  };
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const origine = await envoyer<Parametres>('get', '/parametres');
  expect('horaireMatinDebut' in origine && 'horaireApresMidiFin' in origine, 'GET /api/parametres rend les horaires').toBe(true);
  try {
    await envoyer('put', '/parametres', { joursOuvres: [1, 2, 3, 4, 5], joursFeries: FERIES_LEGAUX, horaires: { matin: null, apresMidi: null } });

    // 1. L'onglet « Calendrier ».
    const page = await connexion('SA');
    const reglages: string[] = [];
    page.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres') reglages.push(r.postData() ?? ''); });
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Calendrier', exact: true }).click();
    const zone = section(page);
    await expect(zone).toHaveCount(1);
    await expect(zone.getByRole('heading', { level: 3, name: 'Jours ouvrés', exact: true })).toBeVisible();
    await expect(zone.getByRole('heading', { level: 3, name: 'Horaires', exact: true })).toBeVisible();
    await expect(zone.getByText(texteJoursOuvres('du lundi au vendredi'), { exact: true })).toBeVisible();
    await expect(zone.getByText(SANS_HORAIRES, { exact: true })).toBeVisible();
    await expect(zone.getByRole('button', { name: 'Modifier les jours ouvrés…', exact: true })).toBeVisible();
    // Seul éditeur : le calendrier modifiable ne dit pas « Réglés par l’administration ».
    await expect(zone.getByText(/Réglés par l’administration/)).toHaveCount(0);

    // 2. Saisie : quatre champs vides ; refus du serveur affichés sans rien enregistrer.
    await zone.getByRole('button', { name: 'Modifier les horaires', exact: true }).click();
    const matin = zone.getByRole('group', { name: 'Matin', exact: true });
    const apresMidi = zone.getByRole('group', { name: 'Après-midi', exact: true });
    const debutMatin = matin.getByLabel('Début du matin', { exact: true });
    const finMatin = matin.getByLabel('Fin du matin', { exact: true });
    const debutApresMidi = apresMidi.getByLabel('Début de l’après-midi', { exact: true });
    const finApresMidi = apresMidi.getByLabel('Fin de l’après-midi', { exact: true });
    for (const champ of [debutMatin, finMatin, debutApresMidi, finApresMidi]) await expect(champ).toHaveValue('');
    const enregistrer = zone.getByRole('button', { name: 'Enregistrer les horaires', exact: true });
    const refuser = async (message: string, quoi: string) => {
      const reponse = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
      await enregistrer.click();
      expect((await reponse).status(), quoi).toBe(400);
      await expect(zone.getByRole('alert')).toHaveText(message);
      expect(await lireHoraires(), `${quoi} : rien d’enregistré`).toEqual([null, null, null, null]);
    };
    // Plage incomplète : début du matin seul.
    await debutMatin.fill('07:30');
    await refuser(REFUS_PLAGE, 'plage incomplète');
    // Fin avant le début.
    await finMatin.fill('07:00');
    await refuser(REFUS_PLAGE, 'fin avant le début');
    // Matin qui finit après le début de l'après-midi.
    await finMatin.fill('12:15');
    await debutApresMidi.fill('12:00');
    await finApresMidi.fill('17:20');
    await refuser(REFUS_ORDRE, 'matin qui empiète sur l’après-midi');
    expect(JSON.parse(reglages[2])).toEqual({ horaires: { matin: { debut: '07:30', fin: '12:15' }, apresMidi: { debut: '12:00', fin: '17:20' } } });

    // 3. Horaires enregistrés : un seul PUT, des horaires seuls (le calendrier n'est pas renvoyé).
    await debutApresMidi.fill('13:45');
    const enregistrement = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
    await enregistrer.click();
    expect((await enregistrement).status()).toBe(200);
    expect(reglages).toHaveLength(4);
    expect(JSON.parse(reglages[3])).toEqual({ horaires: { matin: { debut: '07:30', fin: '12:15' }, apresMidi: { debut: '13:45', fin: '17:20' } } });
    await expect(zone.getByRole('status')).toHaveText('Horaires de la société enregistrés.');
    await expect(zone.getByText(`Horaires de la société : matin de 07:30 à 12:15, après-midi de 13:45 à 17:20.${SUITE_HORAIRES}`, { exact: true })).toBeVisible();
    await expect(zone.getByRole('group', { name: 'Matin', exact: true })).toHaveCount(0);
    expect(await lireHoraires()).toEqual(['07:30', '12:15', '13:45', '17:20']);
    // « Annuler » : champs préremplis, rien n'est envoyé.
    await zone.getByRole('button', { name: 'Modifier les horaires', exact: true }).click();
    await expect(debutMatin).toHaveValue('07:30');
    await expect(finApresMidi).toHaveValue('17:20');
    await debutMatin.fill('06:00');
    await zone.getByRole('button', { name: 'Annuler', exact: true }).click();
    expect(reglages).toHaveLength(4);
    await expect(zone.getByText(`Horaires de la société : matin de 07:30 à 12:15, après-midi de 13:45 à 17:20.${SUITE_HORAIRES}`, { exact: true })).toBeVisible();
    // Après-midi vidé : la plage part à null, le matin reste.
    await zone.getByRole('button', { name: 'Modifier les horaires', exact: true }).click();
    await debutApresMidi.fill('');
    await finApresMidi.fill('');
    const vidage = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
    await enregistrer.click();
    expect((await vidage).status()).toBe(200);
    expect(JSON.parse(reglages[4])).toEqual({ horaires: { matin: { debut: '07:30', fin: '12:15' }, apresMidi: null } });
    await expect(zone.getByText(`Horaires de la société : matin de 07:30 à 12:15.${SUITE_HORAIRES}`, { exact: true })).toBeVisible();
    expect(await lireHoraires()).toEqual(['07:30', '12:15', null, null]);

    // 4. Jours ouvrés réglés dans le même onglet : le samedi retenu ; les horaires restent.
    await zone.getByRole('button', { name: 'Modifier les jours ouvrés…', exact: true }).click();
    await zone.getByRole('group', { name: 'Jours de la semaine ouvrés' }).getByRole('checkbox', { name: 'samedi', exact: true }).check();
    const jours = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
    await zone.getByRole('button', { name: 'Enregistrer les jours ouvrés', exact: true }).click();
    expect((await jours).status()).toBe(200);
    expect(Object.keys(JSON.parse(reglages[5])).sort()).toEqual(['joursFeries', 'joursOuvres']);
    await expect(zone.getByRole('status')).toHaveText('Calendrier de la société enregistré.');
    await expect(zone.getByText(texteJoursOuvres('du lundi au samedi'), { exact: true })).toBeVisible();
    await expect(zone.getByText(`Horaires de la société : matin de 07:30 à 12:15.${SUITE_HORAIRES}`, { exact: true })).toBeVisible();
    expect((await envoyer<Parametres>('get', '/parametres')).joursOuvres).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await lireHoraires()).toEqual(['07:30', '12:15', null, null]);

    // 5. Le directeur a l'onglet et ses deux éditeurs ; l'assistante technique ne l'a pas (et son réglage est refusé).
    const directeur = await envoyer<{ id: string }>('post', '/users', { email: `j1.directeur.${suffixe}@iris.test`, name: `Directeur J1 ${suffixe}`, role: 'DIRECTEUR' });
    const pageDirecteur = await connexion(directeur);
    await pageDirecteur.goto('/admin', { waitUntil: 'networkidle' });
    await pageDirecteur.getByRole('button', { name: 'Calendrier', exact: true }).click();
    await expect(section(pageDirecteur).getByRole('button', { name: 'Modifier les horaires', exact: true })).toBeVisible();
    await expect(section(pageDirecteur).getByRole('button', { name: 'Modifier les jours ouvrés…', exact: true })).toBeVisible();
    const assistante = await envoyer<{ id: string }>('post', '/users', { email: `j1.assistante.${suffixe}@iris.test`, name: `Assistante technique J1 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    const pageAssistante = await connexion(assistante);
    await pageAssistante.goto('/admin', { waitUntil: 'networkidle' });
    await expect(pageAssistante.getByRole('heading', { name: 'Administration & Paramétrage' })).toBeVisible();
    await expect(pageAssistante.getByRole('button', { name: 'Calendrier', exact: true })).toHaveCount(0);
    await expect(section(pageAssistante)).toHaveCount(0);
    const refusAssistante = await request.put(`${api}/parametres`, { headers: { Authorization: `Bearer ${jetonPour(assistante.id)}` }, data: { horaires: { matin: null, apresMidi: null } } });
    expect(refusAssistante.status(), await refusAssistante.text()).toBe(403);
    expect(await lireHoraires()).toEqual(['07:30', '12:15', null, null]);

    // 6. Journal d'administration : l'entrée du vidage de l'après-midi, avant et après, en français (libellés de l'écran,
    // comme les jours ouvrés), sans nom technique de champ. Lecture écartée : « horaireApresMidiDebut : 13:45 » à l'écran.
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const tableau = page.getByRole('table', { name: 'Entrées du journal' });
    const entree = tableau.locator('tbody tr').filter({ has: page.locator('td:nth-child(6)', { hasText: '13:45' }) }).first();
    await expect(entree.locator('td:nth-child(6)')).toContainText('17:20');
    for (const nom of NOMS_TECHNIQUES) await expect(tableau, `journal : ${nom}`).not.toContainText(nom);
  } finally {
    const retabli = await request.put(`${api}/parametres`, {
      headers,
      data: {
        joursOuvres: origine.joursOuvres, joursFeries: origine.joursFeries,
        horaires: { matin: plage(origine.horaireMatinDebut, origine.horaireMatinFin), apresMidi: plage(origine.horaireApresMidiDebut, origine.horaireApresMidiFin) },
      },
    });
    expect(retabli.ok(), await retabli.text()).toBeTruthy();
  }
});
