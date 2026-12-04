import type { Page, Route } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// #754 (T2 de l'audit des droits de #753, lot 6 « écrans, échec réseau, réponses non JSON » ; amendement N7 du lot « Tests
// instables et tests de suivi » : au moins un refus du planning). Les refus du planning lisent leur message par messageRefus
// (Planning.tsx pour la suppression, PlanningModaleAffectation.tsx pour l'enregistrement) : un refus de passerelle au corps
// non JSON affiche le message par défaut de l'action, et non « Réponse du serveur illisible : réessayez. » ni « Impossible de
// joindre le serveur. » ; l'affectation n'est ni supprimée ni modifiée. Chaque refus est rendu par le navigateur
// (route.fulfill), sans atteindre le serveur. Mutant tué : le corps du refus relu sans garde (`(await res.json()).error`), qui
// lève sur un corps non JSON et fait dire « Impossible de joindre le serveur. ».

const passerelleTexte = (route: Route) => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' });
const passerelleHtml = (route: Route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body><h1>502 Bad Gateway</h1></body></html>' });

// Boîtes de dialogue notées (type et message), toutes acceptées : la confirmation de la suppression, puis l'alerte du refus.
function noterFenetres(page: Page) {
  const fenetres: string[] = [];
  page.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.accept(); });
  return fenetres;
}

type Affectation = { id: string; dateDebut: string; commentaire: string | null; chantierId: string | null };

test('planning : un refus de passerelle sur la suppression ou l’enregistrement d’une affectation affiche le message par défaut, et l’affectation reste inchangée', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post' | 'put' | 'delete', path: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  // « Aujourd'hui » au fuseau de la société : la semaine que l'écran du planning affiche (modèle : planning-affaire-annulee).
  const { fuseauHoraire } = await envoyer<{ fuseauHoraire?: string | null }>('get', '/company');
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseauHoraire || 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
  const partie = (type: string) => parties.find((p) => p.type === type)!.value;
  const aujourdhui = `${partie('year')}-${partie('month')}-${partie('day')}`;
  const colonneDuJour = (new Date(`${aujourdhui}T00:00:00Z`).getUTCDay() + 6) % 7;
  const fiche = await envoyer<{ id: string; nom: string }>('post', '/intervenants', { nom: `E2E Planning refus passerelle ${suffixe}`, role: 'Technicien', tauxHoraireCharge: 40 });
  const client = await creerClient(`planning-refus-passerelle-${suffixe}`);
  const devis = await envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet: `E2E Planning refus passerelle ${suffixe}`, lignes: [{ designation: 'Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
  await envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
  await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
  const chantier = await envoyer<{ id: string; nom: string }>('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' });
  const affectation = await envoyer<Affectation>('post', '/planning/events', { categorie: 'CHANTIER', chantierId: chantier.id, dateDebut: aujourdhui, creneau: 'JOURNEE', intervenantIds: [fiche.id], commentaire: 'Commentaire E2E d’origine' });
  const relire = async () => (await envoyer<Affectation[]>('get', `/planning/events?start=${aujourdhui}&end=${aujourdhui}`)).find((ev) => ev.id === affectation.id);
  const motif = `**/api/planning/events/${affectation.id}`;
  try {
    const page = await allerSurPageAdmin('/planning');
    const fenetres = noterFenetres(page);
    const ligne = page.locator('table tbody tr').filter({ has: page.getByText(fiche.nom, { exact: true }) });
    const tuile = ligne.locator('td').nth(colonneDuJour).locator('[draggable]').filter({ hasText: chantier.nom });
    await expect(tuile).toHaveCount(1);
    await tuile.click();
    const modale = page.getByRole('dialog', { name: 'Modifier l\'affectation' });
    await expect(modale).toBeVisible();

    // 1. Suppression : confirmée, refusée par la passerelle (502 en texte) : « Suppression impossible. », la fenêtre reste
    //    ouverte et l'affectation existe toujours.
    await page.route(motif, (r) => (r.request().method() === 'DELETE' ? passerelleTexte(r) : r.continue()));
    await modale.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect.poll(() => fenetres.length).toBe(2);
    expect(fenetres[0]).toMatch(/^confirm : Supprimer cette affectation \(.+\) du planning \?$/);
    expect(fenetres[1]).toBe('alert : Suppression impossible.');
    await expect(modale).toBeVisible();
    expect(await relire(), 'l’affectation n’est pas supprimée').toMatchObject({ id: affectation.id, commentaire: 'Commentaire E2E d’origine' });

    // 2. Enregistrement d'un commentaire modifié, refusé par la passerelle (502 en page HTML) : « Erreur lors de
    //    l'enregistrement de l'affectation. », et le commentaire reste celui d'origine.
    fenetres.length = 0;
    await page.unroute(motif);
    await page.route(motif, (r) => (r.request().method() === 'PATCH' ? passerelleHtml(r) : r.continue()));
    await modale.locator('input[name="commentaire"]').fill('Commentaire E2E jamais enregistré');
    await modale.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect.poll(() => fenetres).toEqual(['alert : Erreur lors de l\'enregistrement de l\'affectation.']);
    await expect(modale).toBeVisible();
    expect(await relire(), 'l’affectation n’est pas modifiée').toMatchObject({ id: affectation.id, commentaire: 'Commentaire E2E d’origine' });
    await expect(page.getByText('Réponse du serveur illisible : réessayez.')).toHaveCount(0);
    await expect(page.getByText('Failed to fetch')).toHaveCount(0);
    await page.unroute(motif);
  } finally {
    await request.delete(`${api}/planning/events/${affectation.id}`, { headers });
    await request.delete(`${api}/intervenants/${fiche.id}`, { headers });
  }
});
