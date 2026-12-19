import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

// Lot C-b de la conservation : gel en cas de litige. Sources :
//  - carte du 19-12-2026 (19:57:03 UTC), « Quel lot dois-je commencer après le lot C-a de la conservation ? », réponse de Nelson
//    « Lot C-b : gel en cas de litige » (« le super administrateur suspend et lève à la main la purge d'une donnée en litige,
//    avec journal ») ; avis de l'expert-comptable du 18-12-2026 (#953) : gel en cas de litige (RGPD art. 17, 3, e), levé à la main ;
//  - cadrage du lot C-b, point 6 (unité du gel : le client, décision de Nelson du 19-12-2026, « Toutes les données d'un client »), point 9 (routes du super
//    administrateur seul ; un client désactivé est accepté, B7 ; journal GEL_CONSERVATION réservé au super administrateur, B5),
//    point 10 (bloc « Gel en cas de litige » de l'onglet « Journal », du seul super administrateur ; case des clients
//    désactivés ; liste des gels actifs « Posé le JJ-MM-AAAA par … » ; « Lever » avec confirmation, texte de B8) ; tests attendus :
//    « pose (client actif, puis client désactivé) et levée avec confirmation par le super administrateur, absence du bloc pour
//    l'administrateur et le directeur, entrée du journal invisible pour eux ».
// Textes : ceux des interfaces du cadrage (client/src/lib/gelsConservation.ts), éprouvés aussi par tests/conservationJournal.test.ts.
// Réponses de Claude Code du 19-12-2026 aux points ambigus (le code les suit) : bouton nommé « Lever le gel de <raison sociale> »,
// texte visible « Lever » ; messages role="status" « Client gelé : X. » et « Gel levé : X. », enfants du bloc (et non ceux du
// sélecteur de clients, qui a les siens) ; entrée LEVEE du journal lue « Levée », son champ « Posé le » en JJ-MM-AAAA au fuseau de
// la société ; option « Gel en cas de litige » du filtre « Type » cachée à l'administrateur et au directeur.
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier ne dépend d'aucune donnée d'un autre
// (clients et comptes créés ici, noms suffixés) et lève à la fin, même en cas d'échec, les gels qu'il a posés.
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const TITRE = 'Gel en cas de litige';
const MOTIF = 'Motif du gel';
const DESACTIVES = 'Chercher parmi les clients désactivés';
const AIDE = 'Tant qu’un client est gelé, aucune de ses données n’est supprimée à l’échéance de sa durée de conservation : comptes rendus et leurs signatures, entrées du journal des chantiers et du journal des factures, envois. Seules les données rattachées aujourd’hui au client sont gelées : si une affaire a changé de client, gelez aussi l’autre client. À poser pour un litige précis, en cours ou prévisible, et à lever une fois le litige définitivement clos (plus aucun recours possible). Motif : une référence de dossier suffit, sans détail sur les personnes. Si le gel a été posé à la demande de la personne concernée, informez-la avant de le lever (RGPD art. 18, 3).';
const GELER = 'Geler';
const LEVER = 'Lever';
// Nom accessible du bouton de levée d'un gel : il désigne le client (texte visible « Lever »).
const leverLeGelDe = (raisonSociale: string) => `Lever le gel de ${raisonSociale}`;
const CONFIRMATION_LEVEE = 'Lever le gel supprime aussitôt, sans retour possible, les données de ce client dont la durée de conservation est échue, sauf celles qu’un autre gel retient.';
const AUCUN_GEL = 'Aucun client n’est gelé.';
const ROUTE = `${api}/journal-administration/gels-conservation`;

type Gel = { id: string; clientId: string; clientNom: string; motif: string; poseLe: string; poseParNom: string };
type Entree = { type: string; action: string; cibleId: string | null; cibleLibelle: string | null; avant: Record<string, unknown> | null; apres: Record<string, unknown> | null };

const entete = (jeton: string) => ({ Authorization: `Bearer ${jeton}` });
const chemin = (url: string) => new URL(url).pathname;

// Attente armée avant l'action qu'elle observe (même procédé que administration-compte-actif.spec.ts).
const armee = <T,>(attente: Promise<T>) => {
  attente.catch(() => undefined);
  return attente;
};
// Prochaine boîte de dialogue de la page, acceptée ou refusée aussitôt ; attente bornée.
const prochainDialogue = (page: Page, reponse: 'accepter' | 'refuser') => armee((async () => {
  const dialogue = await page.waitForEvent('dialog', { timeout: 15_000 });
  const vu = { type: dialogue.type(), message: dialogue.message() };
  if (reponse === 'accepter') await dialogue.accept();
  else await dialogue.dismiss();
  return vu;
})());

async function gelsActifs(request: APIRequestContext, jeton: string) {
  const res = await request.get(ROUTE, { headers: entete(jeton) });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json() as { gels: Gel[] }).gels;
}
async function entreesGel(request: APIRequestContext, jeton: string, clientId: string) {
  const res = await request.get(`${api}/journal-administration?cible=${encodeURIComponent(clientId)}`, { headers: entete(jeton) });
  expect(res.status(), await res.text()).toBe(200);
  const corps = await res.json() as { entrees: Entree[]; total: number };
  return { total: corps.total, entrees: corps.entrees.filter((e) => e.type === 'GEL_CONSERVATION') };
}
// Lève, par l'API, les gels encore posés sur ces clients (nettoyage, même après un échec).
async function leverGelsDe(request: APIRequestContext, jeton: string, clientIds: string[]) {
  const res = await request.get(ROUTE, { headers: entete(jeton) });
  if (!res.ok()) return;
  for (const gel of (await res.json() as { gels: Gel[] }).gels.filter((g) => clientIds.includes(g.clientId))) {
    await request.delete(`${ROUTE}/${gel.id}`, { headers: entete(jeton) });
  }
}

async function ouvrirJournal(page: Page) {
  const lecture = page.waitForResponse((r) => chemin(r.url()) === '/api/journal-administration' && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Journal', exact: true }).click();
  await lecture;
}
const blocGels = (page: Page) => page.getByRole('region', { name: TITRE, exact: true });
// Message du bloc (pose ou levée) : enfant direct du bloc, et non une annonce du sélecteur de clients (« Chargement des clients… »,
// limite des 200 premiers clients).
const messageDuBloc = (bloc: Locator) => bloc.locator(':scope > [role="status"]');
const alerteDuBloc = (bloc: Locator) => bloc.locator(':scope > [role="alert"]');
// Bouton « Lever » d'un gel affiché.
const boutonLever = (bloc: Locator, raisonSociale: string) => ligneGel(bloc, raisonSociale).getByRole('button', { name: leverLeGelDe(raisonSociale), exact: true });
// Gel affiché dans la liste des gels actifs : la ligne (élément de liste ou de tableau) qui porte le nom du client.
const ligneGel = (bloc: Locator, raisonSociale: string) => bloc.locator('li, tr').filter({ hasText: raisonSociale });

// Choix d'un client dans le bloc, par la recherche du sélecteur commun (#111) ; `desactives` coche la case des clients désactivés,
// qui fait lire au sélecteur les seuls clients désactivés (cadrage, interfaces : `?vue=selecteur&actif=false`).
async function choisirDansLeBloc(bloc: Locator, client: { id: string; raisonSociale: string }) {
  await bloc.getByRole('searchbox', { name: 'Rechercher un client' }).fill(client.raisonSociale);
  const select = bloc.getByRole('combobox', { name: 'Client à geler', exact: true });
  await expect(select.locator(`option[value="${client.id}"]`)).toHaveCount(1);
  await expect(select).toBeEnabled();
  await select.selectOption(client.id);
  await expect(select).toHaveValue(client.id);
}

test.describe('Administration, onglet « Journal » : gel en cas de litige (lot C-b de la conservation)', () => {
  // Cadrage, points 9 et 10, B7 et B8. Le parcours prouve, pour le super administrateur : bloc affiché, aucun gel au départ pour
  // ces clients ; pose sur un client actif (POST 201, gel relu par l'API avec le motif saisi, ligne « Posé le JJ-MM-AAAA par … ») ;
  // la liste des clients actifs ne propose pas un client désactivé, la case des désactivés le propose et ne propose plus le client
  // actif ; pose sur le client désactivé ; entrées CREATION au journal, motif compris ; « Lever » refusé à la confirmation : rien
  // n'est envoyé, le gel reste ; accepté : DELETE, gel retiré de la liste et de l'API, entrée LEVEE au journal, l'autre gel reste.
  // Lectures écartées : un gel posé sans relecture par l'API (perdu au rechargement) ; un sélecteur qui ignorerait les clients
  // désactivés (B7 : un litige survit à la désactivation du client) ; une levée sans confirmation, ou dont le refus enverrait
  // quand même la levée ; une confirmation sans l'avertissement de B8 ; une levée qui retirerait aussi l'autre gel ; une date
  // affichée autrement qu'en JJ-MM-AAAA.
  test('le super administrateur gèle un client actif puis un client désactivé, sous un motif, et lève un gel après confirmation : gels relus, dates JJ-MM-AAAA, journal de la pose et de la levée', async ({ allerSurPageAdmin, creerClient, request, session }) => {
    await horsDuPassageDeMinuit();
    const jeton = session.token;
    const suffixe = Date.now();
    const actif = await creerClient(`Gel actif ${suffixe}`);
    const desactive = await creerClient(`Gel désactivé ${suffixe}`);
    const nosClients = [actif.id, desactive.id];
    try {
      const desactivation = await request.delete(`${api}/clients/${desactive.id}`, { headers: entete(jeton) });
      expect(desactivation.ok(), await desactivation.text()).toBeTruthy();
      expect((await gelsActifs(request, jeton)).filter((g) => nosClients.includes(g.clientId))).toEqual([]);
      const nomSuper = (session.user as { name: string }).name;

      const page = await allerSurPageAdmin('/admin');
      const lectureGels = page.waitForResponse((r) => chemin(r.url()) === '/api/journal-administration/gels-conservation' && r.request().method() === 'GET');
      await ouvrirJournal(page);
      await lectureGels;
      const bloc = blocGels(page);
      await expect(bloc).toBeVisible();
      await expect(bloc.getByRole('heading', { name: TITRE, exact: true })).toBeVisible();
      await expect(bloc.getByText(AIDE, { exact: true })).toBeVisible();
      await expect(messageDuBloc(bloc)).toHaveCount(0);
      await expect(ligneGel(bloc, actif.raisonSociale)).toHaveCount(0);
      await expect(ligneGel(bloc, desactive.raisonSociale)).toHaveCount(0);

      // Pose sur le client actif : POST 201, gel relu par l'API, ligne « Posé le JJ-MM-AAAA par … ».
      const motifActif = `TEST Litige de parcours, client actif ${suffixe}`;
      await choisirDansLeBloc(bloc, actif);
      await bloc.getByLabel(MOTIF, { exact: true }).fill(motifActif);
      const poseActif = armee(page.waitForResponse((r) => chemin(r.url()) === '/api/journal-administration/gels-conservation' && r.request().method() === 'POST'));
      await bloc.getByRole('button', { name: GELER, exact: true }).click();
      const reponseActif = await poseActif;
      expect(reponseActif.status()).toBe(201);
      expect(reponseActif.request().postDataJSON()).toEqual({ clientId: actif.id, motif: motifActif });
      await expect(messageDuBloc(bloc)).toHaveText(`Client gelé : ${actif.raisonSociale}.`);
      await expect(alerteDuBloc(bloc)).toHaveCount(0);
      const gelActif = (await gelsActifs(request, jeton)).find((g) => g.clientId === actif.id);
      expect(gelActif, 'gel du client actif absent de l’API').toBeTruthy();
      expect([gelActif!.clientNom, gelActif!.motif, gelActif!.poseParNom]).toEqual([actif.raisonSociale, motifActif, nomSuper]);
      const ligneActif = ligneGel(bloc, actif.raisonSociale);
      await expect(ligneActif).toHaveCount(1);
      await expect(ligneActif).toContainText(motifActif);
      await expect(ligneActif).toContainText(`Posé le ${dateDuJour()} par ${nomSuper}`);
      await expect(boutonLever(bloc, actif.raisonSociale)).toBeVisible();
      await expect(boutonLever(bloc, actif.raisonSociale)).toHaveText(LEVER);

      // B7 : le sélecteur des clients actifs ne propose pas le client désactivé ; la case des désactivés le propose, et ne propose
      // plus le client actif (la route rend alors les seuls clients désactivés).
      const recherche = bloc.getByRole('searchbox', { name: 'Rechercher un client' });
      const select = bloc.getByRole('combobox', { name: 'Client à geler', exact: true });
      await recherche.fill(desactive.raisonSociale);
      await expect(bloc.getByText('Aucun client actif trouvé.', { exact: true })).toBeVisible();
      await expect(select.locator(`option[value="${desactive.id}"]`)).toHaveCount(0);
      // Attente bornée : sans lecture des clients désactivés, l'échec le dit ici, et le nettoyage (finally) a le temps de lever les gels.
      const lectureDesactives = armee(page.waitForResponse((r) => chemin(r.url()) === '/api/clients' && new URL(r.url()).searchParams.get('actif') === 'false'
        && new URL(r.url()).searchParams.get('q') === actif.raisonSociale, { timeout: 15_000 }));
      await bloc.getByLabel(DESACTIVES, { exact: true }).check();
      await recherche.fill(actif.raisonSociale);
      const reponseDesactives = await lectureDesactives;
      expect(reponseDesactives.status()).toBe(200);
      expect(new URL(reponseDesactives.url()).searchParams.get('vue')).toBe('selecteur');
      await expect(bloc.getByText(/Recherche en cours/)).toHaveCount(0);
      await expect(select.locator(`option[value="${actif.id}"]`)).toHaveCount(0);
      await expect(select.locator('option')).toHaveCount(1);

      // Pose sur le client désactivé.
      const motifDesactive = `TEST Litige de parcours, client désactivé ${suffixe}`;
      await choisirDansLeBloc(bloc, desactive);
      await bloc.getByLabel(MOTIF, { exact: true }).fill(motifDesactive);
      const poseDesactive = armee(page.waitForResponse((r) => chemin(r.url()) === '/api/journal-administration/gels-conservation' && r.request().method() === 'POST'));
      await bloc.getByRole('button', { name: GELER, exact: true }).click();
      const reponseDesactive = await poseDesactive;
      expect(reponseDesactive.status()).toBe(201);
      expect(reponseDesactive.request().postDataJSON()).toEqual({ clientId: desactive.id, motif: motifDesactive });
      await expect(messageDuBloc(bloc)).toHaveText(`Client gelé : ${desactive.raisonSociale}.`);
      const nosGels = (await gelsActifs(request, jeton)).filter((g) => nosClients.includes(g.clientId));
      expect(nosGels.map((g) => [g.clientId, g.motif]).sort()).toEqual([[actif.id, motifActif], [desactive.id, motifDesactive]].sort());
      const ligneDesactive = ligneGel(bloc, desactive.raisonSociale);
      await expect(ligneDesactive).toHaveCount(1);
      await expect(ligneDesactive).toContainText(motifDesactive);
      await expect(ligneDesactive).toContainText(`Posé le ${dateDuJour()} par ${nomSuper}`);
      await expect(ligneGel(bloc, actif.raisonSociale)).toHaveCount(1);

      // Journal : une entrée CREATION par pose, motif compris, relue par l'API et affichée (filtre « Gel en cas de litige »).
      for (const [client, motif] of [[actif, motifActif], [desactive, motifDesactive]] as const) {
        const { entrees } = await entreesGel(request, jeton, client.id);
        expect(entrees.map((e) => [e.action, e.cibleLibelle, e.apres])).toEqual([['CREATION', client.raisonSociale, { clientId: client.id, motif }]]);
      }
      await page.reload({ waitUntil: 'networkidle' });
      await ouvrirJournal(page);
      const filtres = page.getByRole('form', { name: 'Filtres du journal' });
      await filtres.getByLabel(/^Type/).selectOption({ label: TITRE });
      const filtrage = armee(page.waitForResponse((r) => chemin(r.url()) === '/api/journal-administration' && new URL(r.url()).searchParams.get('type') === 'GEL_CONSERVATION'));
      await filtres.getByRole('button', { name: 'Filtrer', exact: true }).click();
      expect((await filtrage).status()).toBe(200);
      const tableau = page.getByRole('table', { name: 'Entrées du journal' });
      for (const [client, motif] of [[actif, motifActif], [desactive, motifDesactive]] as const) {
        const ligne = tableau.locator('tbody tr', { hasText: client.raisonSociale });
        await expect(ligne).toHaveCount(1);
        await expect(ligne).toContainText(TITRE);
        await expect(ligne).toContainText('Création');
        await expect(ligne).toContainText(motif);
        await expect(ligne.locator('td').first()).toHaveText(new RegExp(`^${dateDuJour()} \\d{2}:\\d{2}$`));
      }

      // Levée refusée à la confirmation : aucune requête DELETE, le gel reste.
      const blocRelu = blocGels(page);
      const levees: string[] = [];
      page.on('request', (requete) => { if (requete.method() === 'DELETE' && chemin(requete.url()).startsWith('/api/journal-administration/gels-conservation/')) levees.push(chemin(requete.url())); });
      const refusee = prochainDialogue(page, 'refuser');
      await boutonLever(blocRelu, actif.raisonSociale).click();
      const vuRefus = await refusee;
      expect(vuRefus.type).toBe('confirm');
      expect(vuRefus.message).toContain(CONFIRMATION_LEVEE);
      await expect(ligneGel(blocRelu, actif.raisonSociale)).toHaveCount(1);
      await expect(messageDuBloc(blocRelu)).toHaveCount(0);
      expect(levees).toEqual([]);
      expect((await gelsActifs(request, jeton)).some((g) => g.id === gelActif!.id)).toBe(true);

      // Levée acceptée : DELETE du seul gel du client actif, gel retiré de la liste et de l'API ; l'autre gel reste.
      const levee = armee(page.waitForResponse((r) => chemin(r.url()) === `/api/journal-administration/gels-conservation/${gelActif!.id}` && r.request().method() === 'DELETE'));
      const acceptee = prochainDialogue(page, 'accepter');
      await boutonLever(blocRelu, actif.raisonSociale).click();
      const vuAccord = await acceptee;
      expect(vuAccord.type).toBe('confirm');
      expect(vuAccord.message).toContain(CONFIRMATION_LEVEE);
      expect((await levee).status()).toBe(200);
      expect(levees).toEqual([`/api/journal-administration/gels-conservation/${gelActif!.id}`]);
      await expect(messageDuBloc(blocRelu)).toHaveText(`Gel levé : ${actif.raisonSociale}.`);
      await expect(ligneGel(blocRelu, actif.raisonSociale)).toHaveCount(0);
      await expect(ligneGel(blocRelu, desactive.raisonSociale)).toHaveCount(1);
      const restants = (await gelsActifs(request, jeton)).filter((g) => nosClients.includes(g.clientId));
      expect(restants.map((g) => g.clientId)).toEqual([desactive.id]);
      const { entrees } = await entreesGel(request, jeton, actif.id);
      expect(entrees.map((e) => [e.action, e.avant?.clientId, e.avant?.motif])).toEqual([['LEVEE', actif.id, motifActif], ['CREATION', undefined, undefined]]);
      // Entrée LEVEE affichée (même filtre « Gel en cas de litige », relancé) : action « Levée », motif, « Posé le » en JJ-MM-AAAA
      // au fuseau de la société, et non l'instant technique (ISO).
      const refiltrage = armee(page.waitForResponse((r) => chemin(r.url()) === '/api/journal-administration' && new URL(r.url()).searchParams.get('type') === 'GEL_CONSERVATION'));
      await filtres.getByRole('button', { name: 'Filtrer', exact: true }).click();
      expect((await refiltrage).status()).toBe(200);
      const ligneLevee = tableau.locator('tbody tr', { hasText: actif.raisonSociale }).filter({ hasText: 'Levée' });
      await expect(ligneLevee).toHaveCount(1);
      await expect(ligneLevee).toContainText(TITRE);
      await expect(ligneLevee).toContainText(`Motif : ${motifActif}`);
      await expect(ligneLevee).toContainText(`Posé le : ${dateDuJour()}`);
      await expect(ligneLevee).not.toContainText(/\d{4}-\d{2}-\d{2}T/);
      await expect(ligneLevee.locator('td').first()).toHaveText(new RegExp(`^${dateDuJour()} \\d{2}:\\d{2}$`));
      await expect(tableau.locator('tbody tr', { hasText: actif.raisonSociale })).toHaveCount(2);

      // Levée du second gel : la liste ne montre plus aucun de nos gels.
      const leveeDesactive = armee(page.waitForResponse((r) => chemin(r.url()).startsWith('/api/journal-administration/gels-conservation/') && r.request().method() === 'DELETE'));
      const accord2 = prochainDialogue(page, 'accepter');
      await boutonLever(blocRelu, desactive.raisonSociale).click();
      expect((await accord2).message).toContain(CONFIRMATION_LEVEE);
      expect((await leveeDesactive).status()).toBe(200);
      await expect(messageDuBloc(blocRelu)).toHaveText(`Gel levé : ${desactive.raisonSociale}.`);
      await expect(ligneGel(blocRelu, desactive.raisonSociale)).toHaveCount(0);
      expect((await gelsActifs(request, jeton)).filter((g) => nosClients.includes(g.clientId))).toEqual([]);
      if ((await gelsActifs(request, jeton)).length === 0) await expect(blocRelu.getByText(AUCUN_GEL, { exact: true })).toBeVisible();
    } finally {
      await leverGelsDe(request, jeton, nosClients);
    }
  });

  // Cadrage, points 9 (routes du super administrateur seul ; journal reserveSuperAdmin, B5) et 10 (bloc du seul super
  // administrateur ; « aucune liste de clients hors super administrateur »). Le gel est posé par l'API pendant le parcours, pour
  // que l'absence du bloc et de l'entrée ne tienne pas à l'absence de gel. Lectures écartées : un bloc ou une liste de gels
  // montrés à l'administrateur ou au directeur ; une entrée GEL_CONSERVATION (pose ou levée) lisible par eux dans le journal ou
  // dans l'onglet « Conservation » ; une API qui leur rendrait la liste des gels.
  test('l’administrateur et le directeur ne voient ni le bloc « Gel en cas de litige », ni les gels posés, ni leurs entrées de journal, et l’API leur refuse la liste', async ({ connexion, creerClient, request, session }) => {
    const jeton = session.token;
    const suffixe = Date.now();
    const client = await creerClient(`Gel invisible ${suffixe}`);
    const motif = `TEST Litige invisible ${suffixe}`;
    const comptes: Array<{ id: string; nom: string }> = [];
    for (const [role, nom] of [['ADMIN', 'Administrateur'], ['DIRECTEUR', 'Directeur']] as const) {
      const creation = await request.post(`${api}/users`, { headers: entete(jeton), data: { email: `gel.${role.toLowerCase()}.${suffixe}@iris.test`, name: `${nom} gel ${suffixe}`, role } });
      expect(creation.ok(), await creation.text()).toBeTruthy();
      comptes.push({ id: (await creation.json() as { id: string }).id, nom });
    }
    try {
      const pose = await request.post(ROUTE, { headers: entete(jeton), data: { clientId: client.id, motif } });
      expect(pose.status(), await pose.text()).toBe(201);
      expect((await entreesGel(request, jeton, client.id)).entrees.map((e) => e.action)).toEqual(['CREATION']);

      const verifierInvisible = async () => {
        for (const compte of comptes) {
          const page = await connexion(compte);
          await page.goto('/admin', { waitUntil: 'networkidle' });
          await ouvrirJournal(page);
          await expect(page.getByRole('table', { name: 'Entrées du journal' }).or(page.getByText('Aucune entrée pour ces filtres.', { exact: true })), compte.nom).toBeVisible();
          await expect(blocGels(page), compte.nom).toHaveCount(0);
          await expect(page.getByRole('heading', { name: TITRE, exact: true }), compte.nom).toHaveCount(0);
          await expect(page.getByRole('button', { name: GELER, exact: true }), compte.nom).toHaveCount(0);
          await expect(page.getByRole('button', { name: LEVER, exact: true }), compte.nom).toHaveCount(0);
          await expect(page.getByRole('button', { name: /^Lever le gel de/ }), compte.nom).toHaveCount(0);
          await expect(page.getByLabel(DESACTIVES, { exact: true }), compte.nom).toHaveCount(0);
          // Le filtre « Type » ne propose pas le gel (types réservés au super administrateur).
          const filtres = page.getByRole('form', { name: 'Filtres du journal' });
          await expect(filtres.getByLabel(/^Type/).locator('option', { hasText: 'Clés d’intégration' }), compte.nom).toHaveCount(0);
          await expect(filtres.getByLabel(/^Type/).locator('option', { hasText: TITRE }), compte.nom).toHaveCount(0);
          await expect(page.getByText(AUCUN_GEL, { exact: true }), compte.nom).toHaveCount(0);
          await expect(page.getByText(motif), compte.nom).toHaveCount(0);
          await expect(page.getByText(client.raisonSociale), compte.nom).toHaveCount(0);
          // Onglet « Conservation » : la ligne du gel existe pour tous, sans liste de clients gelés.
          await page.getByRole('button', { name: 'Conservation', exact: true }).click();
          await expect(page.getByRole('table', { name: 'Durées de conservation des données' }), compte.nom).toBeVisible();
          await expect(page.getByText(client.raisonSociale), compte.nom).toHaveCount(0);
          await expect(page.getByText(motif), compte.nom).toHaveCount(0);
          // API : liste des gels refusée (403), entrée du journal absente, même filtrée par sa cible ou par son type.
          const liste = await request.get(ROUTE, { headers: entete(jetonPour(compte.id)) });
          expect(liste.status(), compte.nom).toBe(403);
          expect(await entreesGel(request, jetonPour(compte.id), client.id), compte.nom).toEqual({ total: 0, entrees: [] });
          const parType = await request.get(`${api}/journal-administration?type=GEL_CONSERVATION`, { headers: entete(jetonPour(compte.id)) });
          expect(parType.status(), compte.nom).toBe(200);
          expect((await parType.json() as { total: number }).total, compte.nom).toBe(0);
        }
      };
      await verifierInvisible();

      // Après la levée, l'entrée LEVEE (motif dans « avant ») ne leur est pas plus lisible.
      const gel = (await gelsActifs(request, jeton)).find((g) => g.clientId === client.id);
      expect(gel, 'gel absent de l’API').toBeTruthy();
      const levee = await request.delete(`${ROUTE}/${gel!.id}`, { headers: entete(jeton) });
      expect(levee.status(), await levee.text()).toBe(200);
      expect((await entreesGel(request, jeton, client.id)).entrees.map((e) => e.action)).toEqual(['LEVEE', 'CREATION']);
      await verifierInvisible();
    } finally {
      await leverGelsDe(request, jeton, [client.id]);
    }
  });
});
