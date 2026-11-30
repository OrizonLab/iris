import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Règlements : double saisie signalée, règle du surplus garantie en base » (#154 ; cadrage du 30-11-2026, amendements R2, C3
// et N2 du contrôle de cohérence de mode 1). Décision de Nelson du 30-11-2026, 18:29:01 UTC : « Double saisie de reglement,
// avertissement » : le second règlement n'est pas refusé, l'administrateur confirme. Critère (C1, choix par défaut, à confirmer) :
// même client, même date, même montant, même référence si la nouvelle en porte une, règlement non contre-passé ; le moyen ne
// compte pas.
//
// Parcours dans Chromium, par l'administration, libellés français, dates JJ-MM-AAAA, montants au format français :
//  1. un client a une facture émise F (3 000,00 € HT à 20 %, 3 600,00 € TTC) ; le formulaire s'ouvre sur elle, puis un premier
//     règlement de 1 234,56 € par chèque, avec sa référence, y est affecté entre-temps (par l'API), à la date proposée ;
//  2. l'écran Règlements saisit 1 234,56 € par virement, sans référence, le même jour : le serveur répond 409 ; aucune erreur n'est
//     affichée, mais un encadré (rôle « status », nommé « Double saisie probable ») annonce « Un règlement semblable est déjà
//     enregistré pour ce client (même date, même montant). Vérifiez qu’il ne s’agit pas d’une double saisie. » et liste le premier
//     règlement (« JJ-MM-AAAA : 1 234,56 €, Chèque, réf. … ») ; rien n'est écrit ;
//  3. changer le montant, la référence ou la date efface l'encadré (un retour à la valeur d'origine ne le fait pas revenir) ;
//  4. renvoyé, l'avertissement revient ; « Enregistrer quand même » renvoie la même demande avec les identifiants affichés
//     (doublonsConfirmes), le bouton désactivé pendant l'envoi : 201, règlement enregistré, encadré fermé ; le journal de la
//     facture porte « ; double saisie probable confirmée (règlement <id> du JJ-MM-AAAA) ».
// Les espaces des montants affichés (U+202F des milliers, U+00A0 avant « € ») sont nommés dans les expressions : avec une chaîne,
// Playwright ramènerait toute espace à l'espace ordinaire.

type Facture = { id: string; numero: string; totalTtc: number };
type Reglement = { id: string; montant: number; moyen: string; reference: string | null; dateReglement: string };
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test.describe('Règlements — double saisie signalée avant l’enregistrement (#154)', () => {
  test('règlement semblable à un règlement déjà enregistré (même client, même date, même montant) : avertissement en français et liste du semblable, rien d’écrit ; changer le montant, la référence ou la date efface l’avertissement ; « Enregistrer quand même » enregistre le règlement (201), tracé au journal de la facture', async ({ allerSurPageAdmin, creerClient, apiAdmin, request, session }) => {
    await horsDuPassageDeMinuit();
    const headers = { Authorization: `Bearer ${session.token}` };
    const client = await creerClient('règlement double saisie');
    const jour = dateDuJour();
    const brouillon = await request.post(`${api}/factures`, { headers, data: { clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: 'Double saisie, facture', dateEmission: jour, dateEcheance: jour, lignes: [{ designation: 'Contrôle de la double saisie', quantite: 1, prixUnitaireHt: 3000, tauxTva: 20 }] } });
    expect(brouillon.ok(), await brouillon.text()).toBeTruthy();
    const emission = await request.post(`${api}/factures/${(await brouillon.json()).id}/emettre`, { headers });
    expect(emission.ok(), await emission.text()).toBeTruthy();
    const facture = await emission.json() as Facture;
    expect(facture.totalTtc).toBe(3600);

    const page = await allerSurPageAdmin(`/reglements?facture=${facture.id}`);
    const formulaire = page.getByRole('form', { name: 'Nouveau règlement' });
    const montant = formulaire.getByLabel('Montant reçu');
    const date = formulaire.getByLabel('Date du règlement');
    const reference = formulaire.getByLabel('Référence du règlement');
    const part = formulaire.getByRole('textbox', { name: `Montant affecté à la facture ${facture.numero}` });
    const envoyer = formulaire.getByRole('button', { name: 'Enregistrer le règlement' });
    // L'encadré est une région « status » nommée « Double saisie probable » : un lecteur d'écran l'annonce sans alerte.
    const avertissement = formulaire.getByRole('status', { name: 'Double saisie probable' });
    const quandMeme = avertissement.getByRole('button', { name: 'Enregistrer quand même' });
    await expect(formulaire.getByLabel('Client du règlement')).toHaveValue(client.id);
    await expect(montant).toHaveValue('3600,00');
    await expect(formulaire.getByLabel('Moyen de paiement')).toHaveValue('VIREMENT');
    // Date proposée : le jour de la société, au format JJ-MM-AAAA ; le premier règlement porte la même.
    const dateSaisie = await date.inputValue();
    expect(dateSaisie).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    // Premier règlement, saisi entre-temps (par l'API) : 1 234,56 € par chèque, avec sa référence (unique : la base E2E est rejouée
    // sans être vidée).
    const referenceCheque = `CHQ double saisie ${Date.now()}`;
    const premierEnvoi = await request.post(`${api}/reglements`, { headers, data: { clientId: client.id, dateReglement: dateSaisie, montant: '1234.56', moyen: 'CHEQUE', reference: referenceCheque, affectations: [{ factureId: facture.id, montant: '1234.56' }] } });
    expect(premierEnvoi.status(), await premierEnvoi.text()).toBe(201);
    const premier = await premierEnvoi.json() as Reglement;
    const reglementsDuClient = async () => ((await (await apiAdmin.get(`/reglements?clientId=${client.id}`)).json()) as { items: Reglement[] }).items;
    expect((await reglementsDuClient()).map((r) => r.id)).toEqual([premier.id]);
    await montant.fill('1234,56');
    await part.fill('1234,56');
    await expect(formulaire.getByRole('status', { name: 'Affectation du règlement' })).toHaveText(/^Affecté : 1\u202F234,56\u00A0€ sur 1\u202F234,56\u00A0€$/);
    await expect(avertissement).toHaveCount(0);

    // Corps envoyés au serveur, dans l'ordre.
    const envois: Record<string, unknown>[] = [];
    page.on('request', (requete) => { if (requete.method() === 'POST' && new URL(requete.url()).pathname === '/api/reglements') envois.push(requete.postDataJSON()); });
    const corpsAttendu = { clientId: client.id, dateReglement: dateSaisie, montant: '1234.56', moyen: 'VIREMENT', reference: '', affectations: [{ factureId: facture.id, montant: '1234.56' }] };
    const paragraphe = 'Un règlement semblable est déjà enregistré pour ce client (même date, même montant). Vérifiez qu’il ne s’agit pas d’une double saisie.';
    const ligneDuPremier = new RegExp(`^${echapper(dateSaisie)} : 1\u202F234,56\u00A0€, Chèque, réf\\. ${echapper(referenceCheque)}$`);
    // Envoi sans confirmation : 409 DOUBLE_SAISIE_PROBABLE, encadré et liste, aucune erreur affichée, rien d'écrit.
    const avertir = async () => {
      const reponse = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/reglements');
      await envoyer.click();
      const recue = await reponse;
      expect(recue.status()).toBe(409);
      expect((await recue.json()).code).toBe('DOUBLE_SAISIE_PROBABLE');
      await expect(avertissement).toBeVisible();
      await expect(formulaire.getByTestId('double-saisie')).toHaveRole('status');
      await expect(formulaire.getByTestId('double-saisie')).toHaveAccessibleName('Double saisie probable');
      await expect(avertissement.locator('p')).toHaveText(paragraphe);
      await expect(avertissement.getByRole('listitem')).toHaveCount(1);
      await expect(avertissement.getByRole('listitem')).toHaveText(ligneDuPremier);
      await expect(quandMeme).toBeEnabled();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(formulaire).toBeVisible();
      expect((await reglementsDuClient()).map((r) => r.id)).toEqual([premier.id]);
    };
    await avertir();
    expect(envois).toEqual([corpsAttendu]);

    // Le montant change : l'encadré disparaît, et ne revient pas avec la valeur d'origine (il faut renvoyer).
    await montant.fill('1234,57');
    await expect(avertissement).toHaveCount(0);
    await montant.fill('1234,56');
    await expect(avertissement).toHaveCount(0);
    // La référence, puis la date : de même.
    await avertir();
    await reference.fill('VIR 42');
    await expect(avertissement).toHaveCount(0);
    await reference.fill('');
    await avertir();
    await date.fill('01-01-2000');
    await expect(avertissement).toHaveCount(0);
    await date.fill(dateSaisie);
    await expect(avertissement).toHaveCount(0);
    expect(envois).toEqual([corpsAttendu, corpsAttendu, corpsAttendu]);

    // Renvoyé, l'avertissement revient ; « Enregistrer quand même » renvoie la même demande avec l'identifiant affiché. Le serveur
    // répond après une seconde : les deux boutons restent désactivés pendant l'envoi.
    await avertir();
    await page.route('**/api/reglements', async (route) => {
      if (route.request().method() === 'POST') await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.continue();
    });
    const reponse = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/reglements');
    await quandMeme.click();
    await expect(quandMeme).toBeDisabled();
    await expect(envoyer).toBeDisabled();
    expect((await reponse).status()).toBe(201);
    expect(envois).toEqual([corpsAttendu, corpsAttendu, corpsAttendu, corpsAttendu, { ...corpsAttendu, doublonsConfirmes: [premier.id] }]);
    await expect(page.getByRole('status').filter({ hasText: /^Règlement de 1\u202F234,56\u00A0€ enregistré pour / })).toHaveText(`Règlement de 1\u202F234,56\u00A0€ enregistré pour ${client.raisonSociale}.`);
    await expect(formulaire).toHaveCount(0);
    await expect(page.getByTestId('double-saisie')).toHaveCount(0);

    // En base : deux règlements de 1 234,56 €, le second par virement, sans référence ; F réglée de 2 469,12 € (reste dû 1 130,88 €).
    const reglements = await reglementsDuClient();
    expect(reglements).toHaveLength(2);
    const second = reglements.find((r) => r.id !== premier.id)!;
    expect([second.montant, second.moyen, second.reference]).toEqual([1234.56, 'VIREMENT', null]);
    const aRegler = (await (await apiAdmin.get('/factures/a-regler')).json()) as { factures: { id: string; resteDu: number; montantRegle: number }[] };
    expect(aRegler.factures.filter((f) => f.id === facture.id).map((f) => [f.resteDu, f.montantRegle])).toEqual([[1130.88, 2469.12]]);
    // Journal de la facture : la confirmation tracée sur l'affectation du second règlement, et seulement sur elle.
    const journal = (await (await apiAdmin.get(`/factures/${facture.id}/journal`)).json()) as { action: string; detail: string }[];
    const affectations = journal.filter((entree) => entree.action === 'REGLEMENT_AFFECTE').map((entree) => entree.detail).sort();
    expect(affectations).toEqual([
      `Règlement ${premier.id} du ${dateSaisie} (chèque, réf. ${referenceCheque}) : 1\u202F234,56 € affectés ; reste dû 2\u202F365,44 €`,
      `Règlement ${second.id} du ${dateSaisie} (virement) : 1\u202F234,56 € affectés ; reste dû 1\u202F130,88 € ; double saisie probable confirmée (règlement ${premier.id} du ${dateSaisie})`,
    ].sort());
    // Le tableau des règlements les montre tous deux.
    const tableau = page.getByRole('table', { name: 'Règlements enregistrés' });
    await expect(tableau.locator('tr', { hasText: referenceCheque })).toContainText(/1\u202F234,56\u00A0€/);
    await expect(tableau.locator('tr', { hasText: client.raisonSociale })).toHaveCount(2);
  });
});
