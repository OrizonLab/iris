import { test, expect, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Journal des clients (réponse 3 de Nelson du 05-12-2026 ; cadrage du lot : « E2E : désactiver puis réactiver une fiche à
// l'écran et lire les deux lignes du journal (dates JJ-MM-AAAA) »). Chaque désactivation (DELETE, après confirmation) et
// chaque réactivation (PUT { actif: true }) d'une fiche client s'écrit au journal des saisies, au nom de son auteur ; la fiche
// montre le bloc « Journal » aux seuls comptes qui gèrent les clients (administration, directeur, assistante technique), la
// plus récente d'abord, avec l'action, la date JJ-MM-AAAA et l'heure au fuseau de la société, puis l'auteur. Les autres
// comptes n'ont ni le bloc ni la lecture (403 de la garde) : le conducteur et le technicien, qui consultent la fiche (le
// technicien consulte l'annuaire des clients, décision de Nelson du 13-10-2026), en sont les témoins à l'écran.
//
// Le navigateur est à Pacific/Gambier (UTC−9) : une heure calculée au fuseau du poste, et non à celui de la société, serait
// fausse de plusieurs heures.

type Compte = { id: string; name: string };
type Entree = { id: string; action: string; auteurId: string; auteurNom: string; createdAt: string; cible: string; clientId: string };

const REFUS_GESTION = 'Accès réservé à l’administration et à l’assistante technique.';
// Lot FE-1c : le texte vide nomme aussi les modifications de l'identité fiscale.
const VIDE = 'Aucune désactivation, réactivation ni modification de l’identité fiscale de cette fiche.';
const ECHEC = 'Le journal du client n’a pas pu être chargé. Rechargez la page pour réessayer.';

// « JJ-MM-AAAA HH:MM » d'un instant au fuseau donné, calculé ici indépendamment du code de l'écran.
function horodatage(fuseau: string, instant: string) {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant));
  const valeur = (type: string) => parties.find((partie) => partie.type === type)!.value;
  return `${valeur('day')}-${valeur('month')}-${valeur('year')} ${valeur('hour')}:${valeur('minute')}`;
}

test.use({ timezoneId: 'Pacific/Gambier' });

test('fiche client : la désactivation puis la réactivation s’inscrivent au bloc « Journal », la plus récente d’abord, avec la date JJ-MM-AAAA et l’heure au fuseau de la société et leur auteur ; le conducteur et le technicien n’ont ni le bloc ni la lecture', async ({ allerSurPageAdmin, creerClient, connexion, request, session, apiAdmin, page: pageAdmin }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post', path: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const { fuseauHoraire } = await (await apiAdmin.get('/company')).json() as { fuseauHoraire?: string | null };
  const fuseau = fuseauHoraire || 'Europe/Paris';
  // Sans quoi la preuve du fuseau ne tiendrait pas.
  expect(fuseau).not.toBe('Pacific/Gambier');
  const nomAdministration = (session.user as { name: string }).name;
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const client = await creerClient(`journal-client-${suffixe}`);
  const assistante = await envoyer<Compte>('post', '/users', { email: `journal-client.assistante.${suffixe}@iris.test`, name: `Assistante journal ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
  const conducteur = await envoyer<Compte>('post', '/users', { email: `journal-client.conducteur.${suffixe}@iris.test`, name: `Conducteur journal ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' });
  const technicien = await envoyer<Compte>('post', '/users', { email: `journal-client.technicien.${suffixe}@iris.test`, name: `Technicien journal ${suffixe}`, role: 'TECHNICIEN' });
  const journalLu = () => envoyer<Entree[]>('get', `/clients/${client.id}/journal-saisies`);
  const relectureDuJournal = (page: typeof pageAdmin) => page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/clients/${client.id}/journal-saisies`);

  // Fiche active : le bloc « Journal » est là, vide.
  const fenetres: string[] = [];
  pageAdmin.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.accept(); });
  const page = await allerSurPageAdmin(`/clients/${client.id}`);
  expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe('Pacific/Gambier');
  await expect(page.getByRole('heading', { level: 1, name: client.raisonSociale })).toBeVisible();
  const bloc = page.getByRole('region', { name: 'Journal', exact: true });
  await expect(bloc.getByRole('heading', { level: 2, name: 'Journal', exact: true })).toBeVisible();
  await expect(bloc.getByText(VIDE, { exact: true })).toBeVisible();
  await expect(bloc.getByRole('listitem')).toHaveCount(0);

  // Désactivation, confirmation acceptée : une ligne « Désactivation · JJ-MM-AAAA HH:MM · auteur », relue avec la fiche.
  const desactivation = page.waitForResponse((r) => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  const relue1 = relectureDuJournal(page);
  await page.getByRole('button', { name: 'Désactiver la fiche', exact: true }).click();
  expect((await desactivation).status()).toBe(200);
  expect((await relue1).status()).toBe(200);
  expect(fenetres).toHaveLength(1);
  expect(fenetres[0]).toMatch(/^confirm : Désactiver la fiche de /);
  const [entreeDesactivation, ...autres1] = await journalLu();
  expect(autres1).toEqual([]);
  expect(entreeDesactivation).toMatchObject({ action: 'DESACTIVATION', cible: 'CLIENT', clientId: client.id, auteurNom: nomAdministration });
  const ligneDesactivation = `Désactivation · ${horodatage(fuseau, entreeDesactivation.createdAt)} · ${nomAdministration}`;
  expect(ligneDesactivation).toMatch(/^Désactivation · \d{2}-\d{2}-\d{4} \d{2}:\d{2} · /);
  await expect(page.getByText('Client désactivé', { exact: true })).toBeVisible();
  await expect(bloc.getByRole('listitem')).toHaveText([ligneDesactivation]);
  await expect(bloc.getByText(VIDE, { exact: true })).toHaveCount(0);

  // Réactivation par l'assistante technique (gestion des clients), sans confirmation : deux lignes, « Réactivation » d'abord.
  const vueAssistante = await connexion(assistante, { timezoneId: 'Pacific/Gambier' });
  const fenetresAssistante: string[] = [];
  vueAssistante.on('dialog', (dialogue) => { fenetresAssistante.push(dialogue.message()); void dialogue.dismiss(); });
  await vueAssistante.goto(`/clients/${client.id}`, { waitUntil: 'networkidle' });
  const blocAssistante = vueAssistante.getByRole('region', { name: 'Journal', exact: true });
  await expect(blocAssistante.getByRole('listitem')).toHaveText([ligneDesactivation]);
  const reactivation = vueAssistante.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  const relue2 = relectureDuJournal(vueAssistante);
  await vueAssistante.getByRole('button', { name: 'Réactiver la fiche', exact: true }).click();
  const reponseReactivation = await reactivation;
  expect(reponseReactivation.status()).toBe(200);
  expect(reponseReactivation.request().postDataJSON()).toEqual({ actif: true });
  expect((await relue2).status()).toBe(200);
  expect(fenetresAssistante).toEqual([]);
  const [entreeReactivation, entreeDesactivationRelue, ...autres2] = await journalLu();
  expect(autres2).toEqual([]);
  expect(entreeDesactivationRelue).toEqual(entreeDesactivation);
  expect(entreeReactivation).toMatchObject({ action: 'REACTIVATION', cible: 'CLIENT', clientId: client.id, auteurId: assistante.id, auteurNom: assistante.name });
  const ligneReactivation = `Réactivation · ${horodatage(fuseau, entreeReactivation.createdAt)} · ${assistante.name}`;
  await expect(vueAssistante.getByText('Client désactivé', { exact: true })).toHaveCount(0);
  await expect(blocAssistante.getByRole('listitem')).toHaveText([ligneReactivation, ligneDesactivation]);

  // Relu par l'administration : les deux mêmes lignes, dans le même ordre.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(bloc.getByRole('listitem')).toHaveText([ligneReactivation, ligneDesactivation]);

  // Le conducteur et le technicien consultent la fiche sans gérer les clients : ni bloc, ni lecture du journal ; la route
  // leur répond le refus de la garde.
  for (const compte of [conducteur, technicien]) {
    const vue = await connexion(compte, { timezoneId: 'Pacific/Gambier' });
    const lectures: string[] = [];
    vue.on('request', (r) => { if (new URL(r.url()).pathname.endsWith('/journal-saisies')) lectures.push(r.url()); });
    await vue.goto(`/clients/${client.id}`, { waitUntil: 'networkidle' });
    await expect(vue.getByRole('heading', { level: 1, name: client.raisonSociale })).toBeVisible();
    await expect(vue.getByRole('note').filter({ hasText: 'Consultation seule' })).toBeVisible();
    await expect(vue.getByRole('region', { name: 'Journal', exact: true })).toHaveCount(0);
    await expect(vue.getByRole('heading', { name: 'Journal', exact: true })).toHaveCount(0);
    await expect(vue.getByText(/^(Désactivation|Réactivation) · /)).toHaveCount(0);
    await expect(vue.getByText(VIDE, { exact: true })).toHaveCount(0);
    expect(lectures, compte.name).toEqual([]);
    const refus = await request.get(`${api}/clients/${client.id}/journal-saisies`, { headers: { Authorization: `Bearer ${jetonPour(compte.id)}` } });
    expect(refus.status(), compte.name).toBe(403);
    expect(await refus.json()).toEqual({ error: REFUS_GESTION });
  }
});

test('fiche client : un échec de lecture du journal s’affiche dans le seul bloc « Journal », la fiche reste consultable', async ({ allerSurPageAdmin, creerClient, page: pageAdmin }) => {
  const client = await creerClient(`journal-client-echec-${Date.now()}-${Math.round(Math.random() * 1e6)}`);
  const lectures: number[] = [];
  await pageAdmin.route(`**/api/clients/${client.id}/journal-saisies`, async (route) => {
    lectures.push(Date.now());
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Erreur simulée' }) });
  });
  const page = await allerSurPageAdmin(`/clients/${client.id}`);
  await expect(page.getByRole('heading', { level: 1, name: client.raisonSociale })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Désactiver la fiche', exact: true })).toBeVisible();
  expect(lectures.length).toBeGreaterThan(0);
  const bloc = page.getByRole('region', { name: 'Journal', exact: true });
  await expect(bloc.getByRole('alert')).toHaveText(ECHEC);
  await expect(bloc.getByRole('listitem')).toHaveCount(0);
  await expect(bloc.getByText(VIDE, { exact: true })).toHaveCount(0);
  // L'échec reste dans son bloc : aucune autre alerte sur la fiche.
  await expect(page.getByRole('alert')).toHaveCount(1);
});
