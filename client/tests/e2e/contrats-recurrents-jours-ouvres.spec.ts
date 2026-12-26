import { randomInt } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-2c (PR #986) : calendrier de la société et jour non ouvré de la facturation automatique des contrats récurrents.
// Réponse de Nelson du 22-12-2026 (10:32:22 UTC) à « Quand émettre la facture d'une période prévue un week-end ou un jour
// férié ? » : « Le jour ouvré suivant ». Cadrage du lot : jours ouvrés et jours fériés retenus réglés par l'administration
// (PUT /api/parametres, journalisé), lus par l'assistante technique dans l'état de la facturation automatique ; un jour non
// ouvré, le passage lancé à la main est refusé (409) et l'écran grise « Lancer la facturation maintenant » ; à l'installation,
// du lundi au vendredi hors les onze jours fériés légaux (choix par défaut, à confirmer).
//
// Parcours critique (émission des factures, droits, journal), dans Chromium. Le parcours ne dépend pas du jour où il tourne
// (consigne de Claude Code) : il part de « tous les jours ouvrés, aucun jour férié », puis rend non ouvré le jour de la semaine
// d'aujourd'hui (jour civil de la société, dateDuJour) et retient deux jours fériés à date fixe (1er janvier et 25 décembre ; 14 juillet et 15 août quand l'un des deux est aujourd'hui),
// dont il déduit lui-même le prochain jour ouvré. Il ne lance aucun passage qui émette : le seul passage demandé l'est un jour
// non ouvré, et refusé.
// Lot J-1 (#1065 ; réponses de Nelson du 26-12-2026 à Q-J-4, « Non », et à Q-986-1, « Oui, tel quel ») : le calendrier se règle
// dans Administration → Calendrier, seul éditeur ; la section « Facturation automatique » l'affiche en lecture, pour tous, avec le
// texte « Jours ouvrés de la société : … La facturation automatique n’émet rien un jour non ouvré ; le planning grise ces jours.
// Réglés par l’administration (Administration → Calendrier). » (cadrage de Claude Code). Le parcours règle donc le calendrier dans
// l'onglet « Calendrier » et en lit l'effet dans la facturation automatique.
// Étapes :
//  1. l'administration voit, dans la section « Facturation automatique » (réglage actif), « Jours ouvrés de la société : tous les
//     jours, hors jours fériés retenus (aucun). … », en lecture, sans « Modifier les jours ouvrés… », et « Lancer la facturation
//     maintenant » actif ;
//  2. dans Administration → Calendrier, « Modifier les jours ouvrés… » : sept jours cochés, treize jours fériés décochés, note des
//     jours fériés (jour férié travaillé à décocher, jours fériés non proposés) ; sans aucun jour, « Enregistrer les jours ouvrés »
//     est inactif ; rien n'est enregistré avant de cliquer ;
//  3. le jour d'aujourd'hui décoché, les deux jours fériés à date fixe cochés, « Enregistrer les jours ouvrés » : « Calendrier de
//     la société enregistré. », le texte du calendrier relu ; dans la facturation automatique, le texte relu, la note « Aujourd’hui
//     n’est pas un jour ouvré : la facturation automatique n’émet aucune facture avant le JJ-MM-AAAA. », « Lancer la facturation
//     maintenant » grisé ; l'API rend le même calendrier et refuse le passage (409) sans rien écrire ;
// Textes de l'avis de l'expert-comptable sur #986 : « la facturation automatique n’émet… » (N-986-4 : une facture à la main
// reste possible un jour non ouvré ; écarte « Iris n’émet… », texte d'avant l'avis ; le texte de J-1, « La facturation automatique
// n’émet rien un jour non ouvré », le garde) ; libellé du vendredi saint et note des
// jours fériés (N-986-5, d'après la fiche F2405 de Service-Public ; écarte « vendredi saint (Alsace-Moselle) » et la note
// d'avant l'avis, muette sur le jour férié travaillé et limitée aux départements d'outre-mer).
//  4. l'assistante technique lit le calendrier, « Réglés par l’administration (Administration → Calendrier). », sans bouton ;
//     même note, bouton grisé ; ses appels du passage (409) et du réglage (403) ne changent rien ;
//  5. l'administration recoche le jour dans Administration → Calendrier : dans la facturation automatique, la note disparaît, le
//     bouton revient ; le journal d'administration dit, en français, les deux changements (« Jours ouvrés : … » et « Jours fériés
//     retenus : … », avant et après), sans code ;
//  6. calendrier et réglage d'origine rétablis (les autres parcours partagent la base).

type Calendrier = { joursOuvres: number[]; joursFeries: string[] };
type Etat = { facturationAutomatiqueDepuis: string | null; jourOuvre: boolean; prochainJourOuvre: string | null; calendrier: Calendrier; derniereExecution: { id: string } | null };

const TOUS_LES_JOURS = [1, 2, 3, 4, 5, 6, 7];
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const JOURS_FERIES_ECRAN = ['1er janvier', 'vendredi saint (Alsace-Moselle, communes ayant un temple protestant ou une église mixte)', 'lundi de Pâques', '1er mai', '8 mai', 'Ascension', 'lundi de Pentecôte', '14 juillet', '15 août', '1er novembre', '11 novembre', '25 décembre', '26 décembre (Alsace-Moselle)'];
// Libellé des six jours ouvrés qui restent quand le jour de numéro ISO `n` ne l'est plus (libelleJoursOuvres, écrit en clair
// pour chaque cas : « du … au … » pour des jours qui se suivent, sinon la liste). Lectures écartées : les numéros ou les codes
// à l'écran ; « du lundi au dimanche » malgré le jour retiré ; une liste sans « et ».
const SIX_JOURS: Record<number, string> = {
  1: 'du mardi au dimanche',
  2: 'lundi, mercredi, jeudi, vendredi, samedi et dimanche',
  3: 'lundi, mardi, jeudi, vendredi, samedi et dimanche',
  4: 'lundi, mardi, mercredi, vendredi, samedi et dimanche',
  5: 'lundi, mardi, mercredi, jeudi, samedi et dimanche',
  6: 'lundi, mardi, mercredi, jeudi, vendredi et dimanche',
  7: 'du lundi au samedi',
};
// Texte du calendrier (CalendrierSociete.tsx, lot J-1) ; en lecture, il se termine par REGLES_PAR_ADMINISTRATION.
const texteCalendrier = (jours: string, feries: string) => `Jours ouvrés de la société : ${jours}, hors jours fériés retenus (${feries}). La facturation automatique n’émet rien un jour non ouvré ; le planning grise ces jours.`;
const REGLES_PAR_ADMINISTRATION = ' Réglés par l’administration (Administration → Calendrier).';
const noteJourNonOuvre = (prochain: string) => `Aujourd’hui n’est pas un jour ouvré : la facturation automatique n’émet aucune facture avant le ${prochain}.`;
const refusJourNonOuvre = (aujourdhui: string, prochain: string) => `Aujourd’hui, ${aujourdhui}, n’est pas un jour ouvré : la facturation automatique n’émet aucune facture ce jour-là. Prochain jour ouvré : ${prochain}.`;
const NOTE_JOURS_FERIES = 'Décochez un jour férié travaillé par la société (le lundi de Pentecôte, journée de solidarité, par exemple). Les jours fériés propres à l’outre-mer (départements et régions d’outre-mer, Saint-Barthélemy, Saint-Martin) et les jours fériés locaux ne sont pas encore proposés.';

const pad = (n: number) => String(n).padStart(2, '0');
const enJour = (d: Date) => `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
const isoDe = (jjmmaaaa: string) => `${jjmmaaaa.slice(6, 10)}-${jjmmaaaa.slice(3, 5)}-${jjmmaaaa.slice(0, 2)}`;
const section = (page: Page) => page.getByRole('region', { name: 'Facturation automatique' });
// Administration → Calendrier (lot J-1), seul éditeur du calendrier.
const ongletCalendrier = async (page: Page) => {
  await page.goto('/admin', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Calendrier', exact: true }).click();
  const zone = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Calendrier et horaires de la société', exact: true }) });
  await expect(zone).toHaveCount(1);
  return zone;
};

test('jours ouvrés : l’administration règle le calendrier de la société (jour de la semaine et jours fériés retenus) dans Administration → Calendrier, journalisé ; la facturation automatique l’affiche en lecture ; un jour non ouvré, « Lancer la facturation maintenant » est grisé avec sa note et le passage est refusé par l’API ; l’assistante technique lit le calendrier sans le modifier', async ({ connexion, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'post' | 'put', path: string, data?: object, statut?: number) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    if (statut) expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
    else expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const lire = async <T>(path: string, jeton = session.token) => {
    const reponse = await request.get(`${api}${path}`, { headers: { Authorization: `Bearer ${jeton}` } });
    expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };

  // --- Jours, déduits du jour civil de la société ---
  const aujourdhui = dateDuJour();
  const [jj, mm, aaaa] = aujourdhui.split('-').map(Number);
  const jourSemaine = ((new Date(Date.UTC(aaaa, mm - 1, jj)).getUTCDay() + 6) % 7) + 1; // 1 = lundi … 7 = dimanche
  const ouvres = TOUS_LES_JOURS.filter((j) => j !== jourSemaine);
  // Deux jours fériés à date fixe, dont aucun n'est aujourd'hui : le 1er janvier et le 25 décembre, sinon (ces deux jours-là)
  // le 14 juillet et le 15 août ; un jour férié retenu aujourd'hui laisserait le jour non ouvré à l'étape 5 (audit des droits
  // de #1040 : échec de la CI du 25-12-2026). Ordre du calendrier, celui que l'API enregistre et que l'écran affiche.
  const FERIES = ['01-01', '25-12'].includes(aujourdhui.slice(0, 5))
    ? [{ ecran: '14 juillet', code: 'FETE_NATIONALE', jjmm: '14-07' }, { ecran: '15 août', code: 'ASSOMPTION', jjmm: '15-08' }]
    : [{ ecran: '1er janvier', code: 'JOUR_DE_L_AN', jjmm: '01-01' }, { ecran: '25 décembre', code: 'NOEL', jjmm: '25-12' }];
  const codesFeries = FERIES.map((f) => f.code);
  const libelleFeries = `${FERIES[0].ecran} et ${FERIES[1].ecran}`;
  // Prochain jour ouvré : le premier jour après aujourd'hui d'un autre jour de la semaine, hors ces deux jours fériés
  // (le 24-12, le 25 est férié ; le 31-12, le 01-01 l'est). Lecture écartée : le lendemain, toujours.
  let prochain = '';
  for (let n = 1; !prochain; n += 1) {
    const d = new Date(Date.UTC(aaaa, mm - 1, jj + n));
    const iso = ((d.getUTCDay() + 6) % 7) + 1;
    const jjmm = enJour(d).slice(0, 5);
    if (iso !== jourSemaine && !FERIES.some((f) => f.jjmm === jjmm)) prochain = enJour(d);
  }

  // --- État partagé, lu puis préparé ---
  const origine = await lire<Calendrier & { facturationAutomatiqueDepuis: string | null }>('/parametres');
  expect(Array.isArray(origine.joursOuvres) && Array.isArray(origine.joursFeries), 'GET /api/parametres rend le calendrier').toBe(true);
  try {
    await envoyer('put', '/parametres', { joursOuvres: TOUS_LES_JOURS, joursFeries: [] });
    // Réglage actif : le bouton du passage n'est grisé que par le jour non ouvré (désactivée, il l'est toujours).
    await envoyer('put', '/parametres', { facturationAutomatique: true });
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const assistante = await envoyer<{ id: string }>('post', '/users', { email: `k2c.at.${suffixe}@iris.test`, name: `Assistante technique K2C ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });

    // 1. Administration : calendrier « tous les jours », en lecture dans la facturation automatique (lot J-1 : il se règle dans
    // Administration → Calendrier), bouton du passage actif, aucune note.
    const page = await connexion('SA');
    const reglages: string[] = [];
    page.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres') reglages.push(r.postData() ?? ''); });
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const facturation = section(page);
    await expect(facturation.getByText(`Activée depuis le ${aujourdhui}.`, { exact: true })).toBeVisible();
    await expect(facturation.getByRole('heading', { level: 3, name: 'Jours ouvrés', exact: true })).toBeVisible();
    await expect(facturation.getByText(`${texteCalendrier('tous les jours', 'aucun')}${REGLES_PAR_ADMINISTRATION}`, { exact: true })).toBeVisible();
    await expect(facturation.getByRole('button', { name: 'Modifier les jours ouvrés…' })).toHaveCount(0);
    await expect(facturation.getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeEnabled();
    await expect(facturation.getByText(/^Aujourd’hui n’est pas un jour ouvré/)).toHaveCount(0);

    // 2. Saisie, dans Administration → Calendrier : sept jours cochés, treize jours fériés décochés, dans l'ordre de l'année ;
    // aucun jour → enregistrement inactif.
    const zone = await ongletCalendrier(page);
    await expect(zone.getByText(texteCalendrier('tous les jours', 'aucun'), { exact: true })).toBeVisible();
    await zone.getByRole('button', { name: 'Modifier les jours ouvrés…', exact: true }).click();
    const semaine = zone.getByRole('group', { name: 'Jours de la semaine ouvrés' });
    const feries = zone.getByRole('group', { name: 'Jours fériés retenus' });
    await expect(semaine.getByRole('checkbox')).toHaveCount(7);
    for (const jour of JOURS) await expect(semaine.getByRole('checkbox', { name: jour, exact: true })).toBeChecked();
    await expect(feries.getByRole('checkbox')).toHaveCount(13);
    await expect(feries.locator('label')).toHaveText(JOURS_FERIES_ECRAN);
    for (const ferie of JOURS_FERIES_ECRAN) await expect(feries.getByRole('checkbox', { name: ferie, exact: true })).not.toBeChecked();
    await expect(feries.getByText(NOTE_JOURS_FERIES, { exact: true })).toBeVisible();
    const enregistrer = zone.getByRole('button', { name: 'Enregistrer les jours ouvrés', exact: true });
    for (const jour of JOURS) await semaine.getByRole('checkbox', { name: jour, exact: true }).uncheck();
    // Au moins un jour ouvré (REFUS_JOURS_OUVRES côté serveur) : l'écran ne propose pas d'enregistrer une semaine vide.
    await expect(enregistrer).toBeDisabled();
    for (const j of ouvres) await semaine.getByRole('checkbox', { name: JOURS[j - 1], exact: true }).check();
    await feries.getByRole('checkbox', { name: FERIES[1].ecran, exact: true }).check();
    await feries.getByRole('checkbox', { name: FERIES[0].ecran, exact: true }).check();
    expect(reglages, 'rien n’est enregistré avant « Enregistrer les jours ouvrés »').toEqual([]);

    // 3. Enregistrement : un seul PUT, du calendrier seul ; l'écran relu ; jour non ouvré : note et bouton grisé.
    const enregistrement = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
    await enregistrer.click();
    expect((await enregistrement).status()).toBe(200);
    expect(reglages).toHaveLength(1);
    const corps = JSON.parse(reglages[0]) as Calendrier;
    expect(Object.keys(corps).sort()).toEqual(['joursFeries', 'joursOuvres']);
    expect([...corps.joursOuvres].sort((a, b) => a - b)).toEqual(ouvres);
    expect([...corps.joursFeries].sort()).toEqual([...codesFeries].sort());
    await expect(zone.getByRole('status')).toHaveText('Calendrier de la société enregistré.');
    const texteRegle = texteCalendrier(SIX_JOURS[jourSemaine], libelleFeries);
    await expect(zone.getByText(texteRegle, { exact: true })).toBeVisible();
    await expect(zone.getByRole('group', { name: 'Jours de la semaine ouvrés' })).toHaveCount(0);
    // Effet dans la facturation automatique : calendrier relu, en lecture, note du jour non ouvré, bouton grisé.
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await expect(section(page).getByText(`${texteRegle}${REGLES_PAR_ADMINISTRATION}`, { exact: true })).toBeVisible();
    await expect(section(page).getByText(noteJourNonOuvre(prochain), { exact: true })).toBeVisible();
    await expect(section(page).getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeDisabled();
    // Le serveur garde le calendrier trié (jours de la semaine dans l'ordre, jours fériés dans l'ordre de la liste) et le rend
    // dans l'état, avec le jour non ouvré et le prochain jour ouvré.
    const parametres = await lire<Calendrier>('/parametres');
    expect([parametres.joursOuvres, parametres.joursFeries]).toEqual([ouvres, codesFeries]);
    const etat = await lire<Etat>('/contrats-recurrents/facturation-automatique');
    expect([etat.jourOuvre, etat.prochainJourOuvre, etat.calendrier]).toEqual([false, isoDe(prochain), { joursOuvres: ouvres, joursFeries: codesFeries }]);
    // Passage lancé à la main un jour non ouvré : refusé (409), sans passage consigné ni facture.
    const idsFactures = async () => (await lire<{ id: string }[]>('/factures')).map((f) => f.id).sort();
    const facturesAvant = await idsFactures();
    const refus = await request.post(`${api}/contrats-recurrents/facturation-automatique/passages`, { headers });
    expect(refus.status(), await refus.text()).toBe(409);
    expect((await refus.json() as { error: string }).error).toBe(refusJourNonOuvre(aujourdhui, prochain));
    const etatApres = await lire<Etat>('/contrats-recurrents/facturation-automatique');
    expect(etatApres.derniereExecution?.id ?? null, 'aucun passage consigné').toBe(etat.derniereExecution?.id ?? null);
    expect(await idsFactures(), 'aucune facture créée').toEqual(facturesAvant);

    // 4. Assistante technique : le calendrier en lecture, sans bouton ; même note, bouton grisé ; ses appels ne changent rien.
    const pageAssistante = await connexion(assistante);
    await pageAssistante.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const zoneAssistante = section(pageAssistante);
    await expect(zoneAssistante.getByText(`${texteRegle}${REGLES_PAR_ADMINISTRATION}`, { exact: true })).toBeVisible();
    await expect(zoneAssistante.getByRole('button', { name: 'Modifier les jours ouvrés…' })).toHaveCount(0);
    await expect(zoneAssistante.getByText(noteJourNonOuvre(prochain), { exact: true })).toBeVisible();
    await expect(zoneAssistante.getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeDisabled();
    const jetonAssistante = jetonPour(assistante.id);
    const passageAssistante = await request.post(`${api}/contrats-recurrents/facturation-automatique/passages`, { headers: { Authorization: `Bearer ${jetonAssistante}` } });
    expect(passageAssistante.status(), await passageAssistante.text()).toBe(409);
    expect((await passageAssistante.json() as { error: string }).error).toBe(refusJourNonOuvre(aujourdhui, prochain));
    const reglageAssistante = await request.put(`${api}/parametres`, { headers: { Authorization: `Bearer ${jetonAssistante}` }, data: { joursOuvres: TOUS_LES_JOURS, joursFeries: [] } });
    expect(reglageAssistante.status(), await reglageAssistante.text()).toBe(403);
    expect((await lire<Etat>('/contrats-recurrents/facturation-automatique', jetonAssistante)).calendrier).toEqual({ joursOuvres: ouvres, joursFeries: codesFeries });
    expect((await lire<Etat>('/contrats-recurrents/facturation-automatique')).derniereExecution?.id ?? null).toBe(etat.derniereExecution?.id ?? null);

    // 5. L'administration recoche le jour dans Administration → Calendrier : dans la facturation automatique, la note disparaît, le
    // bouton revient (le grisé venait du jour non ouvré).
    const zoneRetour = await ongletCalendrier(page);
    await zoneRetour.getByRole('button', { name: 'Modifier les jours ouvrés…', exact: true }).click();
    await zoneRetour.getByRole('group', { name: 'Jours de la semaine ouvrés' }).getByRole('checkbox', { name: JOURS[jourSemaine - 1], exact: true }).check();
    const retour = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
    await zoneRetour.getByRole('button', { name: 'Enregistrer les jours ouvrés', exact: true }).click();
    expect((await retour).status()).toBe(200);
    await expect(zoneRetour.getByText(texteCalendrier('tous les jours', libelleFeries), { exact: true })).toBeVisible();
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await expect(section(page).getByText(`${texteCalendrier('tous les jours', libelleFeries)}${REGLES_PAR_ADMINISTRATION}`, { exact: true })).toBeVisible();
    await expect(section(page).getByText(/^Aujourd’hui n’est pas un jour ouvré/)).toHaveCount(0);
    await expect(section(page).getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeEnabled();
    // Journal d'administration : les deux changements, les plus récents du calendrier, en français (libellés de l'écran),
    // avant et après. Lectures écartées : les numéros des jours ou les codes des jours fériés ; le nom des champs.
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const tableau = page.getByRole('table', { name: 'Entrées du journal' });
    const entreesCalendrier = tableau.locator('tbody tr').filter({ has: page.locator('td:nth-child(7)', { hasText: 'Jours ouvrés : ' }) });
    const derniere = entreesCalendrier.nth(0);
    await expect(derniere.locator('td:nth-child(6)')).toContainText(`Jours ouvrés : ${SIX_JOURS[jourSemaine]}`);
    await expect(derniere.locator('td:nth-child(7)')).toContainText('Jours ouvrés : tous les jours');
    await expect(derniere.locator('td:nth-child(7)')).not.toContainText('Jours fériés retenus');
    const precedente = entreesCalendrier.nth(1);
    await expect(precedente.locator('td:nth-child(6)')).toContainText('Jours ouvrés : tous les jours');
    await expect(precedente.locator('td:nth-child(6)')).toContainText('Jours fériés retenus : aucun');
    await expect(precedente.locator('td:nth-child(7)')).toContainText(`Jours ouvrés : ${SIX_JOURS[jourSemaine]}`);
    await expect(precedente.locator('td:nth-child(7)')).toContainText(`Jours fériés retenus : ${libelleFeries}`);
    await expect(tableau).not.toContainText('joursOuvres');
    await expect(tableau).not.toContainText('joursFeries');
    await expect(tableau).not.toContainText(codesFeries[0]);
  } finally {
    // 6. État partagé rétabli : calendrier et réglage d'origine.
    const calendrier = await request.put(`${api}/parametres`, { headers, data: { joursOuvres: origine.joursOuvres, joursFeries: origine.joursFeries } });
    expect(calendrier.ok(), await calendrier.text()).toBeTruthy();
    if (origine.facturationAutomatiqueDepuis === null) {
      const reglage = await request.put(`${api}/parametres`, { headers, data: { facturationAutomatique: false } });
      expect(reglage.ok(), await reglage.text()).toBeTruthy();
    }
  }
});
