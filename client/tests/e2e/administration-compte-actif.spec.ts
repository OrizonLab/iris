import type { Dialog, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// #595, volet comptes (lot « Comptes et droits : refus, décompte des données tracées, journal », suivis #239, #256, #286,
// #426, #505, #595 ; cadrage du 30-11-2026, périmètre 7 et T3 du contrôle de cohérence : « E2E de la bascule « Actif » avec la
// confirmation ; case désactivée pour son propre compte »). Règle 2 de la méthode (droits, journal d'administration) :
// parcours dans un vrai navigateur, chaque écriture relue par l'API, journal compris.

// Attente armée avant l'action qu'elle observe (même procédé que administration-utilisateurs.spec.ts) : rejetée à la
// fermeture de la page si le test échoue avant de l'attendre, elle n'interrompt pas le nettoyage.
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

// Note toutes les boîtes de dialogue jusqu'à l'arrêt (acceptées) : une réactivation n'en affiche aucune.
const noterDialogues = (page: Page) => {
  const dialogues: string[] = [];
  const noter = (dialogue: Dialog) => { dialogues.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.accept(); };
  page.on('dialog', noter);
  return { dialogues, arreter: () => page.off('dialog', noter) };
};

const CONFIRMATION = (nom: string) => `Désactiver le compte de ${nom} ?\n\n`
  + "Il ne pourra plus se connecter et n'apparaîtra plus dans les listes d'attribution.\n"
  + 'Ses chantiers et son historique sont conservés. Vous pourrez le réactiver à tout moment.';

test('Administration > Utilisateurs : décocher « Actif » demande confirmation ; refusée, rien ne change ; acceptée, le compte est désactivé, journalisé et affiché « Désactivé » ; recocher le réactive sans confirmation ; la case du compte connecté reste désactivée', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  const creation = await request.post(`${api}/users`, { headers, data: { email: `compte-actif.${suffixe}@iris.test`, name: `Compte actif ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' } });
  expect(creation.status(), await creation.text()).toBe(201);
  const compte = await creation.json() as { id: string; name: string; email: string };
  const lireActif = async (id: string) => ((await (await request.get(`${api}/users`, { headers })).json()) as { id: string; actif: boolean }[]).find((c) => c.id === id)?.actif;
  const journal = async () => {
    const reponse = await request.get(`${api}/journal-administration`, { headers, params: { cible: compte.id } });
    expect(reponse.ok(), await reponse.text()).toBeTruthy();
    return ((await reponse.json()) as { entrees: { action: string; avant: unknown; apres: unknown }[] }).entrees.reverse();
  };
  const moi = session.user as { id: string; email: string };

  try {
    const page = await allerSurPageAdmin('/admin');
    await page.getByRole('button', { name: 'Utilisateurs', exact: true }).click();
    // Bascules envoyées par la page, pour ce compte comme pour le compte connecté.
    const bascules: { id: string; corps: unknown }[] = [];
    page.on('request', (requete) => {
      const trouve = requete.method() === 'PATCH' && requete.url().match(/\/api\/users\/([^/]+)\/actif$/);
      if (trouve) bascules.push({ id: trouve[1], corps: requete.postDataJSON() });
    });
    const ligne = page.locator('tr').filter({ hasText: compte.email });
    // Case « Actif » : la seule case de la ligne sans libellé propre (les autres portent « <colonne> — <nom> ») ; son
    // libellé visible est l'état écrit à côté (« Oui » ou « Désactivé »).
    const caseActif = ligne.locator('input[type="checkbox"]:not([aria-label])');
    const etatActif = ligne.locator('label').filter({ has: page.locator('input[type="checkbox"]:not([aria-label])') });
    await expect(caseActif).toHaveCount(1);
    await expect(caseActif).toBeChecked();
    await expect(caseActif).toBeEnabled();
    await expect(caseActif).toHaveAttribute('title', 'Décocher pour désactiver le compte (historique conservé)');
    await expect(etatActif).toHaveText('Oui');

    // Confirmation refusée : aucune requête, la case reste cochée, le compte reste actif.
    const refusee = prochainDialogue(page, 'refuser');
    await caseActif.click();
    expect(await refusee).toEqual({ type: 'confirm', message: CONFIRMATION(compte.name) });
    await expect(caseActif).toBeChecked();
    await expect(etatActif).toHaveText('Oui');
    expect(bascules).toEqual([]);
    expect(await lireActif(compte.id)).toBe(true);

    // Confirmation acceptée : PATCH { actif: false }, liste relue, compte désactivé et journalisé.
    const desactivation = armee(page.waitForResponse((r) => r.url().endsWith(`/api/users/${compte.id}/actif`) && r.request().method() === 'PATCH', { timeout: 15_000 }));
    const acceptee = prochainDialogue(page, 'accepter');
    await caseActif.click();
    expect(await acceptee).toEqual({ type: 'confirm', message: CONFIRMATION(compte.name) });
    expect((await desactivation).status()).toBe(200);
    expect(bascules).toEqual([{ id: compte.id, corps: { actif: false } }]);
    await expect(caseActif).not.toBeChecked();
    await expect(etatActif).toHaveText('Désactivé');
    expect(await lireActif(compte.id)).toBe(false);
    expect((await journal()).map((e) => [e.action, e.avant, e.apres])).toEqual([
      ['CREATION', null, { role: 'CONDUCTEUR_TRAVAUX', estCommercial: false, accesFinance: false, permissions: [], actif: true }],
      ['DESACTIVATION', { actif: true }, { actif: false }],
    ]);

    // Recocher : réactivation sans confirmation (aucune boîte de dialogue), PATCH { actif: true }, journalisée.
    const suivi = noterDialogues(page);
    const reactivation = armee(page.waitForResponse((r) => r.url().endsWith(`/api/users/${compte.id}/actif`) && r.request().method() === 'PATCH', { timeout: 15_000 }));
    await caseActif.click();
    expect((await reactivation).status()).toBe(200);
    await expect(caseActif).toBeChecked();
    await expect(etatActif).toHaveText('Oui');
    suivi.arreter();
    expect(suivi.dialogues).toEqual([]);
    expect(bascules).toEqual([{ id: compte.id, corps: { actif: false } }, { id: compte.id, corps: { actif: true } }]);
    expect(await lireActif(compte.id)).toBe(true);
    expect((await journal()).map((e) => e.action)).toEqual(['CREATION', 'DESACTIVATION', 'ACTIVATION']);

    // Compte connecté : case cochée mais désactivée, avec la raison ; même forcé, le clic n'envoie rien.
    const ligneSoi = page.locator('tr').filter({ hasText: moi.email });
    const caseSoi = ligneSoi.locator('input[type="checkbox"]:not([aria-label])');
    await expect(caseSoi).toHaveCount(1);
    await expect(caseSoi).toBeChecked();
    await expect(caseSoi).toBeDisabled();
    await expect(caseSoi).toHaveAttribute('title', 'Vous ne pouvez pas désactiver votre propre compte.');
    const suiviSoi = noterDialogues(page);
    await caseSoi.click({ force: true });
    await expect(caseSoi).toBeChecked();
    suiviSoi.arreter();
    expect(suiviSoi.dialogues).toEqual([]);
    expect(bascules.filter((b) => b.id === moi.id)).toEqual([]);
    expect(await lireActif(moi.id)).toBe(true);
  } finally {
    // La base E2E est conservée entre deux passages : le compte du parcours n'y reste pas.
    const retrait = await request.delete(`${api}/users/${compte.id}`, { headers });
    expect.soft(retrait.ok(), `retrait du compte du parcours : ${await retrait.text()}`).toBeTruthy();
  }
});
