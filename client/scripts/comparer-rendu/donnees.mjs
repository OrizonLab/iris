// Données du relevé, créées par l'API en super administrateur, avant les deux relevés ; seules les heures
// des interventions (chantier E, temps passé) sont déclarées par le technicien, et les pièces de
// l'assistante technique créées par elle, chacun avec son propre jeton.
//
// Les deux clients voient ensuite exactement ces données (mêmes identifiants, mêmes dates) :
// aucune normalisation n'est nécessaire. Elles rendent les sections que le découpage déplace :
// journaux d'achats et d'heures avec correction, archivage et restauration, journal d'audit,
// factures liées (facture et avoir), barème réduit, chantiers terminés (encaissé ou non), affaire
// annulée, chantier en cours sans saisie ni commercial, coûts de l'intervention issue du devis et
// des suites SAV avec une marge négative, planning de la semaine (chantier,
// hors suivi, événement à deux techniciens, affectation issue d'une intervention), file à
// planifier (visite de contrat et curative), partage publié, barèmes, devis signé à ouvrir,
// comptes de chaque sorte (administrateur, responsable hiérarchique, actif ou désactivé, compte
// désactivé), écran Factures (pièces de chaque statut et de chaque origine, règlements, avoirs,
// échéances d'un contrat récurrent, facture au temps passé, pièces de l'assistante technique, deux
// pages).
// Les noms portent un suffixe propre à l'exécution, pour qu'une base déjà servie reste
// utilisable ; une base neuve donne des relevés plus courts. Les scénarios des factures y trouvent
// leurs pièces par leur numéro ou par le nom du client, suffixé, et toujours en page 1 (pièces
// du jour, créées en dernier) ; seule une base neuve donne exactement deux pages.
import { randomUUID } from 'node:crypto';
import { JETON_SECOURS, jetonPour } from './commun.mjs';

const FUSEAU = 'Europe/Paris';

// Jour civil de la société, décalé de `jours`, au format JJ-MM-AAAA ou AAAA-MM-JJ.
function jourCivil(jours, format = 'fr') {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' })
    .formatToParts(new Date(Date.now() + jours * 86_400_000));
  const valeur = (type) => parties.find((partie) => partie.type === type).value;
  return format === 'fr' ? `${valeur('day')}-${valeur('month')}-${valeur('year')}` : `${valeur('year')}-${valeur('month')}-${valeur('day')}`;
}

// Décalage, en jours, du lundi de la semaine en cours (fuseau de la société).
function decalageLundi() {
  const jour = new Intl.DateTimeFormat('en-GB', { timeZone: FUSEAU, weekday: 'short' }).format(new Date());
  return -['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(jour);
}

export async function preparerDonnees(api) {
  // Le serveur répond avant d'avoir créé le compte de secours (SUPERADMIN_EMAILS) : on réessaie.
  let secours;
  for (let essai = 0; essai < 60; essai += 1) {
    secours = await fetch(`${api}/auth/secours`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: JETON_SECOURS }) });
    if (secours.ok || secours.status !== 403) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!secours.ok) throw new Error(`accès de secours refusé : ${secours.status} ${await secours.text()}`);
  const superAdmin = (await secours.json()).user;
  // Le jeton de secours expire au bout d'une heure ; un jeton signé pour le même compte non.
  const jeton = jetonPour(superAdmin.id);

  // Par défaut au nom du super administrateur ; `auNomDe` ouvre l'appel au nom d'un autre compte.
  const appel = async (methode, chemin, corps, auNomDe = jeton) => {
    const reponse = await fetch(`${api}${chemin}`, {
      method: methode,
      headers: { Authorization: `Bearer ${auNomDe}`, ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: corps === undefined ? undefined : JSON.stringify(corps),
    });
    const texte = await reponse.text();
    if (!reponse.ok) throw new Error(`${methode} ${chemin} : ${reponse.status} ${texte}`);
    return texte ? JSON.parse(texte) : null;
  };
  const suffixe = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const nom = (libelle) => `Relevé ${libelle} ${suffixe}`;

  // Identité de la société : sans elle, une facture ne s'émet pas (lot 6a-1) et un devis ne se signe
  // pas (lot 6a-2). Seuls les champs exigés et vides sont complétés, comme dans les fixtures E2E.
  const societe = await appel('GET', '/company');
  const identite = { raisonSociale: 'Société du relevé', siret: '12345678900011', adresse: '1 rue des Tests', codePostal: '14000', ville: 'Caen' };
  const manquants = Object.fromEntries(Object.entries(identite).filter(([cle]) => !String(societe[cle] ?? '').trim()));
  if (Object.keys(manquants).length) await appel('PUT', '/company', manquants);

  // Comptes.
  const compte = (cle, libelle, role) => appel('POST', '/users', { email: `releve.${cle}.${suffixe}@iris.test`, name: nom(libelle), role });
  const conducteur = await compte('conducteur', 'Conducteur', 'CONDUCTEUR_TRAVAUX');
  const commercial = await compte('commercial', 'Commercial', 'COMMERCIAL');
  const technicien = await compte('technicien', 'Technicien', 'TECHNICIEN');
  // Administration sans super administration (onglets Société et Modules absents), responsable
  // hiérarchique du technicien (choix du responsable non vide), compte désactivé.
  const administrateur = await compte('administrateur', 'Administrateur', 'ADMIN');
  const responsable = await compte('responsable', 'Responsable', 'RESPONSABLE');
  await appel('PATCH', `/users/${technicien.id}/responsable-hierarchique`, { responsableHierarchiqueId: responsable.id });
  const ancien = await compte('ancien', 'Ancien compte', 'CONDUCTEUR_TRAVAUX');
  await appel('PATCH', `/users/${ancien.id}/actif`, { actif: false });
  // Responsable désactivé après coup : le choix du responsable du conducteur le marque.
  const parti = await compte('parti', 'Responsable parti', 'RESPONSABLE');
  await appel('PATCH', `/users/${conducteur.id}/responsable-hierarchique`, { responsableHierarchiqueId: parti.id });
  await appel('PATCH', `/users/${parti.id}/actif`, { actif: false });

  // Client, référentiels, intervenants (le premier relié au compte technicien). Sans SIREN, un devis
  // ne se signe pas (lot 6a-2 bis) ; unique en base, il est tiré du suffixe de l'exécution.
  const client = await appel('POST', '/clients', { raisonSociale: nom('Client'), siren: suffixe.slice(-9) });
  await appel('POST', `/clients/${client.id}/sites`, { nom: 'Facturation', adresse: '2 rue du Relevé', codePostal: '14000', ville: 'Caen', estSiteFacturation: true });
  const fournisseurs = [await appel('POST', '/fournisseurs', { nom: nom('Fournisseur A'), contact: 'Contact A' }), await appel('POST', '/fournisseurs', { nom: nom('Fournisseur B') })];
  const categories = [await appel('POST', '/categories', { nom: nom('Catégorie A'), description: 'Matériel' }), await appel('POST', '/categories', { nom: nom('Catégorie B') })];
  const intervenants = [
    await appel('POST', '/intervenants', { nom: nom('Intervenant A'), role: 'TECHNICIEN', tauxHoraireCharge: 42.5 }),
    await appel('POST', '/intervenants', { nom: nom('Intervenant B'), role: 'TECHNICIEN', tauxHoraireCharge: 38 }),
  ];
  await appel('PUT', `/intervenants/${intervenants[0].id}/compte`, { userId: technicien.id });

  // Devis signés : deux convertis en chantiers (A au conducteur, B au technicien), un à ouvrir.
  const devisSigne = async (objet) => {
    const devis = await appel('POST', '/devis', { clientId: client.id, objet: nom(objet), lignes: [
      { designation: 'Caméra', nature: 'FOURNITURE', quantite: 2, prixUnitaireHt: 412.5, tauxTva: 20 },
      { designation: 'Pose', nature: 'MAIN_OEUVRE', quantite: 6, prixUnitaireHt: 55, tauxTva: 20 },
    ] });
    await appel('PUT', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await appel('POST', `/devis/${devis.id}/signature`, { signataire: 'Client du relevé', confirme: true });
    return devis;
  };
  const ouvrir = async (devis, responsableId) => appel('POST', `/devis/${devis.id}/convertir`, {
    cible: 'CHANTIER', responsableId, commercialId: commercial.id, types: ['Vidéo'], dateDebut: jourCivil(-20),
  });
  const chantierA = await ouvrir(await devisSigne('Affaire A'), conducteur.id);
  const chantierB = await ouvrir(await devisSigne('Affaire B'), conducteur.id);
  await appel('PATCH', `/chantiers/${chantierB.id}`, { responsableId: technicien.id });
  // Terminés : en attente d'encaissement (badge, bannière) et encaissé.
  const chantierC = await ouvrir(await devisSigne('Affaire terminée'), conducteur.id);
  await appel('PATCH', `/chantiers/${chantierC.id}/statut`, { statut: 'TERMINE' });
  const chantierD = await ouvrir(await devisSigne('Affaire encaissée'), conducteur.id);
  await appel('PATCH', `/chantiers/${chantierD.id}/statut`, { statut: 'TERMINE' });
  await appel('PATCH', `/chantiers/${chantierD.id}/encaisse`, { encaisse: true });
  await appel('PATCH', `/chantiers/${chantierA.id}`, { baremeReduit: true });
  await devisSigne('Affaire à ouvrir');

  // Saisies du chantier A : dates et montants distincts (les tris sont par date et par valeur).
  const achat = (jours, montantHT, i, description) => appel('POST', '/achats', {
    chantierId: chantierA.id, fournisseurId: fournisseurs[i].id, categorieId: categories[i].id, date: jourCivil(jours), description, montantHT, numeroFacture: `F-${-jours}`,
  });
  const achats = [await achat(-12, 120.4, 0, 'Câbles'), await achat(-9, 310, 1, 'Enregistreur'), await achat(-6, 45.25, 0, 'Fixations')];
  await appel('PATCH', `/achats/${achats[0].id}`, { montantHT: 125.4, motifCorrection: 'Facture rectifiée' });
  await appel('DELETE', `/achats/${achats[2].id}`, { motifArchivage: 'Doublon' });
  const heure = (chantierId, jours, intervenantId, nbrHeures) => appel('POST', '/heures', { chantierId, intervenantId, date: jourCivil(jours), nbrHeures, commentaire: `Pose J${jours}` });
  const heures = [await heure(chantierA.id, -11, intervenants[0].id, 7.5), await heure(chantierA.id, -8, intervenants[1].id, 4)];
  await heure(chantierB.id, -7, intervenants[0].id, 3.5);
  await appel('PATCH', `/heures/${heures[1].id}`, { nbrHeures: 4.5, motifCorrection: 'Oubli de la demi-heure' });

  // Facture émise liée au chantier A (prérequis comptables d'une base neuve).
  await preparerFacturation(appel);
  const facture = await appel('POST', '/factures', { clientId: client.id, origine: 'CHANTIER', chantierId: chantierA.id, dateEmission: jourCivil(0), dateEcheance: jourCivil(30), lignes: [{ designation: 'Acompte du relevé', quantite: 1, prixUnitaireHt: 300, tauxTva: 20 }] });
  const factureA = await appel('POST', `/factures/${facture.id}/emettre`);

  // Planning de la semaine en cours, file à planifier et partage publié.
  const lundi = decalageLundi();
  const type = await appel('POST', '/planning/types', { nom: nom('Formation'), couleur: '#7c3aed' });
  await appel('POST', '/planning/events', { categorie: 'CHANTIER', chantierId: chantierA.id, dateDebut: jourCivil(lundi, 'iso'), dateFin: jourCivil(lundi + 1, 'iso'), intervenantIds: [intervenants[0].id] });
  await appel('POST', '/planning/events', { categorie: 'HORS_CHANTIER', titre: nom('Dépannage'), client: 'Client de passage', creneau: 'MATIN', dateDebut: jourCivil(lundi + 2, 'iso'), intervenantIds: [intervenants[1].id] });
  await appel('POST', '/planning/events', { categorie: 'EVENEMENT', typeEventId: type.id, creneau: 'HEURES', heureDebut: '08:00', heureFin: '12:00', dateDebut: jourCivil(lundi + 3, 'iso'), intervenantIds: [intervenants[0].id, intervenants[1].id] });
  const contrat = await appel('POST', '/contrats-maintenance', { clientId: client.id, titre: nom('Visite annuelle'), periodiciteMois: 12, dureePrevisionnelleMinutes: 90, dateDebut: '01-01-2099' });
  await appel('POST', `/contrats-maintenance/${contrat.id}/generer-intervention`);
  await appel('POST', '/interventions', { clientId: client.id, titre: nom('Panne caméra'), dateSouhaitee: '15-12-2099' });
  // Affectation issue d'une intervention : nature masquée, titre en lecture seule.
  const planifiee = await appel('POST', '/interventions', { clientId: client.id, titre: nom('Remplacement détecteur'), dateSouhaitee: '20-12-2099' });
  await appel('PUT', `/interventions/${planifiee.id}/planning`, { dateDebut: jourCivil(lundi + 4, 'iso'), creneau: 'HEURES', heureDebut: '09:00', heureFin: '10:30', intervenantIds: [intervenants[1].id] });
  await appel('POST', '/planning/share');

  // Barèmes non vides pour l'onglet Marges et commissions.
  await appel('PUT', '/parametres/remuneration', {
    baremeStandard: [{ plafond: 1000, taux: 5 }, { plafond: null, taux: 8 }], baremeReduit: [{ plafond: null, taux: 3 }],
    libelleBaremeReduit: 'Barème réduit du relevé', objectifCaMensuel: 20000, primeObjectifCa: 150, objectifMargeMensuel: 5000, primeObjectifMarge: 100, primeSuiviAdministratif: 50,
  });

  // Fiche chantier, branches ajoutées pour la PR C (découpage de la fiche) : créées en dernier, sans
  // nouveau compte ni référentiel, pour que les numéros déjà relevés ne changent pas. Hors des fiches
  // A, E, F et G, seuls changent la liste des chantiers de l'Administration et le choix d'un chantier
  // du planning, qui comptent E et G, en cours.
  //
  // Chantier E : le devis ouvre le chantier, puis une intervention, rattachée au chantier, et la suite
  // SAV de celle-ci ; le technicien déclare ses heures sur chacune (coûts de l'intervention issue du
  // devis et des suites). Elles sont placées deux semaines avant la semaine en cours : hors des deux
  // semaines du planning relevé, et hors de la file « Interventions à planifier ». Un achat au-delà du
  // budget vendu rend la marge et la marge estimée négatives, avec l'alerte « En perte ».
  const devisE = await devisSigne('Affaire avec suites');
  const chantierE = await ouvrir(devisE, conducteur.id);
  const interventionE = await appel('POST', `/devis/${devisE.id}/convertir`, { cible: 'INTERVENTION' });
  const suiteE = await appel('POST', `/interventions/${interventionE.id}/suites`, {});
  const jetonTechnicien = jetonPour(technicien.id);
  for (const [intervention, nbrHeures] of [[interventionE, 1.5], [suiteE, 0.5]]) {
    await appel('PUT', `/interventions/${intervention.id}/planning`, { dateDebut: jourCivil(lundi - 14, 'iso'), creneau: 'HEURES', heureDebut: '08:30', heureFin: '09:30', intervenantIds: [intervenants[0].id] });
    await appel('POST', `/interventions/${intervention.id}/couts/heures`, { date: jourCivil(lundi - 14), nbrHeures }, jetonTechnicien);
  }
  await appel('POST', '/achats', { chantierId: chantierE.id, fournisseurId: fournisseurs[1].id, categorieId: categories[1].id, date: jourCivil(-5), description: 'Centrale de remplacement', montantHT: 1400, numeroFacture: 'F-E' });

  // Chantiers F et G, sans saisie ni commercial : la clé `commercialId` est omise, une valeur vide
  // étant refusée dès qu'un compte commercial existe. F est annulé (affaire annulée), G reste en cours
  // (« aucune depuis le démarrage »).
  const ouvrirSansCommercial = async (devis) => appel('POST', `/devis/${devis.id}/convertir`, {
    cible: 'CHANTIER', responsableId: conducteur.id, types: ['Vidéo'], dateDebut: jourCivil(-20),
  });
  const devisF = await devisSigne('Affaire annulée');
  const chantierF = await ouvrirSansCommercial(devisF);
  await appel('POST', `/devis/${devisF.id}/annulation`, { motif: 'Annulation du relevé' });
  const chantierG = await ouvrirSansCommercial(await devisSigne('Affaire sans saisie'));

  // Chantier A : un pointage archivé puis restauré (entrée « RESTAURATION » du journal d'audit), et un
  // avoir partiel de sa facture émise (ligne « Avoir » des factures liées, facturé HT diminué).
  await appel('DELETE', `/heures/${heures[0].id}`, { motifArchivage: 'Archivé par erreur' });
  await appel('POST', `/heures/${heures[0].id}/restaurer`, { motifRestauration: 'Pointage bien réalisé' });
  const avoirA = await appel('POST', `/factures/${facture.id}/avoirs`, { lignes: [{ designation: 'Remise du relevé', quantite: 1, prixUnitaireHt: 50, tauxTva: 20 }] });

  // Arrondis d'affichage de la fiche (audit des montants de #478). Chantier H : dépenses égales au vendu,
  // marge exactement nulle (#212). Chantier I : 5,75 h et 0,25 h aux deux taux du relevé (main-d'œuvre au
  // millième, 253,875 €) et un achat de 901,50 € : heures vendues faites, marge et marge estimée de
  // −0,375 €, affichées −0,38 € (au centime) et 0 € (à l'euro, moitié vers l'extérieur, sans « -0 »).
  // Créés en dernier : hors de leurs fiches changent la liste des chantiers, le choix du planning et la
  // marge estimée de G, au coût horaire moyen de la société, que les heures de I modifient.
  const chantierH = await ouvrir(await devisSigne('Affaire à marge nulle'), conducteur.id);
  await appel('POST', '/achats', { chantierId: chantierH.id, fournisseurId: fournisseurs[1].id, categorieId: categories[1].id, date: jourCivil(-4), description: 'Fourniture au prix vendu', montantHT: 1155, numeroFacture: 'F-H' });
  const chantierI = await ouvrir(await devisSigne('Affaire au millième'), conducteur.id);
  await heure(chantierI.id, -3, intervenants[0].id, 5.75);
  await heure(chantierI.id, -3, intervenants[1].id, 0.25);
  await appel('POST', '/achats', { chantierId: chantierI.id, fournisseurId: fournisseurs[1].id, categorieId: categories[1].id, date: jourCivil(-3), description: 'Matériel au centime', montantHT: 901.5, numeroFacture: 'F-I' });

  // Écran Factures, pour la PR D (découpage de Factures.tsx) : pièces créées en dernier, sans nouveau
  // client ni nouvel intervenant, pour que les numéros déjà relevés ne changent pas. Toutes au client
  // du relevé, émises au jour de la société sauf mention contraire. Hors de l'écran Factures changent
  // les onglets Utilisateurs (l'assistante technique), Société (option pour les débits) et Journal de
  // l'administration. Sur une base neuve, la liste compte 28 pièces : en page 1, les 17 du jour, B2 et
  // 7 brouillons anciens ; en page 2, 3 brouillons anciens.
  const assistante = await compte('assistante', 'Assistante technique', 'ASSISTANTE_TECHNIQUE');
  // Une facture d'échéance ne s'émet qu'avec des mentions légales qui portent l'escompte et l'option
  // pour les débits à « Non » (contratsRecurrents/facturation.ts).
  const mentionsEscompte = await appel('POST', '/mentions-legales', { mentions: 'IRIS relevé — 1 rue des Tests, 14000 Caen', cgv: 'CGV du relevé', penalites: 'Pénalités du relevé', escompte: 'Escompte du relevé' });
  await appel('POST', `/mentions-legales/${mentionsEscompte.version}/publier`);
  await appel('PUT', '/company', { optionDebits: false });

  // Pièces de l'administration, hors affaire sauf mention contraire.
  const piece = (corps, jours = 0, auNomDe = jeton) => appel('POST', '/factures', {
    clientId: client.id, origine: 'HORS_AFFAIRE', dateEmission: jourCivil(jours), dateEcheance: jourCivil(jours + 30), ...corps,
  }, auNomDe);
  const horsAffaire = (motif, prixUnitaireHt) => ({ motifHorsAffaire: motif, lignes: [{ designation: motif, quantite: 1, prixUnitaireHt, tauxTva: 20 }] });
  const emettre = (brouillon, auNomDe = jeton) => appel('POST', `/factures/${brouillon.id}/emettre`, undefined, auNomDe);
  const regler = (emise, montant) => appel('POST', '/reglements', {
    clientId: client.id, dateReglement: jourCivil(0), montant, moyen: 'VIREMENT', reference: `Virement ${emise.numero}`, affectations: [{ factureId: emise.id, montant }],
  });
  // B1, brouillon du jour (« Émettre ») ; B2, brouillon antérieur à la dernière facture numérotée (« Émission impossible »).
  await piece(horsAffaire('Brouillon du jour', 40));
  await piece(horsAffaire('Brouillon antérieur', 60), -10);
  // F2, sans suite (« Annuler la facture ») ; F3, réglée en partie (reste dû, « un règlement a été reçu ») ;
  // F4, réglée ; F5, annulée par son avoir total ; F6, à 0,00 € (aucun avoir possible).
  const f2 = await emettre(await piece(horsAffaire('Facture sans suite', 200)));
  const f3 = await emettre(await piece(horsAffaire('Facture réglée en partie', 100)));
  await regler(f3, 100);
  const f4 = await emettre(await piece(horsAffaire('Facture réglée', 100)));
  await regler(f4, 120);
  const f5 = await emettre(await piece(horsAffaire('Facture annulée', 100)));
  await appel('POST', `/factures/${f5.id}/annuler`);
  await emettre(await piece(horsAffaire('Facture à zéro', 0)));
  // F9, intervention rattachée à l'affaire E (affaire et interventions liées) ; F10, contrat de maintenance.
  const f9 = await emettre(await piece({ origine: 'INTERVENTION', interventionId: interventionE.id, lignes: [{ designation: 'Intervention du relevé', quantite: 1, prixUnitaireHt: 150, tauxTva: 20 }] }));
  const f10 = await emettre(await piece({ origine: 'CONTRAT', contratMaintenanceId: contrat.id, lignes: [{ designation: 'Visite du relevé', quantite: 1, prixUnitaireHt: 90, tauxTva: 20 }] }));

  // Contrat récurrent trimestriel à échoir (gabarit de contrats-recurrents-facture-echeance.spec.ts), auquel
  // est rattaché un contrat de maintenance qui débute en 2099, hors de la file du planning. F8 : échéance
  // du 01-01-2025, émise, avec un avoir partiel ; F7 : échéance du 01-04-2025, laissée en brouillon.
  const recurrent = await appel('POST', '/contrats-recurrents', {
    clientId: client.id, type: 'ABONNEMENT', libelle: nom('Abonnement trimestriel'), dateDebut: '01-01-2025',
    periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: '3',
    lignes: [{ designation: 'Télésurveillance du relevé', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  });
  await appel('POST', `/contrats-recurrents/${recurrent.id}/lignes/${recurrent.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de l’abonnement du relevé' });
  const rattache = await appel('POST', '/contrats-maintenance', { clientId: client.id, titre: nom('Maintenance rattachée'), periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2099' });
  await appel('POST', `/contrats-recurrents/${recurrent.id}/rattachement`, { contratMaintenanceId: rattache.id, motif: 'Rattachement du relevé' });
  const echeance = async (debut) => {
    const apercu = await appel('GET', `/contrats-recurrents/${recurrent.id}/echeances/${debut}/apercu-facture`);
    return appel('POST', `/contrats-recurrents/${recurrent.id}/echeances/${debut}/facture`, { dateEmission: jourCivil(0), dateEcheance: jourCivil(0), totalHtAttendu: apercu.totalHt });
  };
  const f8 = await emettre(await echeance('2025-01-01'));
  await appel('POST', `/factures/${f8.id}/avoirs`, { lignes: [{ designation: 'Remise sur l’échéance', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }] });
  await echeance('2025-04-01');

  // Temps passé (gabarit de facture-temps-passe.spec.ts) : deux devis au temps passé, signés, convertis en
  // interventions TP1 et TP2, réalisées par le technicien deux semaines avant la semaine en cours, l'une le
  // mardi, l'autre le mercredi (hors des semaines relevées et de la file, à d'autres jours que celles du
  // chantier E). TP1 a sa facture au temps passé, en brouillon ; TP2 n'en a pas.
  await appel('PUT', '/parametres', { pasTempsPasseMinutes: 15 });
  const mainOeuvre = await appel('POST', '/catalogue/prestations', {
    estMainOeuvre: true, reference: `RELEVE-MO-${suffixe}`, nom: nom('Main-d’œuvre'), tauxTva: '20',
    prixVenteHt: '45.50', prixJourHorsContratHt: '320', prixHeureSousContratHt: '40', prixJourSousContratHt: '280', heuresParJour: '7',
  });
  const auTempsPasse = async (objet, jours) => {
    const devis = await appel('POST', '/devis', { clientId: client.id, objet: nom(objet), auTempsPasse: true, lignes: [
      { tempsPasse: true, designation: 'Main-d’œuvre au temps passé', quantite: 1, tarifTempsPasse: 'HORS_CONTRAT', catalogueFamille: 'prestations', catalogueId: mainOeuvre.id },
      { designation: 'Fourniture', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 },
    ] });
    await appel('POST', `/devis/${devis.id}/signature`, { signataire: 'Client du relevé', confirme: true });
    const intervention = await appel('POST', `/devis/${devis.id}/convertir`, { cible: 'INTERVENTION' });
    await appel('PUT', `/interventions/${intervention.id}/planning`, { dateDebut: jourCivil(lundi + jours, 'iso'), creneau: 'HEURES', heureDebut: '08:30', heureFin: '09:30', intervenantIds: [intervenants[0].id] });
    await appel('POST', `/interventions/${intervention.id}/couts/heures`, { date: jourCivil(lundi + jours), nbrHeures: 0.75 }, jetonTechnicien);
    await appel('PATCH', `/interventions/${intervention.id}/statut`, { statut: 'EN_COURS' });
    await appel('POST', `/interventions/${intervention.id}/rapports`, { contenu: 'Dépannage du relevé fait.', cleEnvoi: randomUUID() });
    await appel('PATCH', `/interventions/${intervention.id}/statut`, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' });
    return intervention;
  };
  const tp1 = await auTempsPasse('Dépannage facturé au temps passé', -13);
  const tp2 = await auTempsPasse('Dépannage au temps passé', -12);
  const apercuTp1 = await appel('GET', `/interventions/${tp1.id}/facture-temps-passe`);
  await appel('POST', `/interventions/${tp1.id}/facture-temps-passe`, { dateEmission: jourCivil(0), dateEcheance: jourCivil(30), totalHtAttendu: apercuTp1.totalHt });

  // Pièces de l'assistante technique, créées par elle : un brouillon, et une facture qu'elle émet.
  const jetonAssistante = jetonPour(assistante.id);
  await piece(horsAffaire('Brouillon de l’assistante', 70), 0, jetonAssistante);
  const factureAssistante = await emettre(await piece(horsAffaire('Facture de l’assistante', 80), 0, jetonAssistante), jetonAssistante);

  // Pagination : dix brouillons anciens, après toutes les pièces du jour.
  for (let rang = 1; rang <= 10; rang += 1) await piece(horsAffaire(`Brouillon ancien ${rang}`, 10), -40);

  return {
    comptes: { superAdmin: superAdmin.id, administrateur: administrateur.id, conducteur: conducteur.id, technicien: technicien.id, assistante: assistante.id },
    noms: { technicien: technicien.name, conducteur: conducteur.name, fournisseurA: fournisseurs[0].nom, categorieA: categories[0].nom, intervenantA: intervenants[0].nom },
    chantiers: { A: chantierA.id, B: chantierB.id, C: chantierC.id, D: chantierD.id, E: chantierE.id, F: chantierF.id, G: chantierG.id, H: chantierH.id, I: chantierI.id },
    planning: { depannage: nom('Dépannage'), formation: type.nom, planifiee: planifiee.titre ?? nom('Remplacement détecteur') },
    factures: {
      client: { id: client.id, nom: client.raisonSociale },
      numeros: { F1: factureA.numero, AV1: avoirA.numero, F2: f2.numero, F3: f3.numero, F8: f8.numero, F9: f9.numero, F10: f10.numero, AT: factureAssistante.numero },
      interventions: { E: interventionE.id, TP1: tp1.id, TP2: tp2.id },
      contrats: { visite: contrat.id, rattache: rattache.id },
    },
  };
}

// Plan comptable, règles, TVA et mentions publiées : sans eux, une facture ne s'émet pas.
async function preparerFacturation(appel) {
  const plan = async () => appel('GET', '/comptabilite');
  const compte = async (code, libelle, nature) => {
    const existant = (await plan()).comptes.find((item) => item.code === code);
    return existant || appel('POST', '/comptabilite/comptes', { code, libelle, nature });
  };
  const comptes = {
    CLIENT: await compte('411000', 'Clients', 'ACTIF'),
    VENTE_PRESTATION: await compte('706000', 'Prestations', 'PRODUIT'),
    VENTE_ARTICLE: await compte('707000', 'Articles', 'PRODUIT'),
  };
  const tva = await compte('445710', 'TVA collectée', 'TVA');
  for (const [cle, donnees] of [...Object.entries(comptes).map(([cle, c]) => [cle, { compteId: c.id }]), ['JOURNAL_VENTES', { journal: 'VE' }]]) {
    const actuelle = (await plan()).regles.find((regle) => regle.cle === cle);
    if (actuelle && (cle === 'JOURNAL_VENTES' ? actuelle.journal === 'VE' : actuelle.compteId === donnees.compteId)) continue;
    const version = actuelle ? { expectedValeur: cle === 'JOURNAL_VENTES' ? actuelle.journal : actuelle.compteId, expectedUpdatedAt: actuelle.updatedAt } : {};
    await appel('PUT', `/comptabilite/regles/${cle}`, { ...donnees, ...version, motif: 'Préparation du relevé' });
  }
  for (const taux of [20, 10]) {
    const existante = (await plan()).reglesTva.find((regle) => regle.taux === taux);
    if (existante?.compteId === tva.id) continue;
    await appel('PUT', `/comptabilite/tva/${taux}`, { compteId: tva.id, motif: 'Préparation du relevé', ...(existante ? { expectedCompteId: existante.compteId, expectedUpdatedAt: existante.updatedAt } : {}) });
  }
  const versions = await appel('GET', '/mentions-legales');
  if (!versions.some((version) => version.actif && version.publieeLe)) {
    const { version } = await appel('POST', '/mentions-legales', { mentions: 'IRIS relevé — 1 rue des Tests, 14000 Caen', cgv: 'CGV du relevé', penalites: 'Pénalités du relevé' });
    await appel('POST', `/mentions-legales/${version}/publier`);
  }
}
