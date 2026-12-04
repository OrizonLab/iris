import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Planning et devis : affaire annulée, client désactivé » (#441), puis lot « Planning et devis, suites ». Décisions de
// Nelson du 30-11-2026, 18:29:01 UTC : « Planning sur une affaire annulée : A, refusé les nouvelles », et du 04-12-2026,
// 05:33:43 UTC : « Affectation : on peut le garder et le modifier et surtout le supprimer, car pourquoi garder une affectation
// si l'affzire en elles meme est supprimer. » Lecture retenue (option B, à corriger par Nelson si besoin) : l'affectation déjà
// posée reste, signalée « Affaire annulée », et se modifie sur la même affaire, déplacement compris ; aucune nouvelle
// affectation ne s'y pose. Cadrage :
//  - N2 : la tuile porte « Affaire annulée » (deux modes : administration et consultation du technicien) ; l'option de
//    l'affaire éditée, dans la fenêtre d'affectation, porte « (Affaire annulée) » ;
//  - amendement du contrôle des suites : glisser-déposer et fenêtre d'affectation d'une tuile « Affaire annulée » redeviennent
//    possibles (200) ; l'option « (Affaire annulée) » n'est proposée qu'à l'affectation qui y est déjà, et le passage d'une
//    autre affectation vers une affaire annulée reste refusé (C3, choix par défaut, à confirmer).
// L'affaire est ouverte par la conversion d'un devis signé, puis annulée par l'annulation de ce devis, comme dans l'application.

type Affectation = { id: string; dateDebut: string; chantierId: string | null; commentaire: string | null; chantier: { id: string; nom: string; client: string; statut: string } | null };
type Compte = { id: string; name: string; email: string; role: string };

const jourFrancais = (iso: string) => iso.split('-').reverse().join('-');
const decaler = (iso: string, jours: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + jours * 86_400_000).toISOString().slice(0, 10);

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
  // Colonne du jour dans la semaine affichée (lundi = 0), et une autre colonne de la même semaine pour le déplacement.
  const colonneDuJour = (new Date(`${aujourdhui}T00:00:00Z`).getUTCDay() + 6) % 7;
  const colonneCible = colonneDuJour === 6 ? 5 : colonneDuJour + 1;
  const jourCible = decaler(aujourdhui, colonneCible - colonneDuJour);
  const fiche = await envoyer<{ id: string; nom: string }>('post', '/intervenants', { nom: `E2E Planning affaire annulée ${suffixe}`, role: 'Technicien', tauxHoraireCharge: 40 });
  const client = await creerClient(`planning-affaire-annulee-${suffixe}`);
  const ouvrirAffaire = async (objet: string) => {
    const devis = await envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet, lignes: [{ designation: 'Pose et mise en service', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
    await envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
    const chantier = await envoyer<{ id: string; nom: string }>('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' });
    return { devisId: devis.id, chantier };
  };
  const annulee = await ouvrirAffaire(`E2E Affaire annulée au planning ${suffixe}`);
  const enCours = await ouvrirAffaire(`E2E Affaire en cours au planning ${suffixe}`);
  const affecter = (chantierId: string) => envoyer<Affectation>('post', '/planning/events', { categorie: 'CHANTIER', chantierId, dateDebut: aujourdhui, creneau: 'JOURNEE', intervenantIds: [fiche.id] }, 201);
  // Posées pendant que les deux affaires sont en cours ; la première est annulée ensuite.
  const surAnnulee = await affecter(annulee.chantier.id);
  const surEnCours = await affecter(enCours.chantier.id);
  await envoyer('post', `/devis/${annulee.devisId}/annulation`, { motif: 'Annulation E2E du lot planning et devis' }, 200);
  expect((await envoyer<{ statut: string }>('get', `/chantiers/${annulee.chantier.id}`)).statut).toBe('ANNULE');
  const lireAffectation = async (id: string) => {
    const semaine = await envoyer<Affectation[]>('get', `/planning/events?start=${decaler(aujourdhui, -7)}&end=${decaler(aujourdhui, 7)}`);
    return semaine.find((ev) => ev.id === id);
  };
  return { envoyer, aujourdhui, colonneDuJour, colonneCible, jourCible, fiche, client, annulee, enCours, surAnnulee, surEnCours, lireAffectation, suffixe };
}

// Ligne du technicien dans la grille, et tuile d'une affaire dans une cellule.
const ligneDe = (page: Page, nomFiche: string) => page.locator('table tbody tr').filter({ has: page.getByText(nomFiche, { exact: true }) });
const tuile = (portee: Locator, nomAffaire: string) => portee.locator('[draggable]').filter({ hasText: nomAffaire });

test('une affectation posée avant l’annulation de son affaire reste au planning avec « Affaire annulée » ; son glisser-déposer et l’enregistrement de sa fenêtre sont admis sur la même affaire ; la fenêtre la nomme « (Affaire annulée) », ne propose l’affaire annulée qu’à elle et la fait passer sur une affaire en cours', async ({ allerSurPageAdmin, creerClient, request, session, page: pageAdmin }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const p = await preparer(request, session.token, creerClient);
  const fenetres: string[] = [];
  pageAdmin.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.accept(); });
  const page = await allerSurPageAdmin('/planning');
  const ligne = ligneDe(page, p.fiche.nom);
  await expect(ligne).toHaveCount(1);
  const celluleDuJour = ligne.locator('td').nth(p.colonneDuJour);
  const celluleCible = ligne.locator('td').nth(p.colonneCible);
  const tuileAnnulee = tuile(celluleDuJour, p.annulee.chantier.nom);
  const tuileEnCours = () => tuile(ligne, p.enCours.chantier.nom);
  const patchDe = (id: string) => page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/planning/events/${id}`);

  // Signalement : la tuile de l'affaire annulée porte « Affaire annulée », celle de l'affaire en cours ne le porte pas.
  await expect(tuileAnnulee).toHaveCount(1);
  await expect(tuileAnnulee.getByText('Affaire annulée', { exact: true })).toBeVisible();
  await expect(tuileEnCours()).toHaveCount(1);
  await expect(tuileEnCours().getByText('Affaire annulée', { exact: true })).toHaveCount(0);
  // L'infobulle date l'affectation au format JJ-MM-AAAA.
  await expect(tuileAnnulee).toHaveAttribute('title', new RegExp(`Le ${jourFrancais(p.aujourdhui)}`));

  // Témoin : le glisser-déposer de l'affectation de l'affaire en cours la déplace (le geste atteint bien le serveur).
  const deplacementTemoin = patchDe(p.surEnCours.id);
  await tuileEnCours().dragTo(celluleCible);
  expect((await deplacementTemoin).status()).toBe(200);
  await expect(tuile(celluleCible, p.enCours.chantier.nom)).toHaveCount(1);
  await expect(tuile(celluleDuJour, p.enCours.chantier.nom)).toHaveCount(0);
  expect((await p.lireAffectation(p.surEnCours.id))?.dateDebut.slice(0, 10)).toBe(p.jourCible);
  expect(fenetres).toEqual([]);

  // Option B : le glisser-déposer de l'affectation de l'affaire annulée est admis (200), sans message ; la tuile passe dans la
  // colonne cible, toujours signalée « Affaire annulée », et l'affectation reste sur son affaire.
  const deplacement = patchDe(p.surAnnulee.id);
  await tuileAnnulee.dragTo(celluleCible);
  expect((await deplacement).status()).toBe(200);
  const tuileDeplacee = tuile(celluleCible, p.annulee.chantier.nom);
  await expect(tuileDeplacee).toHaveCount(1);
  await expect(tuile(celluleDuJour, p.annulee.chantier.nom)).toHaveCount(0);
  await expect(tuileDeplacee.getByText('Affaire annulée', { exact: true })).toBeVisible();
  await expect(tuileDeplacee).toHaveAttribute('title', new RegExp(`Le ${jourFrancais(p.jourCible)}`));
  expect(fenetres).toEqual([]);
  // Relue : le jour cible, la même affaire, toujours annulée, y compris après rechargement de l'écran.
  expect((await p.lireAffectation(p.surAnnulee.id))).toMatchObject({ dateDebut: `${p.jourCible}T00:00:00.000Z`, chantierId: p.annulee.chantier.id, chantier: { statut: 'ANNULE' } });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(tuileDeplacee).toHaveCount(1);
  await expect(tuileDeplacee.getByText('Affaire annulée', { exact: true })).toBeVisible();
  await expect(tuile(celluleDuJour, p.annulee.chantier.nom)).toHaveCount(0);

  // Une nouvelle affectation ne propose pas l'affaire annulée (seules les affaires en cours le sont).
  await page.getByRole('button', { name: 'Affectation', exact: true }).click();
  const creation = page.getByRole('dialog', { name: 'Nouvelle affectation' });
  await expect(creation).toBeVisible();
  await expect(creation.locator(`select[name="chantierId"] option[value="${p.enCours.chantier.id}"]`)).toHaveCount(1);
  await expect(creation.locator(`select[name="chantierId"] option[value="${p.annulee.chantier.id}"]`)).toHaveCount(0);
  await creation.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(creation).toHaveCount(0);

  // La fenêtre de l'affectation nomme l'affaire éditée « (Affaire annulée) » ; l'affaire en cours, sans mention.
  await tuileDeplacee.click();
  const modale = page.getByRole('dialog', { name: 'Modifier l\'affectation' });
  await expect(modale).toBeVisible();
  const selecteur = modale.locator('select[name="chantierId"]');
  await expect(selecteur).toHaveValue(p.annulee.chantier.id);
  await expect(selecteur.locator(`option[value="${p.annulee.chantier.id}"]`)).toHaveText(`${p.annulee.chantier.nom} — ${p.client.raisonSociale} (Affaire annulée)`);
  await expect(selecteur.locator(`option[value="${p.enCours.chantier.id}"]`)).toHaveText(`${p.enCours.chantier.nom} — ${p.client.raisonSociale}`);
  await expect(modale.locator('input[name="dateDebut"]')).toHaveValue(jourFrancais(p.jourCible));

  // Enregistrée sur la même affaire annulée (commentaire changé) : admise (200), fenêtre fermée, sans message ; relue.
  await modale.locator('input[name="commentaire"]').fill('Commentaire E2E après l’annulation');
  const enregistrement = patchDe(p.surAnnulee.id);
  await modale.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect((await enregistrement).status()).toBe(200);
  await expect(modale).toHaveCount(0);
  expect(fenetres).toEqual([]);
  expect((await p.lireAffectation(p.surAnnulee.id))).toMatchObject({ chantierId: p.annulee.chantier.id, dateDebut: `${p.jourCible}T00:00:00.000Z`, commentaire: 'Commentaire E2E après l’annulation', chantier: { statut: 'ANNULE' } });
  await expect(tuileDeplacee.getByText('Affaire annulée', { exact: true })).toBeVisible();

  // Passage vers l'affaire en cours : permis ; la tuile porte alors son nom, sans « Affaire annulée ».
  await tuileDeplacee.click();
  await expect(modale).toBeVisible();
  await selecteur.selectOption(p.enCours.chantier.id);
  const passage = patchDe(p.surAnnulee.id);
  await modale.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect((await passage).status()).toBe(200);
  await expect(modale).toHaveCount(0);
  await expect(tuile(celluleCible, p.annulee.chantier.nom)).toHaveCount(0);
  await expect(tuile(celluleCible, p.enCours.chantier.nom)).toHaveCount(2);
  await expect(ligne.getByText('Affaire annulée', { exact: true })).toHaveCount(0);
  expect((await p.lireAffectation(p.surAnnulee.id))).toMatchObject({ chantierId: p.enCours.chantier.id, dateDebut: `${p.jourCible}T00:00:00.000Z`, commentaire: 'Commentaire E2E après l’annulation' });

  // Sortie de l'affaire annulée, une affectation ne se voit plus proposer celle-ci (C3 : pas de passage vers une affaire
  // annulée) ; la fenêtre se ferme sans rien enregistrer.
  await tuile(celluleCible, p.enCours.chantier.nom).first().click();
  await expect(modale).toBeVisible();
  await expect(selecteur).toHaveValue(p.enCours.chantier.id);
  await expect(selecteur.locator(`option[value="${p.annulee.chantier.id}"]`)).toHaveCount(0);
  await modale.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(modale).toHaveCount(0);
  expect(fenetres).toEqual([]);
});

// N2, « deux modes » : en consultation, le technicien chargé de l'affectation la voit aussi signalée, sur téléphone (375 px).
test('sur téléphone, le technicien chargé d’une affectation d’une affaire annulée la voit signalée « Affaire annulée », sans pouvoir la déplacer', async ({ creerClient, request, session, connexion }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const p = await preparer(request, session.token, creerClient);
  const technicien = await p.envoyer<Compte>('post', '/users', { email: `planning-annulee.${p.suffixe}@iris.test`, name: `Technicien affaire annulée ${p.suffixe}`, role: 'TECHNICIEN' });
  await p.envoyer('put', `/intervenants/${p.fiche.id}/compte`, { userId: technicien.id });
  const page = await connexion(technicien, { viewport: { width: 375, height: 812 } });
  const fenetres: string[] = [];
  page.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.dismiss(); });
  await page.goto('/planning', { waitUntil: 'networkidle' });
  await expect(page.getByText('Consultation seule')).toBeVisible();
  const ligne = ligneDe(page, p.fiche.nom);
  await expect(ligne).toHaveCount(1);
  const celluleDuJour = ligne.locator('td').nth(p.colonneDuJour);
  const tuileAnnulee = tuile(celluleDuJour, p.annulee.chantier.nom);
  await expect(tuileAnnulee).toHaveCount(1);
  await expect(tuileAnnulee.getByText('Affaire annulée', { exact: true })).toHaveCount(1);
  await expect(tuileAnnulee).toHaveAttribute('draggable', 'false');
  await expect(tuile(celluleDuJour, p.enCours.chantier.nom).getByText('Affaire annulée', { exact: true })).toHaveCount(0);
  // La grille défile dans son cadre : la page ne déborde pas de l'écran.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(fenetres).toEqual([]);
});
