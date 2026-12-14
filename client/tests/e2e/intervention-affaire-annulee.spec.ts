import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Intervention d'une affaire annulée ». Réponse 4 de Nelson du 05-12-2026 : « mettrai annulé sur le planning et la
// possibilité de supprimer uniquement » ; précisions du même jour : « Supprimer » retire l'événement du planning, journalisé,
// et l'intervention reste dans la liste des interventions, où seule son annulation reste possible. Cadrage (version 2) :
//  - la liste et la fiche n'offrent plus, pour une intervention d'une affaire annulée, ni « Planifier », « Démarrer »,
//    « Terminer », « Ajouter un compte rendu », « Remettre à planifier », « Créer la suite », « Marquer « à suivre » »,
//    « Retirer la marque « à suivre » », « Envoyer », ni la signature ou la saisie des heures et du matériel ; elles portent
//    la mention « Affaire annulée » et offrent « Annuler » tant que l'intervention n'est pas terminée ;
//  - au planning, sa tuile porte la pastille « Affaire annulée », ne se déplace plus, et sa fenêtre n'offre que
//    « Supprimer », confirmée, qui retire la tuile ; l'intervention reste dans la liste ;
//  - intervention terminée : la fenêtre n'offre pas « Supprimer » (choix par défaut, à confirmer : son affectation nomme ses
//    intervenants sur son compte rendu) ;
//  - la file « à planifier » ne propose plus ses interventions.
// L'affaire est ouverte par la conversion d'un devis signé, puis annulée par l'annulation de ce devis, comme dans
// l'application ; ses interventions y sont ajoutées avant l'annulation (l'annulation du devis les laisse dans leur état).
// Chaque refus d'écran a son témoin sur une affaire en cours, où le même bouton est offert : un bouton renommé ne rendrait pas
// le test vide de sens.

type Intervention = { id: string; reference: string; titre: string };
type Compte = { id: string; name: string; email: string; role: string };
type Etat = 'A_PLANIFIER' | 'PLANIFIEE' | 'EN_COURS' | 'TERMINEE';
const ETATS: Record<string, { etat: Etat; aSuivre?: boolean }> = {
  aPlanifier: { etat: 'A_PLANIFIER' },
  planifiee: { etat: 'PLANIFIEE' },
  enCours: { etat: 'EN_COURS' },
  terminee: { etat: 'TERMINEE' },
  termineeASuivre: { etat: 'TERMINEE', aSuivre: true },
};
type Jeu = Record<keyof typeof ETATS, Intervention>;

const MENTION = 'Affaire annulée';
const NOTE_OUVERTE = 'L’affaire de cette intervention est annulée : elle ne se planifie, ne se démarre ni ne se termine plus, et ne reçoit plus ni compte rendu, ni signature, ni heures, ni matériel. Seule son annulation reste possible.';
const NOTE_TERMINEE = 'L’affaire de cette intervention est annulée : elle ne reçoit plus ni compte rendu, ni signature, ni heures, ni matériel, ni marque « à suivre », ni envoi.';
const MOTIF_RETRAIT = 'Événement retiré du planning : affaire annulée';

async function preparer(request: APIRequestContext, token: string, creerClient: (libelle: string) => Promise<{ id: string; raisonSociale: string }>) {
  const headers = { Authorization: `Bearer ${token}` };
  const envoyer = async <T>(methode: 'get' | 'post' | 'put' | 'patch', path: string, data?: object, attendu?: number): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, ...(data ? { data } : {}) });
    if (attendu) expect(reponse.status(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBe(attendu);
    else expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  // « Aujourd'hui » au fuseau de la société : la semaine que l'écran du planning affiche.
  const { fuseauHoraire } = await envoyer<{ fuseauHoraire?: string | null }>('get', '/company');
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseauHoraire || 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
  const partie = (type: string) => parties.find((p) => p.type === type)!.value;
  const aujourdhui = `${partie('year')}-${partie('month')}-${partie('day')}`;
  const colonneDuJour = (new Date(`${aujourdhui}T00:00:00Z`).getUTCDay() + 6) % 7;
  const fiche = await envoyer<{ id: string; nom: string }>('post', '/intervenants', { nom: `E2E Intervention affaire annulée ${suffixe}`, role: 'Technicien', tauxHoraireCharge: 40 });
  const client = await creerClient(`intervention-affaire-annulee-${suffixe}`);
  const ouvrirAffaire = async (libelle: string) => {
    const devis = await envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet: `E2E ${libelle} ${suffixe}`, lignes: [{ designation: 'Pose et mise en service', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
    await envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
    const chantier = await envoyer<{ id: string; nom: string }>('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' });
    return { devisId: devis.id, chantier };
  };
  // Une intervention par état, ajoutée à l'affaire et menée jusqu'à son état pendant que l'affaire est en cours ; placée
  // aujourd'hui sur la fiche, avec un compte rendu dès qu'elle est en cours.
  const peupler = async (chantierId: string, libelle: string): Promise<Jeu> => {
    const jeu = {} as Jeu;
    for (const [nom, { etat, aSuivre }] of Object.entries(ETATS)) {
      const intervention = await envoyer<Intervention>('post', '/interventions', { clientId: client.id, chantierId, titre: `E2E ${libelle} ${nom} ${suffixe}` }, 201);
      if (etat !== 'A_PLANIFIER') await envoyer('put', `/interventions/${intervention.id}/planning`, { dateDebut: aujourdhui, creneau: 'JOURNEE', intervenantIds: [fiche.id] });
      if (etat === 'EN_COURS' || etat === 'TERMINEE') {
        await envoyer('patch', `/interventions/${intervention.id}/statut`, { statut: 'EN_COURS' });
        await envoyer('post', `/interventions/${intervention.id}/rapports`, { contenu: `Compte rendu E2E ${nom}`, cleEnvoi: randomUUID() }, 201);
      }
      if (etat === 'TERMINEE') await envoyer('patch', `/interventions/${intervention.id}/statut`, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT', ...(aSuivre ? { aSuivre: true } : {}) });
      jeu[nom as keyof Jeu] = intervention;
    }
    return jeu;
  };
  const annulee = await ouvrirAffaire('Affaire annulée des interventions');
  const enCours = await ouvrirAffaire('Affaire en cours des interventions');
  const A = await peupler(annulee.chantier.id, 'annulée');
  const E = await peupler(enCours.chantier.id, 'témoin');
  await envoyer('post', `/devis/${annulee.devisId}/annulation`, { motif: 'Annulation E2E de l’affaire des interventions' }, 200);
  expect((await envoyer<{ statut: string }>('get', `/chantiers/${annulee.chantier.id}`)).statut).toBe('ANNULE');
  // Faits : l'annulation du devis laisse les interventions ajoutées dans leur état, et leur projection au planning.
  for (const [nom, { etat, aSuivre }] of Object.entries(ETATS)) {
    for (const [jeu, quoi] of [[A, 'annulée'], [E, 'témoin']] as const) {
      const lue = await envoyer<{ statut: string; aSuivre: boolean; planningEvent: { id: string } | null; chantier: { statut: string } }>('get', `/interventions/${jeu[nom as keyof Jeu].id}`);
      expect([lue.statut, lue.aSuivre, !!lue.planningEvent, lue.chantier.statut], `${quoi}, ${nom}`).toEqual([etat, !!aSuivre, etat !== 'A_PLANIFIER', quoi === 'annulée' ? 'ANNULE' : 'EN_COURS']);
    }
  }
  const evenementsDuJour = () => envoyer<{ id: string; interventionId: string | null }[]>('get', `/planning/events?start=${aujourdhui}&end=${aujourdhui}`);
  const journal = (id: string) => envoyer<{ action: string; motif: string | null }[]>('get', `/interventions/${id}/journal-saisies`);
  return { envoyer, suffixe, aujourdhui, colonneDuJour, fiche, client, annulee, enCours, A, E, evenementsDuJour, journal };
}

// Carte d'une intervention dans la liste, ligne de la fiche au planning, tuile d'une intervention dans une portée.
const carte = (page: Page, intervention: Intervention) => page.getByRole('article').filter({ hasText: intervention.titre });
const ligneDe = (page: Page, nomFiche: string) => page.locator('table tbody tr').filter({ has: page.getByText(nomFiche, { exact: true }) });
const tuile = (portee: Locator, intervention: Intervention) => portee.locator('[draggable]').filter({ hasText: intervention.titre });
const bouton = (portee: Locator, nom: string) => portee.getByRole('button', { name: nom, exact: true });

// Boutons d'action d'une fenêtre, hors fermeture (le bouton de la croix porte le titre « Fermer »).
const actionsDe = (fenetre: Locator) => fenetre.getByRole('button').evaluateAll((boutons) => boutons
  .map((b) => (b.textContent || '').trim() || b.getAttribute('title') || b.getAttribute('aria-label') || '')
  .filter((nom) => nom !== 'Fermer'));

// Lot QL-2 (cadrage, section 3.1 : une intervention d'une affaire annulée ne reçoit plus de site, refus B1 du contrôleur de
// cohérence ; section 3.5 : le bouton n'est offert que là où l'écriture est admise) : « Renseigner le site » est retiré comme
// les autres actions ; ses témoins, sans site, l'offrent à tout statut.
const ACTIONS_LISTE = ['Planifier', 'Démarrer', 'Terminer', 'Ajouter un compte rendu', 'Remettre à planifier', 'Créer la suite', 'Renseigner le site', 'Marquer « à suivre »', 'Retirer la marque « à suivre »', 'Faire signer ce compte rendu', 'Enregistrer l’achat matériel'];

test('liste et fiche : une intervention d’une affaire annulée porte « Affaire annulée », n’offre que « Annuler » tant qu’elle n’est pas terminée, sans planifier, démarrer, terminer, compte rendu, signature, remise, suite, marque « à suivre », matériel ni envoi ; son annulation reste possible', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const p = await preparer(request, session.token, creerClient);
  const page = await allerSurPageAdmin('/interventions');

  // Témoins, sur l'affaire en cours : chaque bouton retiré ailleurs y est offert, sans mention ni note de l'affaire annulée.
  const temoins: Record<keyof Jeu, string[]> = {
    aPlanifier: ['Planifier', 'Annuler', 'Créer la suite', 'Renseigner le site', 'Enregistrer l’achat matériel'],
    planifiee: ['Démarrer', 'Annuler', 'Remettre à planifier', 'Créer la suite', 'Renseigner le site', 'Enregistrer l’achat matériel'],
    enCours: ['Terminer', 'Annuler', 'Ajouter un compte rendu', 'Créer la suite', 'Renseigner le site', 'Faire signer ce compte rendu', 'Enregistrer l’achat matériel'],
    terminee: ['Marquer « à suivre »', 'Créer la suite', 'Renseigner le site', 'Faire signer ce compte rendu', 'Enregistrer l’achat matériel'],
    termineeASuivre: ['Retirer la marque « à suivre »', 'Créer la suite', 'Renseigner le site', 'Enregistrer l’achat matériel'],
  };
  for (const [nom, offerts] of Object.entries(temoins)) {
    const temoin = carte(page, p.E[nom as keyof Jeu]);
    await expect(temoin, `témoin ${nom}`).toHaveCount(1);
    for (const libelle of offerts) await expect(bouton(temoin, libelle), `témoin ${nom} : « ${libelle} » offert`).toBeVisible();
    await expect(temoin.getByText(MENTION, { exact: true }), `témoin ${nom} : sans mention`).toHaveCount(0);
    await expect(temoin.getByRole('note').filter({ hasText: 'L’affaire de cette intervention est annulée' }), `témoin ${nom} : sans note`).toHaveCount(0);
  }

  // Affaire annulée : la mention et la note, « Annuler » seul offert tant que l'intervention n'est pas terminée ; aucune autre
  // action (statut, compte rendu, signature, remise, suite, marque, matériel). La marque « à suivre » posée reste affichée.
  for (const [nom, { etat }] of Object.entries(ETATS)) {
    const fiche = carte(page, p.A[nom as keyof Jeu]);
    await expect(fiche, `annulée ${nom}`).toHaveCount(1);
    await expect(fiche.getByText(MENTION, { exact: true }), `annulée ${nom} : mention`).toBeVisible();
    await expect(fiche.getByRole('note').filter({ hasText: 'L’affaire de cette intervention est annulée' }), `annulée ${nom} : note`).toHaveText(etat === 'TERMINEE' ? NOTE_TERMINEE : NOTE_OUVERTE);
    for (const libelle of ACTIONS_LISTE) await expect(bouton(fiche, libelle), `annulée ${nom} : « ${libelle} » retiré`).toHaveCount(0);
    await expect(bouton(fiche, 'Annuler'), `annulée ${nom} : « Annuler »`).toHaveCount(etat === 'TERMINEE' ? 0 : 1);
  }
  await expect(carte(page, p.A.termineeASuivre).getByText('À suivre', { exact: true })).toBeVisible();

  // Fiche d'une intervention en cours avec compte rendu : « PDF » reste, « Envoyer » n'est plus offert ; témoin, les deux.
  await page.goto(`/interventions/${p.E.enCours.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pdf-compte-rendu')).toBeVisible();
  await expect(page.getByTestId('envoyer-compte-rendu')).toBeVisible();
  for (const nom of ['enCours', 'terminee', 'termineeASuivre'] as const) {
    await page.goto(`/interventions/${p.A[nom].id}`, { waitUntil: 'networkidle' });
    const seule = page.getByRole('article');
    await expect(seule, `fiche annulée ${nom}`).toHaveCount(1);
    await expect(seule.getByText(MENTION, { exact: true })).toBeVisible();
    await expect(page.getByTestId('pdf-compte-rendu'), `fiche annulée ${nom} : PDF`).toBeVisible();
    await expect(page.getByTestId('envoyer-compte-rendu'), `fiche annulée ${nom} : sans « Envoyer »`).toHaveCount(0);
    for (const libelle of ACTIONS_LISTE) await expect(bouton(seule, libelle), `fiche annulée ${nom} : « ${libelle} » retiré`).toHaveCount(0);
  }

  // « Annuler » reste efficace : l'intervention à planifier de l'affaire annulée s'annule avec un motif, et quitte la liste.
  await page.goto('/interventions', { waitUntil: 'networkidle' });
  const aAnnuler = carte(page, p.A.aPlanifier);
  await bouton(aAnnuler, 'Annuler').click();
  const dialogue = page.getByRole('dialog', { name: `Annuler l’intervention ${p.A.aPlanifier.reference}` });
  await expect(dialogue).toBeVisible();
  await dialogue.getByLabel('Motif (obligatoire)').fill('Affaire abandonnée par le client');
  const reponse = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith(`/interventions/${p.A.aPlanifier.id}/statut`));
  await bouton(dialogue, 'Confirmer l’annulation').click();
  expect((await reponse).status()).toBe(200);
  await expect(dialogue).toHaveCount(0);
  await expect(aAnnuler).toHaveCount(0);
  expect((await p.journal(p.A.aPlanifier.id))[0]).toMatchObject({ action: 'CHANGEMENT_STATUT', motif: 'Annulation : Affaire abandonnée par le client' });
  // Les autres restent dans la liste, inchangées.
  await expect(carte(page, p.A.planifiee).getByText(MENTION, { exact: true })).toBeVisible();
});

test('planning : la tuile d’une intervention d’une affaire annulée porte « Affaire annulée » et ne se déplace plus ; sa fenêtre n’offre que « Supprimer », qui, confirmé, retire la tuile, l’intervention restant dans la liste ; terminée, la fenêtre n’offre pas « Supprimer » ; la file « à planifier » ne la propose plus', async ({ allerSurPageAdmin, creerClient, request, session, page: pageAdmin }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const p = await preparer(request, session.token, creerClient);
  // Fenêtres du navigateur : la confirmation de la suppression est refusée, puis acceptée ; aucune alerte de refus.
  const fenetres: string[] = [];
  let accepter = false;
  pageAdmin.on('dialog', (fenetre) => { fenetres.push(`${fenetre.type()} : ${fenetre.message()}`); void (accepter ? fenetre.accept() : fenetre.dismiss()); });
  const suppressions: string[] = [];
  pageAdmin.on('request', (r) => { if (r.method() === 'DELETE' && new URL(r.url()).pathname.startsWith('/api/planning/events/')) suppressions.push(new URL(r.url()).pathname); });
  const page = await allerSurPageAdmin('/planning');
  const ligne = ligneDe(page, p.fiche.nom);
  await expect(ligne).toHaveCount(1);
  const cellule = ligne.locator('td').nth(p.colonneDuJour);

  // Tuiles : pastille et tuile fixe pour l'affaire annulée ; ni l'une ni l'autre pour le témoin.
  for (const nom of ['planifiee', 'enCours', 'terminee', 'termineeASuivre'] as const) {
    const annulee = tuile(cellule, p.A[nom]);
    await expect(annulee, `tuile annulée ${nom}`).toHaveCount(1);
    await expect(annulee.getByText(MENTION, { exact: true }), `tuile annulée ${nom} : pastille`).toBeVisible();
    await expect(annulee, `tuile annulée ${nom} : fixe`).toHaveAttribute('draggable', 'false');
    const temoin = tuile(cellule, p.E[nom]);
    await expect(temoin, `tuile témoin ${nom}`).toHaveCount(1);
    await expect(temoin.getByText(MENTION, { exact: true }), `tuile témoin ${nom} : sans pastille`).toHaveCount(0);
    await expect(temoin, `tuile témoin ${nom} : déplaçable`).toHaveAttribute('draggable', 'true');
  }
  // La marque « à suivre » reste affichée sur la tuile terminée de l'affaire annulée.
  await expect(tuile(cellule, p.A.termineeASuivre).getByText('À suivre', { exact: true })).toBeVisible();

  // File « à planifier » : l'intervention à planifier et la terminée « à suivre » de l'affaire annulée n'y sont plus ;
  // celles de l'affaire en cours y sont.
  const file = page.getByRole('region', { name: 'Interventions à planifier' });
  for (const nom of ['aPlanifier', 'termineeASuivre'] as const) {
    await expect(file.getByRole('row', { name: new RegExp(p.E[nom].reference) }), `file, témoin ${nom}`).toHaveCount(1);
    await expect(file.getByRole('row', { name: new RegExp(p.A[nom].reference) }), `file, annulée ${nom}`).toHaveCount(0);
  }

  // Témoin : la fenêtre d'une intervention de l'affaire en cours reste la fenêtre de modification, avec la remise.
  await tuile(cellule, p.E.planifiee).click();
  const modification = page.getByRole('dialog', { name: 'Modifier l\'affectation' });
  await expect(modification).toBeVisible();
  await expect(bouton(modification, 'Remettre à planifier')).toBeVisible();
  await bouton(modification, 'Annuler').click();
  await expect(modification).toHaveCount(0);

  const fenetre = page.getByRole('dialog', { name: 'Affectation d’une affaire annulée' });
  // Intervention terminée : la fenêtre ne propose aucune action, ni « Supprimer », ni champ à modifier.
  for (const nom of ['terminee', 'termineeASuivre'] as const) {
    await tuile(cellule, p.A[nom]).click();
    await expect(fenetre, `fenêtre terminée ${nom}`).toBeVisible();
    expect(await actionsDe(fenetre), `fenêtre terminée ${nom} : aucune action`).toEqual([]);
    await expect(fenetre.locator('input, select, textarea')).toHaveCount(0);
    await bouton(fenetre, 'Fermer').last().click();
    await expect(fenetre).toHaveCount(0);
  }
  // Intervention en cours : « Supprimer » seul ; fermée sans rien envoyer.
  await tuile(cellule, p.A.enCours).click();
  await expect(fenetre).toBeVisible();
  expect(await actionsDe(fenetre)).toEqual(['Supprimer']);
  await expect(fenetre.locator('input, select, textarea')).toHaveCount(0);
  await bouton(fenetre, 'Fermer').last().click();
  await expect(fenetre).toHaveCount(0);

  // Intervention planifiée : « Supprimer » seul. Confirmation refusée : rien n'est envoyé, la tuile reste.
  await tuile(cellule, p.A.planifiee).click();
  await expect(fenetre).toBeVisible();
  await expect(fenetre).toContainText('l’affaire de cette intervention est annulée');
  expect(await actionsDe(fenetre)).toEqual(['Supprimer']);
  await expect(fenetre.locator('input, select, textarea')).toHaveCount(0);
  await bouton(fenetre, 'Supprimer').click();
  await expect.poll(() => fenetres.length).toBe(1);
  expect(fenetres).toEqual([`confirm : Supprimer cette affectation (${p.A.planifiee.titre}) du planning ?`]);
  expect(suppressions).toEqual([]);
  await expect(fenetre).toBeVisible();
  await expect(tuile(cellule, p.A.planifiee)).toHaveCount(1);
  // Confirmation acceptée : la suppression est admise (200), la fenêtre se ferme, la tuile disparaît, sans alerte.
  accepter = true;
  const suppression = page.waitForResponse((r) => r.request().method() === 'DELETE' && new URL(r.url()).pathname.startsWith('/api/planning/events/'));
  await bouton(fenetre, 'Supprimer').click();
  expect((await suppression).status()).toBe(200);
  await expect(fenetre).toHaveCount(0);
  await expect(tuile(cellule, p.A.planifiee)).toHaveCount(0);
  expect(fenetres).toEqual([`confirm : Supprimer cette affectation (${p.A.planifiee.titre}) du planning ?`, `confirm : Supprimer cette affectation (${p.A.planifiee.titre}) du planning ?`]);
  expect(suppressions).toHaveLength(1);
  // Relu : l'événement n'est plus au planning, y compris après rechargement ; les autres tuiles restent.
  expect((await p.evenementsDuJour()).some((ev) => ev.interventionId === p.A.planifiee.id)).toBe(false);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(tuile(cellule, p.A.planifiee)).toHaveCount(0);
  await expect(tuile(cellule, p.A.enCours)).toHaveCount(1);
  await expect(tuile(cellule, p.E.planifiee)).toHaveCount(1);
  // Elle n'entre pas dans la file « à planifier ».
  await expect(file.getByRole('row', { name: new RegExp(p.A.planifiee.reference) })).toHaveCount(0);
  // Journal SAV : le retrait, avec son motif ; statut inchangé.
  expect((await p.journal(p.A.planifiee.id))[0]).toMatchObject({ action: 'RETRAIT_PLANNING', motif: MOTIF_RETRAIT });
  const relue = await p.envoyer<{ statut: string; planningEvent: unknown }>('get', `/interventions/${p.A.planifiee.id}`);
  expect([relue.statut, relue.planningEvent]).toEqual(['PLANIFIEE', null]);

  // L'intervention reste dans la liste des interventions, « Planifiée », signalée, avec « Annuler » seul.
  await page.goto('/interventions', { waitUntil: 'networkidle' });
  const restee = carte(page, p.A.planifiee);
  await expect(restee).toHaveCount(1);
  await expect(restee).toContainText('Planifiée');
  await expect(restee.getByText(MENTION, { exact: true })).toBeVisible();
  await expect(bouton(restee, 'Annuler')).toBeVisible();
  for (const libelle of ACTIONS_LISTE) await expect(bouton(restee, libelle), `après suppression : « ${libelle} » retiré`).toHaveCount(0);
});

// Parcours du terrain, sur téléphone (375 px) : le technicien affecté garde la vue de ses interventions d'une affaire
// annulée, signalées, sans démarrer, terminer, ajouter un compte rendu ni saisir ses heures ; témoins sur l'affaire en cours.
test('sur téléphone, le technicien affecté voit ses interventions d’une affaire annulée signalées « Affaire annulée », sans démarrer, terminer, compte rendu, heures ni marque « à suivre »', async ({ creerClient, request, session, connexion }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const p = await preparer(request, session.token, creerClient);
  const technicien = await p.envoyer<Compte>('post', '/users', { email: `intervention-annulee.${p.suffixe}@iris.test`, name: `Technicien intervention annulée ${p.suffixe}`, role: 'TECHNICIEN' });
  await p.envoyer('put', `/intervenants/${p.fiche.id}/compte`, { userId: technicien.id });
  const page = await connexion(technicien, { viewport: { width: 375, height: 812 } });
  const fenetres: string[] = [];
  page.on('dialog', (fenetre) => { fenetres.push(`${fenetre.type()} : ${fenetre.message()}`); void fenetre.dismiss(); });
  await page.goto('/interventions', { waitUntil: 'networkidle' });

  const offertsTemoin: Record<string, string[]> = {
    planifiee: ['Démarrer', 'Enregistrer mes heures'],
    enCours: ['Terminer', 'Ajouter un compte rendu', 'Enregistrer mes heures'],
    termineeASuivre: ['Retirer la marque « à suivre »', 'Enregistrer mes heures'],
  };
  for (const [nom, offerts] of Object.entries(offertsTemoin)) {
    const temoin = carte(page, p.E[nom as keyof Jeu]);
    await expect(temoin, `témoin ${nom}`).toHaveCount(1);
    for (const libelle of offerts) await expect(bouton(temoin, libelle), `témoin ${nom} : « ${libelle} » offert`).toBeVisible();
    await expect(temoin.getByText(MENTION, { exact: true })).toHaveCount(0);
  }
  for (const nom of ['planifiee', 'enCours', 'terminee', 'termineeASuivre'] as const) {
    const fiche = carte(page, p.A[nom]);
    await expect(fiche, `annulée ${nom}`).toHaveCount(1);
    await expect(fiche.getByText(MENTION, { exact: true }), `annulée ${nom} : mention`).toBeVisible();
    await expect(fiche.getByRole('note').filter({ hasText: 'L’affaire de cette intervention est annulée' })).toHaveText(ETATS[nom].etat === 'TERMINEE' ? NOTE_TERMINEE : NOTE_OUVERTE);
    for (const libelle of ['Démarrer', 'Terminer', 'Ajouter un compte rendu', 'Enregistrer mes heures', 'Retirer la marque « à suivre »', 'Faire signer ce compte rendu', 'Renseigner le site', 'Annuler']) {
      await expect(bouton(fiche, libelle), `annulée ${nom} : « ${libelle} » absent`).toHaveCount(0);
    }
    await expect(fiche.getByPlaceholder('Heures (ex. : 1,25)'), `annulée ${nom} : sans saisie des heures`).toHaveCount(0);
  }
  // La page ne déborde pas de l'écran du téléphone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(fenetres).toEqual([]);
});

// Audit des montants de #784 : le coût SAV figé d'une intervention d'une affaire annulée se lit encore à l'écran, comme par
// l'API (fichier serveur, test des heures et achats). Seuls les formulaires de saisie sont retirés (cadrage, « Écrans ») ;
// lecture écartée : le cadre des coûts masqué avec eux, qui ôterait le coût réel de la fiche. Valeurs relues, non
// recalculées : 87,65 € de matériel saisi avant l'annulation, 12,40 € archivés hors du total.
test('coût SAV figé à l’écran (audit des montants) : la fiche d’une intervention d’une affaire annulée montre encore « Coût réel cumulé : 87,65 € HT », sans formulaire de matériel ; le témoin d’une affaire en cours garde le formulaire', async ({ request, session, creerClient, allerSurPageAdmin }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post' | 'put' | 'patch', path: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const client = await creerClient(`cout-affaire-annulee-${suffixe}`);
  const fournisseur = await envoyer<{ id: string }>('post', '/fournisseurs', { nom: `Fournisseur E2E coût affaire annulée ${suffixe}` });
  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date()).replaceAll('/', '-');
  const ouvrir = async (libelle: string) => {
    const devis = await envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet: `E2E coût ${libelle} ${suffixe}`, lignes: [{ designation: 'Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
    await envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
    const chantier = await envoyer<{ id: string }>('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' });
    const intervention = await envoyer<Intervention>('post', '/interventions', { clientId: client.id, chantierId: chantier.id, titre: `E2E coût ${libelle} ${suffixe}` });
    await envoyer('post', `/interventions/${intervention.id}/couts/achats`, { date: jour, description: 'Matériel E2E', montantHT: 87.65, fournisseurId: fournisseur.id });
    const archive = await envoyer<{ id: string }>('post', `/interventions/${intervention.id}/couts/achats`, { date: jour, description: 'Matériel E2E archivé', montantHT: 12.4, fournisseurId: fournisseur.id });
    await envoyer('post', `/interventions/${intervention.id}/couts/achats/${archive.id}/archiver`, { motif: 'Archivage E2E' });
    return { devisId: devis.id, intervention };
  };
  const annulee = await ouvrir('affaire annulée');
  const temoin = await ouvrir('affaire en cours');
  await envoyer('post', `/devis/${annulee.devisId}/annulation`, { motif: 'Annulation E2E, coût figé' });
  const couts = await envoyer<{ totalMaterielHT: number; totalCoutsHT: number }>('get', `/interventions/${annulee.intervention.id}/couts`);
  expect([couts.totalMaterielHT, couts.totalCoutsHT], 'coût lu par l’API').toEqual([87.65, 87.65]);

  for (const [quoi, { intervention }, formulaire] of [['affaire annulée', annulee, 0], ['témoin', temoin, 1]] as const) {
    const page = await allerSurPageAdmin(`/interventions/${intervention.id}`);
    const fiche = page.locator('article', { hasText: intervention.titre });
    await expect(fiche, quoi).toHaveCount(1);
    await expect(fiche.getByText(/Coût réel cumulé : 87,65\s€ HT/), `${quoi} : coût réel lu à l’écran`).toBeVisible();
    await expect(fiche.getByText(MENTION, { exact: true }), `${quoi} : mention`).toHaveCount(formulaire ? 0 : 1);
    await expect(bouton(fiche, 'Enregistrer l’achat matériel'), `${quoi} : formulaire de matériel`).toHaveCount(formulaire);
  }
});
