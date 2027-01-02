// Table des routes de session des matrices de droits (lot D1a, cadrage version 3, §2.1 à §2.4).
//
// Chaque route de session de l'application a ici une entrée, et une seule : la famille de cibles que désigne son
// paramètre de dossier (null si elle n'en a pas), et sa nature :
//  - `lecture` : jouée pour chaque compte contre chaque cible de sa famille ; `requete` donne, s'il le faut, les
//    paramètres de requête fixes sans lesquels la route répond 400 à tous (plage de dates du planning…) ;
//  - `ecriture` : classée selon le cadrage §2.4, d'après le code et non d'après le verbe :
//      (a) écriture qu'un corps vide n'exécute pas : corps vide, chaque compte contre chaque cible de la famille ;
//      (b) action sans corps, avec un paramètre : chaque compte vise la seule cible `inexistant` ;
//      (c) action sans corps et sans paramètre : jouée à la fin, une route à la fois, empreinte avant et après
//          chaque appel, « écrit » ou « inchangé » enregistré dans la référence.
//    `validationAvantDroit` : la route valide le corps avant un contrôle de droit ou de périmètre fait dans le
//    gestionnaire ; son 400 masquerait un refus, et la référence le marque (cadrage §2.1, N16).
// Le test de couverture compare cette table aux routes de app.router.stack : une route ajoutée sans entrée, une
// écriture sans classe ou une entrée sans route font échouer le test.
//
// Classement relevé dans le code de main (d8ac605), puis éprouvé : chaque écriture (a) est jouée à corps vide sur
// toutes les cibles réelles de sa famille, et l'empreinte de toute la base, prise avant et après la route, prouve
// qu'aucune n'écrit. Une modification partielle dont le corps vide ne change rien (PATCH /api/chantiers/:id,
// PUT /api/clients/:id…) est donc en (a) ; une route dont le corps vide exécute l'action (supprimer un compte,
// archiver un équipement, recopier une affectation du planning…) est en (b), ou en (c) sans paramètre.
// Lot #587 (cadrage v2, « Tests », matrices, point 1) : l'activation d'un compte, son accès financier, sa marque « aussi
// commercial » et le partage du planning lisent leur drapeau en booléen strict, obligatoire : leur corps vide répond 400
// et n'écrit plus. Les trois routes de comptes passent donc de (b) à (a) marquée validation-avant-droit, comme le type
// d'un compte (le 400 du drapeau précède le refus du super administrateur ciblé, le 404 du compte système et les refus
// métier), et le partage du planning de (c) à (a).
// Lot #587, volet montants (cadrage v3, « Tests », matrices) : l'encaissement d'un chantier lit son drapeau en booléen
// strict, obligatoire ; son corps vide répond 400 sur un chantier existant non annulé, après le 404 et le 409 de l'affaire
// annulée, rendus sous le verrou de la ligne. La route reste en (a), non marquée validation-avant-droit : la garde
// requireAdmin précède le contrôle, et le 400 ne masque ni le 404 ni le 409.

// Routes ouvertes sans session : exclues des matrices d'entrée (le lien public du planning a sa petite table à
// part, cadrage §2.1, N5).
export const ROUTES_PUBLIQUES = [
  'GET /api/health', 'GET /api/config', 'POST /api/auth/sso', 'GET /api/auth/secours/etat', 'POST /api/auth/secours',
  'GET /api/planning/public/:token',
];
// Routes /api/v1 (clés d'intégration) : exclues de la matrice des sessions (D1a-1), elles ont leur propre table,
// ROUTES_CLES en fin de fichier, et leur matrice, matrice-droits-cles.test.mjs (D1a-2).
export const PREFIXE_CLES = '/api/v1/';

const L = (famille = null, extra = {}) => ({ famille, lecture: true, ...extra });
const A = (famille = null, extra = {}) => ({ famille, ecriture: 'a', ...extra });
const B = (famille = null, extra = {}) => ({ famille, ecriture: 'b', ...extra });
const C3 = (extra = {}) => ({ famille: null, ecriture: 'c', ...extra });
const VAD = { validationAvantDroit: true };

export const ROUTES_SESSION = {
  // --- Factures, comptabilité, règlements (administration) ---
  'GET /api/factures/chronologie': L(),
  // Réglages de l'échéance de paiement (lot « paramètres de facturation » ; réponses de Nelson du 13-12-2026, RC-17 et QN-4 ;
  // choix par défaut C3 du cadrage, à confirmer) : délai de paiement par défaut et seuil d'avertissement, lus sans paramètre
  // sous requireGestionFactures (l'administration et l'assistante technique, qui crée des factures et ne lit pas
  // GET /api/parametres), session seulement ; deux clés seulement. Déclarée avant /:id. Ses droits et sa réponse sont éprouvés
  // par parametres-echeance-paiement.test.mjs.
  'GET /api/factures/reglages-paiement': L(),
  // Repère « déjà facturée » (AT-4 : l'administration et l'assistante technique) : sans paramètre de requête fixe, la route
  // répond 400 « Origine invalide. » à qui passe sa garde ; ses réponses sont éprouvées par assistante-technique-avoirs.test.mjs.
  'GET /api/factures/deja-facturee': L(),
  'GET /api/factures/a-regler': L(),
  'GET /api/factures': L(),
  'GET /api/factures/:id/document.pdf': L('facture'),
  // Factur-X d'une pièce émise (lot FE-3b ; cadrage de #1146, version 2, § « FE-3b », précisé par le commentaire 8253494251) :
  // mêmes droits que le PDF (requireGestionFactures, périmètre facturesVisibles, 404 hors périmètre avant tout refus), en
  // session seulement ; 409 pour une pièce hors du circuit « B2B France » ou dont le fichier CII est impossible. Ses réponses
  // sont éprouvées par fichier-cii-facturx-fe3b.test.mjs.
  'GET /api/factures/:id/factur-x.pdf': L('facture'),
  'GET /api/factures/:id/envois': L('facture'),
  'POST /api/factures/:id/envois': A('facture'),
  // Transmissions d'une pièce faites hors d'Iris, notées à la main (lot K-2d, PR #989 ; réponse de Nelson du 22-12-2026 à
  // Q-981-5, « Oui, date et canal » ; choix 7 du commentaire 7953976007 de #980 : droits de l'envoi d'une facture, en session
  // seulement) : gardes requireGestionFactures, périmètre pieceVisible (404 hors périmètre) dans le gestionnaire. La saisie et
  // l'annulation valident leur corps (canal, date, confirmation ; motif) avant ce 404 : marquées validation-avant-droit. Le
  // paramètre :transmissionId de l'annulation prend sa valeur fixe (VALEURS_FIXES, identifiant absent) : la matrice y enregistre
  // les refus ; l'annulation admise, ses droits et ses refus sont éprouvés par factures-transmissions.test.mjs.
  'GET /api/factures/:id/transmissions': L('facture'),
  'POST /api/factures/:id/transmissions': A('facture', VAD),
  'POST /api/factures/:id/transmissions/:transmissionId/annulation': A('facture', VAD),
  'GET /api/factures/:id/journal': L('facture'),
  // Règlements reçus par une pièce, en lecture (AT-3 : l'administration, et l'assistante technique sur les pièces de son poste).
  'GET /api/factures/:id/reglements': L('facture'),
  'GET /api/factures/:id/tracabilite': L('facture'),
  'POST /api/factures': A(),
  'GET /api/facturation/prete-a-facturer': L(),
  'GET /api/comptabilite': L(),
  'POST /api/comptabilite/comptes': A(),
  'PATCH /api/comptabilite/comptes/:id': A('compte-comptable'),
  'GET /api/comptabilite/comptes/:id/journal': L('compte-comptable'),
  'PATCH /api/comptabilite/comptes/:id/activation': A('compte-comptable'),
  'POST /api/comptabilite/importer': A(),
  'GET /api/comptabilite/regles/journal': L(),
  'PUT /api/comptabilite/regles/:cle': A(),
  'DELETE /api/comptabilite/regles/:cle': A(),
  'DELETE /api/comptabilite/tva/:taux': A(),
  'PUT /api/comptabilite/tva/:taux': A(),
  'GET /api/factures/export-comptable.csv': L(),
  'POST /api/mentions-legales/:version/publier': B(),
  'POST /api/mentions-legales': A(),
  'GET /api/mentions-legales': L(),
  'POST /api/factures/:id/emettre': B('facture'),
  'POST /api/factures/:id/regler': A('facture'),
  'POST /api/factures/:id/annuler': A('facture'),
  'POST /api/factures/:id/avoirs': A('facture'),
  // Mentions du brouillon d'une facture d'échéance (K-1b-1 ; chemin générique de la note N2 du contrôle de cohérence) :
  // garde requireGestionFactures, puis périmètre du poste (pieceVisible) dans le gestionnaire, APRÈS la lecture du corps
  // (champs admis, dates JJ-MM-AAAA) : un corps vide répond 400 avant le 404 du périmètre, d'où la marque
  // validation-avant-droit et un corps valide rejoué par matrice-droits-ecritures-actions.test.mjs. Ses réponses sont
  // éprouvées par contrats-recurrents-facture-echeance-brouillon.test.mjs.
  'PATCH /api/factures/:id/brouillon': A('facture', VAD),
  // Abandon d'un brouillon de facture d'échéance (lot CR-S2 ; QN-5 A, réponse de Nelson du 13-12-2026 ; B4 du contrôle de son
  // cadrage), de tout brouillon depuis le lot V1 de #352 : gardes requireGestionContratsRecurrents et requireGestionFactures, puis motif lu AVANT la pièce (3 à 500
  // caractères), puis périmètre du poste (pieceVisible) dans le gestionnaire : un corps vide répond 400 avant le 404 du
  // périmètre, d'où la marque validation-avant-droit et un corps valide (motif) rejoué par
  // matrice-droits-ecritures-actions.test.mjs. Écriture qu'un corps vide n'exécute pas : (a). Ses réponses sont éprouvées par
  // contrats-recurrents-abandon-brouillon.test.mjs et factures-abandon-brouillon.test.mjs.
  'POST /api/factures/:id/abandon': A('facture', VAD),
  // Avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (lot K-3a-2b ; « La lister jusqu'à son
  // avoir », réponse de Nelson du 22-12-2026) : gardes requireGestionContratsRecurrents et requireGestionFactures, puis périmètre
  // du poste (pieceVisible, 404) dans le gestionnaire. L'aperçu (GET, sans écriture) lit le paramètre `designes` après le 404.
  // L'émission (POST) n'exige aucun champ (cleEnvoi, avoirsDesignes, totalTtcAttendu facultatifs) : un corps vide l'exécute sur
  // une facture éligible, d'où la classe (b), jouée sur la seule cible `inexistant`. Elle contrôle la clé d'envoi et le total TTC
  // attendu AVANT le 404 du périmètre (400 d'une clé mal formée, même hors du poste de l'assistante technique) : marquée
  // validation-avant-droit. Ses réponses, ses montants et ses droits sont éprouvés par
  // contrats-recurrents-avoir-resiliation.test.mjs.
  'GET /api/factures/:id/avoir-resiliation': L('facture'),
  'POST /api/factures/:id/avoir-resiliation': B('facture', VAD),
  // Unité et cas de TVA à 0 % d'une ligne de brouillon (lot FE-2b-1 ; cadrage FE-2b v3 du 13-12-2026, § 2.3 et § 7) : garde
  // requireGestionFactures, puis périmètre du poste (pieceVisible) et ligne de la pièce dans le gestionnaire, APRÈS la lecture
  // du corps (clés admises, corps non vide, unité) : un corps vide répond 400 avant le 404 du périmètre, d'où la marque
  // validation-avant-droit et un corps valide rejoué par matrice-droits-ecritures-actions.test.mjs. Cible : le couple pièce et
  // ligne (famille ligne-facture). Ses réponses sont éprouvées par lignes-unite-cas-tva-zero.test.mjs.
  'PATCH /api/factures/:id/lignes/:ligneId': A('ligne-facture', VAD),
  // Réglages « Cas de TVA à 0 % » et « Codes d'unité », listes officielles (lot FE-2b-1, § 5 et § 7 ; M-1, choix par défaut, à
  // confirmer) : garde requireAdmin, sans contrôle de droit ni de périmètre après elle ; la liste des cas actifs, pour le
  // choix sur une ligne, sous requireGestionFactures (administration et assistante technique). Session seulement, aucune
  // route /api/v1. Écritures (a) : un corps vide est refusé avant toute écriture (création d'un cas ou d'une correspondance :
  // 400, contenu requis ; modification d'un cas : 400, version requise ; modification d'une correspondance : 404 sur
  // l'identifiant absent, 409 « inchangé » sur une correspondance réelle). La suppression d'une correspondance s'exécute à
  // corps vide : (b). Leurs réponses sont éprouvées par reglages-tva-zero-unites.test.mjs.
  'GET /api/cas-tva-zero/actifs': L(),
  'GET /api/cas-tva-zero': L(),
  'POST /api/cas-tva-zero': A(),
  'PUT /api/cas-tva-zero/:id': A('cas-tva-zero'),
  'GET /api/correspondances-unites': L(),
  'POST /api/correspondances-unites': A(),
  'PUT /api/correspondances-unites/:id': A('correspondance-unite'),
  'DELETE /api/correspondances-unites/:id': B('correspondance-unite'),
  'GET /api/listes-officielles': L(),
  'GET /api/interventions/:id/facture-temps-passe': L('intervention'),
  'POST /api/interventions/:id/facture-temps-passe': A('intervention'),
  'GET /api/reglements': L(),
  'POST /api/reglements': A(),
  'POST /api/reglements/:id/contrepasser': A('reglement'),
  // --- Contrats de maintenance ---
  'GET /api/contrats-maintenance': L(),
  'GET /api/contrats-maintenance/generation-visites': L(),
  'POST /api/contrats-maintenance/generation-visites': C3(),
  'GET /api/contrats-maintenance/:id/journal-saisies': L('contrat'),
  // Marge d'un contrat (lot « marge d'un contrat », cadrage v3, § 3) : l'administration seule (requireAdmin), assistante
  // technique comprise refusée ; ses montants sont éprouvés par marge-contrat.test.mjs.
  'GET /api/contrats-maintenance/:id/marge': L('contrat'),
  'GET /api/contrats-maintenance/:id/document.pdf': L('contrat'),
  'GET /api/contrats-maintenance/:id/envois': L('contrat'),
  'POST /api/contrats-maintenance/:id/envois': A('contrat'),
  'POST /api/contrats-maintenance': A(),
  'PATCH /api/contrats-maintenance/:id': A('contrat'),
  'PATCH /api/contrats-maintenance/:id/statut': A('contrat'),
  // Site renseigné après coup (lot QL-2 ; réponse de Nelson du 14-12-2026 à la carte QL-2) : garde requireGestionContrats ; un
  // corps vide n'écrit rien (404 du contrat absent, 409 de l'état — annulé, site déjà renseigné, client désactivé —, puis 400
  // du site absent). Non marquée : le 400 vient après la garde, et le gestionnaire ne fait aucun contrôle de droit après elle.
  // Réponses éprouvées par site-renseigne-apres.test.mjs.
  'POST /api/contrats-maintenance/:id/site': A('contrat'),
  'POST /api/contrats-maintenance/:id/avancer-echeance': A('contrat'),
  'POST /api/contrats-maintenance/:id/generer-intervention': B('contrat'),
  // --- Registre des contrats récurrents (lot (k), K-1a-1) ---
  // Garde requireGestionContratsRecurrents (administration et assistante technique, réponse de Nelson du 28-11-2026,
  // « l'assistante technique doit avoir acces au registre », et réponse 10 « A » de 16:58:14 UTC). Écritures (a) : un corps
  // vide est refusé (400) avant toute écriture, même sur un contrat inexistant (création : type ; modification : aucun
  // champ modifiable ; statut : statut invalide ; rattachement et détachement : motif). Aucune n'est marquée
  // validation-avant-droit : le gestionnaire ne fait aucun contrôle de droit ni de périmètre après la garde. Leurs
  // réponses sont éprouvées par contrats-recurrents.test.mjs.
  'GET /api/contrats-recurrents': L(),
  // Taux de remise pour paiement d'avance de la société (correctif des montants, ordre de Nelson du 05-12-2026 ; règle 4 du
  // cadrage v2, choix par défaut de droits, confirmé par Nelson le 06-12-2026, « 4. Confirme les deux ») : lecture sans
  // paramètre sous la même garde, qui ne rend que les trois taux ; déclarée avant /:id. Ses droits et sa réponse sont éprouvés
  // par contrats-recurrents-remises.test.mjs.
  'GET /api/contrats-recurrents/remises': L(),
  // Augmentations annuelles à venir des abonnements (lot K-4b ; réponses de Nelson du 21-12-2026, dont « Oui, les huit choix
  // prudents ») : lecture sans paramètre sous la même garde, en session seulement, déclarée avant /:id ; aucun contrôle de droit
  // ni de périmètre après la garde. Ses droits, ses états et sa lecture sans écriture sont éprouvés par
  // contrats-recurrents-augmentation-pose.test.mjs.
  'GET /api/contrats-recurrents/augmentations': L(),
  // Facturation automatique des contrats récurrents (lot (k), K-2a ; réponses de Nelson du 22-12-2026, issue #980 ; choix C6 de
  // la conception, à confirmer) : état et passage lancé à la main, sous les gardes du registre et des factures (administration
  // et assistante technique), en session seulement, déclarés avant /:id ; aucun contrôle de droit ni de périmètre après elles.
  // Le passage est une action sans corps ni paramètre (c) : le réglage est vide dans le jeu de la matrice (vide à
  // l'installation), il répond 409 sans écriture. Le passage qui écrit, l'état et leurs droits sont éprouvés par
  // contrats-recurrents-facturation-automatique.test.mjs.
  'GET /api/contrats-recurrents/facturation-automatique': L(),
  'POST /api/contrats-recurrents/facturation-automatique/passages': C3(),
  'GET /api/contrats-recurrents/:id': L('contrat-recurrent'),
  'GET /api/contrats-recurrents/:id/journal-saisies': L('contrat-recurrent'),
  'POST /api/contrats-recurrents': A(),
  'PATCH /api/contrats-recurrents/:id': A('contrat-recurrent'),
  // Taux d'augmentation annuelle d'un abonnement (lot K-4a ; réponse de Nelson du 21-12-2026, « Copié sur chaque contrat » :
  // modifiable avec un motif) : même garde, en session seulement. Écriture (a) : un corps vide est refusé (400 du taux) avant
  // toute lecture, même sur un contrat inexistant ; non marquée validation-avant-droit : le gestionnaire ne fait aucun contrôle
  // de droit ni de périmètre après la garde. Réponses éprouvées par contrats-recurrents-augmentation.test.mjs.
  'PATCH /api/contrats-recurrents/:id/taux-augmentation': A('contrat-recurrent'),
  // Commercial d'un contrat récurrent (sous-lot I-4a ; règle 8 du cadrage du lot, Q-I-11 « Oui, telles quelles » ; cadrage d'I-4,
  // version 2, règle 3 : « route dédiée, motif obligatoire ») : même garde, en session seulement. Écriture (a) : un corps vide est
  // refusé (400, commercial absent du corps) avant toute lecture, même sur un contrat inexistant ; non marquée
  // validation-avant-droit : le gestionnaire ne fait aucun contrôle de droit ni de périmètre après la garde. Réponses éprouvées par
  // commissions-contrats-donnees.test.mjs.
  'PATCH /api/contrats-recurrents/:id/commercial': A('contrat-recurrent'),
  // Contrat remplacé d'un contrat récurrent (sous-lot I-4b-2b ; réponse de Nelson du 30-12-2026 à R-I4-4, « Le nouveau désigne
  // l'ancien » ; route dédiée, motif obligatoire, comme le commercial du contrat) : même garde, en session seulement. Écriture (a) : un
  // corps vide est refusé (400, remplaceContratId absent du corps) avant toute lecture, même sur un contrat inexistant ; non marquée
  // validation-avant-droit : le gestionnaire ne fait aucun contrôle de droit ni de périmètre après la garde. Réponses éprouvées par
  // commissions-contrats-remplacement.test.mjs.
  'PATCH /api/contrats-recurrents/:id/remplacement': A('contrat-recurrent'),
  'PATCH /api/contrats-recurrents/:id/statut': A('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/rattachement': A('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/detachement': A('contrat-recurrent'),
  // Résiliation notée et son annulation (lot K-3a-2a ; réponses de Nelson du 22-12-2026, « Oui, motifs légaux compris » et
  // « Avant l'effet, accord noté » ; mêmes droits que le registre) : même garde, en session seulement. Écritures (a) : un
  // corps vide est refusé (400 de la date de la demande, ou du motif pour l'annulation) avant toute lecture, même sur un
  // contrat inexistant ; non marquées validation-avant-droit : le gestionnaire ne fait aucun contrôle de droit ni de périmètre
  // après la garde. Réponses éprouvées par contrats-recurrents-resiliation.test.mjs.
  'POST /api/contrats-recurrents/:id/resiliation': A('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/resiliation/annulation': A('contrat-recurrent'),
  // Correction motivée de la date d'effet d'une résiliation notée (lot K-3a-4 ; réponse de Nelson du 23-12-2026, « Oui, correction
  // motivée » ; mêmes droits que la saisie et l'annulation, choix par défaut, à confirmer) : même garde, en session seulement. Écriture (a) : un corps vide est
  // refusé (400 de la date d'effet corrigée) avant toute lecture, même sur un contrat inexistant ; non marquée
  // validation-avant-droit : le gestionnaire ne fait aucun contrôle de droit ni de périmètre après la garde (le périmètre des
  // factures ne règle que le numéro cité dans un refus). Réponses éprouvées par contrats-recurrents-correction-resiliation.test.mjs.
  'POST /api/contrats-recurrents/:id/resiliation/correction': A('contrat-recurrent'),
  // Information avant reconduction (lot K-3b-2 ; code de la consommation, art. L215-1 ; réponse de Nelson du 22-12-2026 au
  // choix 8, « Oui, liste et envoi noté » ; mêmes droits que le registre, choix par défaut, à confirmer) : même garde, en session
  // seulement. La liste des reconductions à informer est une lecture sans paramètre, déclarée avant /:id ; le calendrier d'un
  // contrat, une lecture de la famille contrat-recurrent. Écritures (a) : un corps vide est refusé (400 du canal ; du motif pour
  // l'annulation) avant toute lecture, même sur un contrat inexistant ; non marquées validation-avant-droit : le gestionnaire ne
  // fait aucun contrôle de droit ni de périmètre après la garde. Le paramètre :envoiId de l'annulation prend sa valeur fixe
  // (VALEURS_FIXES, identifiant absent). Réponses éprouvées par contrats-recurrents-reconduction.test.mjs.
  'GET /api/contrats-recurrents/reconductions': L(),
  'GET /api/contrats-recurrents/:id/reconduction': L('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/reconduction/envois': A('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/reconduction/envois/:envoiId/annulation': A('contrat-recurrent'),
  // Confirmation de la résiliation au client, notée (lot K-3b-3 ; code de la consommation, art. L215-1-1 ; mêmes droits que la
  // résiliation, choix par défaut, à confirmer) : même garde, en session seulement. La liste des résiliations à confirmer est une
  // lecture sans paramètre, déclarée avant /:id ; l'état et les confirmations d'un contrat, une lecture de la famille
  // contrat-recurrent. Écritures (a) : un corps vide est refusé (400 du canal ; du motif pour l'annulation) avant toute lecture,
  // même sur un contrat inexistant ; non marquées validation-avant-droit : le gestionnaire ne fait aucun contrôle de droit ni de
  // périmètre après la garde. Le paramètre :confirmationId de l'annulation prend sa valeur fixe (VALEURS_FIXES, identifiant
  // absent). Réponses éprouvées par contrats-recurrents-confirmation-resiliation.test.mjs.
  'GET /api/contrats-recurrents/resiliations-a-confirmer': L(),
  'GET /api/contrats-recurrents/:id/resiliation/confirmations': L('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/resiliation/confirmations': A('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/resiliation/confirmations/:confirmationId/annulation': A('contrat-recurrent'),
  // Lignes de prix (lot (k), K-1a-2 ; « Lignes d'un contrat actif : oui » et réponse 10 « A » du 28-11-2026) : même garde.
  // Écritures (a) : un corps vide est refusé (400 du motif) avant toute lecture, même sur un contrat ou une ligne
  // inexistants. La clôture d'une ligne prend le couple contrat récurrent et ligne (famille ligne-contrat-recurrent de
  // donnees.mjs, comme les coûts SAV). Aucune n'est marquée validation-avant-droit : le gestionnaire ne fait aucun
  // contrôle de droit ni de périmètre après la garde. Leurs réponses sont éprouvées par contrats-recurrents-lignes.test.mjs.
  'POST /api/contrats-recurrents/:id/lignes': A('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/lignes/:ligneId/cloture': A('ligne-contrat-recurrent'),
  // Correction du seul texte d'une ligne (lot R-1168-1, cadrage v2, #1146 c. 8295463027 ; réponse de Nelson du 02-01-2027,
  // « Corriger le seul texte de la ligne ») : même garde que la clôture (administration et assistante technique), même couple
  // contrat récurrent et ligne ; un corps vide est refusé (400 du motif) avant toute lecture. Aucune n'est marquée
  // validation-avant-droit. Ses réponses sont éprouvées par contrats-recurrents-texte-ligne.test.mjs.
  'PATCH /api/contrats-recurrents/:id/lignes/:ligneId/texte': A('ligne-contrat-recurrent'),
  // Échéancier de facturation prévisionnel (lot (k), K-1a-4) : lecture sous la même garde, sans contrôle de droit ni de
  // périmètre après elle. Ses montants, son 404, son 422 (plafond) et le contrat annulé sont éprouvés par
  // contrats-recurrents-echeancier.test.mjs, son calcul par contrats-recurrents-echeancier-calcul.test.mjs.
  'GET /api/contrats-recurrents/:id/echeancier': L('contrat-recurrent'),
  // Facture d'une échéance (lot (k), K-1b-1 ; cadrage v4.1, § 3.2.4) : gardes requireGestionContratsRecurrents et
  // requireGestionFactures (administration et assistante technique), sans contrôle de droit ni de périmètre après elles
  // (un contrat récurrent n'a pas de périmètre). `:periodeDebut` : le début de la première période de
  // contrat-recurrent-actif (identifiant de la cible), une date fixe sans échéance pour la cible inexistante (VALEURS_FIXES,
  // donnees.mjs). L'aperçu rend des montants à ses seuls lecteurs, qui les voient : sa forme est décrite par donnees.txt, et
  // il n'entre pas dans la matrice des montants masqués (montants.txt). La création, écriture (a) : un corps vide est refusé
  // (400 des dates) avant toute écriture, même sur un contrat inexistant. Leurs réponses sont éprouvées par
  // contrats-recurrents-facture-echeance.test.mjs.
  'GET /api/contrats-recurrents/:id/echeances/:periodeDebut/apercu-facture': L('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/echeances/:periodeDebut/facture': A('contrat-recurrent'),
  // Facture de l'engagement restant à courir jusqu'au terme (lot K-3a-3a ; réponses de Nelson du 23-12-2026, « Une facture
  // unique à la date d'effet » et « Aussi pendant une reconduction ») : gardes requireGestionContratsRecurrents et
  // requireGestionFactures (administration et assistante technique), sans contrôle de droit ni de périmètre après elles (un
  // contrat récurrent n'a pas de périmètre). L'aperçu (GET, sans écriture) répond 409 sur un contrat sans résiliation notée
  // avec la facturation jusqu'au terme. La création, écriture (a) : un corps vide est refusé (400 des dates) avant toute
  // écriture, même sur un contrat inexistant. Leurs réponses, leurs montants et leurs droits sont éprouvés par
  // contrats-recurrents-engagement-restant.test.mjs.
  'GET /api/contrats-recurrents/:id/engagement-restant/apercu-facture': L('contrat-recurrent'),
  'POST /api/contrats-recurrents/:id/engagement-restant/facture': A('contrat-recurrent'),
  // Référentiel des financeurs d'une location financée (lot K-6a ; réponses de Nelson du 25-12-2026 à Q-K6-1 à Q-K6-5, issue
  // #1049, choix par défaut 1 à 4, à confirmer) : garde requireGestionContratsRecurrents (administration et assistante technique),
  // en session seulement, aucune route /api/v1 ; aucun contrôle de droit ni de périmètre après la garde. Écritures (a) : un corps
  // vide est refusé avant toute écriture (ajout : 400, fiche client requise ; modification : 400, activation requise, avant le 404
  // d'un financeur inexistant). Cible de la modification : la famille financeur de donnees.mjs. Leurs réponses, leurs refus et
  // leurs entrées au journal sont éprouvés par contrats-recurrents-location.test.mjs.
  'GET /api/financeurs': L(),
  'POST /api/financeurs': A(),
  'PATCH /api/financeurs/:id': A('financeur'),
  // --- Interventions SAV ---
  'POST /api/interventions': A(),
  'GET /api/interventions': L(),
  'GET /api/interventions/journee': L(),
  'GET /api/interventions/:id': L('intervention'),
  'GET /api/interventions/:id/document.pdf': L('intervention'),
  'GET /api/interventions/:id/couts': L('intervention'),
  'POST /api/interventions/:id/couts/heures': A('intervention'),
  'POST /api/interventions/:id/couts/achats': A('intervention'),
  'PATCH /api/interventions/:id/couts/:type/:coutId': A('cout-sav', VAD),
  'POST /api/interventions/:id/couts/:type/:coutId/:action': A('cout-sav'),
  'GET /api/interventions/:id/journal-saisies': L('intervention'),
  'POST /api/interventions/:id/rapports': A('intervention', VAD),
  'POST /api/interventions/rapports/:rapportId/signature': A('compte-rendu', VAD),
  'PATCH /api/interventions/:id/statut': A('intervention', VAD),
  'GET /api/planning/interventions-a-planifier': L(),
  'PUT /api/interventions/:id/planning': A('intervention'),
  'POST /api/interventions/:id/remise-a-planifier': A('intervention', VAD),
  'PUT /api/interventions/:id/a-suivre': A('intervention', VAD),
  'POST /api/interventions/:id/suites': B('intervention'),
  // Site renseigné après coup (lot QL-2) : rôle (encadrement du SAV), périmètre relu sous le verrou de l'intervention (404),
  // état (409 : annulée, site déjà renseigné, affaire annulée, contrat annulé, client désactivé), puis le site (400 absent,
  // 404 d'un autre client). Un corps vide n'écrit rien ; non marquée : le 400 vient après le rôle et le périmètre.
  'POST /api/interventions/:id/site': A('intervention'),
  'GET /api/interventions/:id/envois': L('intervention'),
  'POST /api/interventions/:id/envois': A('intervention', VAD),
  // --- Compte connecté ---
  'GET /api/me': L(),
  'PUT /api/me/theme': C3(),
  // --- Chantiers ---
  'GET /api/chantiers': L(),
  'GET /api/chantiers/:id': L('chantier'),
  'GET /api/chantiers/:id/journal-saisies': L('chantier'),
  'GET /api/chantiers/:id/document.pdf': L('chantier'),
  'GET /api/chantiers/:id/envois': L('chantier'),
  'POST /api/chantiers/:id/envois': A('chantier'),
  'POST /api/chantiers': A(),
  'PATCH /api/chantiers/:id': A('chantier'),
  'DELETE /api/chantiers/:id': A('chantier'),
  'PATCH /api/chantiers/:id/statut': A('chantier', VAD),
  'PATCH /api/chantiers/:id/commercial': A('chantier'),
  // --- Comptes ---
  'GET /api/users': L(),
  'POST /api/users': A(),
  'DELETE /api/users/:id': B('compte'),
  'PATCH /api/users/:id/role': A('compte', VAD),
  'PATCH /api/users/:id/responsable-hierarchique': A('compte', VAD),
  'PATCH /api/users/:id/est-commercial': A('compte', VAD),
  'PUT /api/users/:id/permissions': A('compte'),
  'PATCH /api/users/:id/acces-finance': A('compte', VAD),
  'PATCH /api/users/:id/actif': A('compte', VAD),
  // Sous-lot I-2a-1 (#1080, Q-I-16) : date de fin du contrat, super administrateur seul (requireSuperAdmin avant le
  // gestionnaire). Le corps vide répond 400 (dateFinContrat attendue) avant le 404 du compte et le refus « à soi-même »
  // (403) du gestionnaire : (a) marquée validation-avant-droit.
  'PATCH /api/users/:id/fin-contrat': A('compte', VAD),
  // --- Équipes et fiches intervenant ---
  'GET /api/commerciaux': L(),
  'GET /api/conducteurs': L(),
  'GET /api/intervenants': L(),
  'POST /api/intervenants': A(),
  'PUT /api/intervenants/:id': A('fiche-intervenant'),
  'PUT /api/intervenants/:id/compte': A('fiche-intervenant', VAD),
  'PUT /api/intervenants/:id/main-oeuvre': A('fiche-intervenant'),
  'DELETE /api/intervenants/:id': B('fiche-intervenant'),
  // --- Planning ---
  'GET /api/planning/chantiers': L(),
  // Calendrier et horaires de la société au planning (lot J-1 ; réponses de Nelson du 26-12-2026 à Q-J-4, « Non », et à
  // Q-986-1, « Oui, tel quel », #1065) : gardes de GET /api/planning/events (session, refus du commercial et assimilés, planning
  // actif), même plage de dates fixe (sans elle, 400 pour tous les comptes admis). Ses droits, sa plage et ses jours sont
  // éprouvés par planning-calendrier-horaires.test.mjs.
  'GET /api/planning/calendrier': L(null, { requete: 'plage' }),
  // Plage de dates fixe autour du jour de la société (sans elle, 400 pour tous les comptes admis).
  'GET /api/planning/events': L(null, { requete: 'plage' }),
  'POST /api/planning/events': A(),
  'PATCH /api/planning/events/:id': B('affectation'),
  'DELETE /api/planning/events/:id': B('affectation'),
  'GET /api/planning/types': L(),
  'POST /api/planning/types': A(),
  'PUT /api/planning/types/:id': A('type-planning'),
  'DELETE /api/planning/types/:id': B('type-planning'),
  'GET /api/planning/share': L(),
  'POST /api/planning/share': C3(),
  'PATCH /api/planning/share': A(),
  // Astreintes (lot J-2a ; réponses de Nelson du 26-12-2026 à Q-J-1 « Tableau et roulement », Q-J-6 « Un seul », Q-J-2 « Une
  // semaine » et Q-J-3 « Iris propose, vous validez », #1065 ; droits : choix par défaut du cadrage, à confirmer, règle 5) :
  // gardes du planning (session, refus du commercial et des rôles assimilés, planning actif), puis celle du module
  // (ASTREINTES_DESACTIVEES, sauf pour le super administrateur) ; écritures sous la garde d'écriture du planning (refus du
  // technicien), aucune clé d'intégration. Le module est désactivé à l'installation : le jeu de données l'active, règle la relève
  // et la liste du roulement et pose trois astreintes (famille astreinte) ; entrees.txt rejoue aussi les routes module désactivé.
  // La lecture du tableau prend la plage fixe du planning (sans elle, 400 pour tous les comptes admis). Corps vide : 400 pour la
  // liste du roulement, la proposition, le changement de technicien et l'échange, avant toute lecture du tableau (a) ; la
  // publication, sans corps ni paramètre, publie les astreintes proposées non finies (c) ; la suppression d'une astreinte
  // proposée est une action sans corps (b). Leurs règles sont éprouvées par astreintes.test.mjs.
  'GET /api/astreintes': L(null, { requete: 'plage' }),
  'GET /api/astreintes/roulement': L(),
  'PUT /api/astreintes/roulement': A(),
  'POST /api/astreintes/propositions': A(),
  'PATCH /api/astreintes/:id': A('astreinte'),
  // Remplacement en cours de période (lot J-2b ; réponse de Nelson du 26-12-2026, « Couper la période au remplacement ») : mêmes
  // gardes que le changement de technicien ; son corps vide répond 400 (forme du remplacement) avant la lecture de l'astreinte,
  // comme le changement de technicien avant son 404, sans contrôle de droit ni de périmètre dans le gestionnaire (a). Ses règles
  // sont éprouvées par astreintes.test.mjs.
  'POST /api/astreintes/:id/remplacement': A('astreinte'),
  'POST /api/astreintes/echanges': A(),
  'POST /api/astreintes/publication': C3(),
  'DELETE /api/astreintes/:id': B('astreinte'),
  // --- Référentiels des achats ---
  'GET /api/categories': L(),
  'POST /api/categories': A(),
  'PUT /api/categories/:id': A('categorie'),
  'DELETE /api/categories/:id': B('categorie'),
  'GET /api/fournisseurs': L(),
  'POST /api/fournisseurs': A(),
  'PUT /api/fournisseurs/:id': A('fournisseur'),
  'DELETE /api/fournisseurs/:id': B('fournisseur'),
  // --- Saisies Travaux ---
  'POST /api/achats': A(null, VAD),
  'PATCH /api/achats/:id': A('achat'),
  'DELETE /api/achats/:id': A('achat'),
  'POST /api/achats/:id/restaurer': A('achat'),
  'GET /api/achats': L(),
  'GET /api/heures': L(),
  'POST /api/heures': A(null, VAD),
  'PATCH /api/heures/:id': A('heure'),
  'DELETE /api/heures/:id': A('heure'),
  'POST /api/heures/:id/restaurer': A('heure'),
  'PATCH /api/chantiers/:id/encaisse': A('chantier'),
  'PUT /api/commerciaux/:id/prime-mensuelle': A('compte'),
  // --- Paramètres, clés, clients, catalogue, devis ---
  'GET /api/parametres': L(),
  // Sans paramètre « q », l'administration reçoit 400 : avec lui, la route interroge recherche-entreprises.api.gouv.fr,
  // service extérieur qu'un test n'appelle pas.
  'GET /api/registry/companies': L(),
  'GET /api/admin/api-keys': L(),
  'GET /api/admin/api-scopes': L(),
  'POST /api/admin/api-keys': A(),
  'POST /api/admin/api-keys/:id/revoke': B('cle'),
  'GET /api/clients': L(),
  'POST /api/clients': A(),
  'GET /api/clients/:id': L('client'),
  'PUT /api/clients/:id': A('client'),
  'DELETE /api/clients/:id': B('client'),
  'POST /api/clients/:clientId/contacts': A('client'),
  'PUT /api/clients/:clientId/contacts/:id': A('contact'),
  'POST /api/clients/:clientId/sites': A('client'),
  'PUT /api/clients/:clientId/sites/:id': A('site'),
  'GET /api/clients/:clientId/equipements': L('client'),
  'POST /api/clients/:clientId/equipements': A('client'),
  'POST /api/clients/:clientId/equipements/:id/archiver': B('equipement'),
  'GET /api/clients/:id/chantiers': L('client'),
  // Journal des clients (réponse 3 de Nelson du 05-12-2026) : désactivations et réactivations d'une fiche, lues par les comptes
  // qui gèrent les clients (requireGestionClients ; choix par défaut, le plus restrictif, à confirmer), sans porte /api/v1.
  // Ses réponses sont éprouvées par journal-clients.test.mjs.
  'GET /api/clients/:id/journal-saisies': L('client'),
  'GET /api/catalogue/categories': L(),
  'POST /api/catalogue/categories': A(),
  'GET /api/catalogue/:family': L(),
  'POST /api/catalogue/:family': A(),
  'PUT /api/catalogue/:family/:id': A('fiche-catalogue'),
  'DELETE /api/catalogue/:family/:id': B('fiche-catalogue'),
  'GET /api/devis/catalogue': L(),
  // Taux préremplis de l'abonnement d'un devis (lot K-5b ; cadrage, section 1, choix par défaut, à confirmer) : les quatre taux
  // de GET /api/contrats-recurrents/remises, lus sans paramètre sous requirePermission('devis:write'), en session seulement
  // (aucune route /api/v1), déclarée avant /:id ; aucun contrôle de droit ni de périmètre après la garde. Ses valeurs, ses droits
  // et sa lecture sans écriture sont éprouvés par devis-taux-abonnement.test.mjs.
  'GET /api/devis/taux-abonnement': L(),
  'GET /api/devis': L(),
  'POST /api/devis': A(null, VAD),
  'PATCH /api/devis/:id': A('devis', VAD),
  'POST /api/devis/:id/revisions': B('devis'),
  'POST /api/devis/:id/signature': A('devis'),
  'GET /api/devis/:id/document.pdf': L('devis'),
  'GET /api/devis/:id/envois': L('devis'),
  'POST /api/devis/:id/envois': A('devis'),
  // Journal du cycle de vie d'un devis (réponse de Nelson du 13-12-2026, lecture retenue : les changements de statut sont
  // journalisés) : lu en session avec le droit de lecture des devis, comme le journal de ses envois, sans porte /api/v1. Ses
  // réponses sont éprouvées par journal-devis.test.mjs.
  'GET /api/devis/:id/journal-saisies': L('devis'),
  'PUT /api/devis/:id/statut': A('devis'),
  'POST /api/devis/:id/convertir': A('devis', VAD),
  'GET /api/devis/a-convertir': L(),
  'POST /api/devis/:id/acompte': A('devis'),
  'POST /api/devis/:id/annulation': A('devis'),
  'POST /api/devis/:id/duplication': B('devis'),
  // --- Société, logo, réglages, journal d'administration ---
  'GET /api/company': L(),
  'PUT /api/company': A(),
  'GET /api/company/logo': L(),
  'PUT /api/company/logo': A(),
  'DELETE /api/company/logo': C3(),
  // Lot « Date de clôture de l'exercice » : lecture par tout compte connecté ; saisie et effacement réservés au super
  // administrateur (requireSuperAdmin avant le gestionnaire). La saisie à corps vide répond 400 (clôture absente) sans rien
  // écrire : (a). L'effacement n'a ni corps ni paramètre : (c) ; sans exercice saisi, il n'écrit rien.
  'GET /api/company/exercices': L(),
  // État des périodes à cheval sur la clôture (lot 6, E5 A ; RC-3 de l'avis de l'expert-comptable sur #846) : lecture seule, droits
  // de l'export comptable (requireAdmin : administration seule). Sans paramètre de requête fixe : la route répond 400 (date de
  // clôture absente) à qui passe sa garde, ce qui suffit à la matrice des entrées ; son contenu, ses refus 400 et 409 et ses droits
  // par type de compte sont éprouvés par etat-periodes-a-cheval.test.mjs.
  'GET /api/company/exercices/etat-periodes-a-cheval.csv': L(),
  // Archive datée du catalogue (QC5 A, réponse de Nelson du 06-12-2026 ; E6 (1), réponse « E6: ok » du 13-12-2026) : liste des
  // archives et fichier d'une archive, en session, administration seule (requireAdmin, comme l'état des périodes à cheval), aucune
  // route /api/v1. La liste prend d'abord les archives échues : la base de la matrice n'a aucun exercice, elle n'écrit donc rien et
  // répond 200 à qui passe sa garde. Le fichier, sans paramètre de requête fixe, répond 400 (date de clôture absente). Contenu, prise
  // des archives, refus 400 et 404 et droits par type de compte : archive-catalogue.test.mjs.
  'GET /api/company/exercices/archives-catalogue': L(),
  'GET /api/company/exercices/archive-catalogue.csv': L(),
  'PUT /api/company/exercice-en-cours': A(),
  'DELETE /api/company/exercices': C3(),
  'GET /api/parametres/remuneration': L(),
  'PUT /api/parametres/remuneration': A(),
  'PUT /api/parametres': A(),
  'GET /api/modules': L(),
  'PUT /api/modules': A(),
  'GET /api/journal-administration': L(),
  'GET /api/journal-administration/export.csv': L(),
  'PUT /api/journal-administration/conservation': A(),
  // Durées de conservation, lot B (cadrage v2, point 6) : durée des entrées sans lien comptable, réservée au super administrateur
  // (requireSuperAdmin), sans porte /api/v1. À corps vide : 400 sans écriture, (a). Valeurs, journal et purge qui suit le
  // changement : conservation-journaux.test.mjs.
  'PUT /api/journal-administration/conservation-sans-lien': A(),
  // Durées de conservation, lot C-a : durée supplémentaire des comptes rendus signés, réservée au super administrateur
  // (requireSuperAdmin), sans porte /api/v1. À corps vide : 400 sans écriture, (a). Valeurs, journal et purge qui suit le
  // changement : conservation-interventions.test.mjs.
  'PUT /api/journal-administration/conservation-comptes-rendus': A(),
  // Lot C-b de la conservation (cadrage, point 9 et « Interfaces fixées » ; N2) : gel en cas de litige, réservé au super
  // administrateur (requireSuperAdmin), sans porte /api/v1. Liste des gels actifs : lecture. Pose : à corps vide, 400 « Choisissez
  // un client. » sans écriture, (a). Levée : sans corps, avec l'identifiant du gel, (b) (à l'entrée, la cible inexistant : 404 au
  // super administrateur, 403 aux autres ; écritures réelles : le gel du client désactivé du jeu de données). Effets, refus et
  // journal : conservation-gel-litige.test.mjs.
  'GET /api/journal-administration/gels-conservation': L(),
  'POST /api/journal-administration/gels-conservation': A(),
  'DELETE /api/journal-administration/gels-conservation/:id': B('gel-conservation'),
  // --- Statistiques et commissions ---
  'GET /api/stats/global': L(),
  'GET /api/stats/conducteurs': L(),
  'GET /api/stats/conducteurs/assiduite': L(),
  'GET /api/stats/chantiers-repartition': L(),
  'GET /api/stats/intervenants': L(),
  'GET /api/stats/fournisseurs': L(),
  'GET /api/stats/types-chantiers': L(),
  'GET /api/stats/commerciaux': L(),
  // Calcul des commissions en lecture (lot (i), sous-lot I-2a-2 ; cadrage d'I-2a sur #1080, version 1 § 3.1 et version 2, M1, M7) :
  // session seulement, aucune route /api/v1. La lecture de l'administration (requireAdmin) et celle du commercial ou de
  // l'administrateur « aussi commercial » (403 « Accès réservé aux commerciaux. » sinon, avant le mois) exigent le paramètre
  // « mois » (AAAA-MM) : jouées sans lui, elles répondent 400 « Mois de commission invalide » à qui passe leur garde, comme
  // GET /api/factures/deja-facturee. Leurs montants, leur isolement, la marge masquée et la clé du mois sont éprouvés par
  // commissions-calcul.test.mjs.
  'GET /api/commissions': L(),
  // État des commissions acquises à une date (lot (i), sous-lot I-3c-3a ; cadrage d'I-3c-3, version 2, #1080, commentaire
  // 8177113281) : session seulement, aucune route /api/v1 ; lecture de l'administration (requireAdmin ; droit cible
  // remuneration.consulter). Jouée sans paramètre, elle lit la date par défaut (clôture du dernier exercice clos, sinon le jour
  // de la société) et répond 200 à qui passe sa garde. Ses montants, ses dates et leurs refus sont éprouvés par
  // commissions-etat.test.mjs.
  'GET /api/commissions/etat': L(),
  'GET /api/commissions/mes-commissions': L(),
  // Arrêté des commissions (lot (i), sous-lot I-2b-1 ; cadrage d'I-2b, version 3, § 2 et § 5, #1080, commentaire 8145394636) :
  // session seulement, aucune route /api/v1. La liste des arrêtés est une lecture de l'administration (requireAdmin ; droit cible
  // remuneration.consulter). L'arrêté d'un mois est réservé au super administrateur (requireSuperAdmin ; remuneration.modifier) :
  // à corps vide, 400 « Mois de commission invalide » sans écriture, (a). Ses conditions, le relevé figé, les gardes et le journal
  // sont éprouvés par commissions-arrete.test.mjs.
  'GET /api/commissions/arretes': L(),
  'POST /api/commissions/arretes': A(),
  // Prochain mois à arrêter (lot (i), sous-lot I-3a ; cadrage d'I-3, version 2, § 3, #1080, commentaire 8157037985 ; B1 du contrôle
  // de cohérence) : session seulement, aucune route /api/v1 ; lecture de l'administration (requireAdmin ; droit cible
  // remuneration.consulter), sans paramètre. Le mois rendu (avec et sans arrêté, mois ancien, mois du jour), ses bornes, « terminé »
  // et « premier » sont éprouvés par commissions-ecran.test.mjs.
  'GET /api/commissions/prochain-arrete': L(),
  // Régularisations motivées des commissions (lot (i), sous-lot I-2b-2a ; cadrage d'I-2b, version 3, § 3.11 et § 5, et version 4,
  // choix 1 à 6, #1080, commentaires 8145394636 et 8149529018) : session seulement, aucune route /api/v1. La liste est une lecture
  // de l'administration (requireAdmin ; remuneration.consulter). La saisie est réservée au super administrateur (requireSuperAdmin ;
  // remuneration.modifier) ; son refus sur soi-même (403) précède la lecture du corps, et le corps vide répond 400 « Montant
  // invalide » sans écriture : (a), non marquée. L'annulation (super administrateur) lit son motif avant la régularisation (404) et
  // avant le refus sur soi-même (403) : son corps vide répond 400 « Le motif est obligatoire » sans écriture, (a) marquée
  // validation-avant-droit, sur la famille regularisation-commission (régularisation d'AD-COM posée en base par le jeu de données, et
  // cible inexistante). Saisie admise, alerte, figement, gardes et journal : commissions-regularisations.test.mjs.
  'GET /api/commissions/regularisations': L(),
  'POST /api/commissions/regularisations': A(),
  'POST /api/commissions/regularisations/:id/annulation': A('regularisation-commission', VAD),
  // Plans commerciaux (lot (i), sous-lot I-1a ; cadrage #1080, réponses de Nelson du 27-12-2026, règle 10 : écritures par le super
  // administrateur, lecture par l'administration, le commercial lit son plan) : session seulement, aucune route /api/v1. La liste
  // (requireAdmin) et « mon plan » (commercial ou « aussi commercial », 403 sinon) sont des lectures. La création d'un plan,
  // l'attribution (corps vide : 400 du nom ou de la date d'effet, sans écriture), le renommage ou l'activation (corps vide : rien ne
  // change, aucune écriture) et la nouvelle version (corps vide : 400 de la date d'effet) sont des (a). La suppression d'une
  // version à venir et celle d'une attribution à venir s'exécutent sans corps : (b), sur les cibles du jeu de données (version à
  // venir et première version du jour ; attribution à venir et attribution du jour). Les réglages du fait générateur et du jour de
  // coupure refusent le corps vide (400, rien n'est écrit, depuis la correction de #1081) : classés (c) par exception à la règle
  // de classement en tête de fichier (une écriture qu'un corps vide n'exécute pas est en (a)), à reclasser en (a). Leurs règles,
  // refus et journaux sont éprouvés par plans-commerciaux.test.mjs.
  'GET /api/plans-commerciaux': L(),
  'GET /api/plans-commerciaux/mon-plan': L(),
  'POST /api/plans-commerciaux': A(),
  'PATCH /api/plans-commerciaux/:id': A('plan-commercial'),
  'POST /api/plans-commerciaux/:id/versions': A('plan-commercial'),
  'DELETE /api/plans-commerciaux/:id/versions/:versionId': B('version-plan-commercial'),
  'POST /api/plans-commerciaux/attributions': A(),
  'DELETE /api/plans-commerciaux/attributions/:id': B('attribution-plan-commercial'),
  'PUT /api/plans-commerciaux/reglages': C3(),
  // --- Analyse d'un chantier (bouchon 410) ---
  'POST /api/chantiers/:id/analyze': A('chantier'),
};

// --- Routes /api/v1 des clés d'intégration (lot D1a-2, cadrage §3) ---
// Chaque route /api/v1 de l'application a ici une entrée, et une seule : la famille de cibles que désigne son
// paramètre de dossier, sa nature (lecture, ou écriture classée (a), (b) ou (c) comme ci-dessus) et le scope que sa
// porte exige. Le test de couverture de matrice-droits-cles.test.mjs vérifie que la porte de chaque route est
// requireApiKey, en tête, que le scope relevé sur la fermeture de la porte est celui de la table, et qu'une route
// montée par routeMixte a le gestionnaire, la famille et le classement de sa jumelle de session. Une route /api/v1
// ajoutée sans entrée, ou une entrée sans route, fait échouer ce test.
// Les scopes chantiers:write, chantiers:archive et finances:read n'ouvrent aucune route /api/v1 : finances:read
// démasque des montants dans les réponses (lot D1a-3) ; les deux autres ne servent à rien à une clé d'intégration
// aujourd'hui (CIBLE §4.2), alors qu'en session ils ouvrent la saisie et l'archivage Travaux (requireTravauxWrite,
// requireTravauxArchive), par le type de compte ou accordés individuellement.
const K = (scope, definition) => ({ ...definition, scope });
// Validation avant droit propre à la porte /api/v1 : le gestionnaire valide le corps avant un contrôle de droit qui
// ne vise que les clés, si bien qu'une clé reçoit 400 là où ce contrôle la refuserait. Sa jumelle de session, gardée
// avant le gestionnaire, n'a pas ce contrôle ; le test de couverture admet ce seul écart à la jumelle.
const VAD_CLE = { validationAvantDroit: true, validationAvantDroitPropreALaCle: true };
export const ROUTES_CLES = {
  // --- Chantiers et saisies Travaux (routeMixte, sans garde de rôle côté session) ---
  'GET /api/v1/chantiers': K('chantiers:read', L()),
  'GET /api/v1/achats': K('chantiers:read', L()),
  'GET /api/v1/heures': K('chantiers:read', L()),
  // --- Société (route propre à la clé, distincte de GET /api/company) ---
  'GET /api/v1/company': K('company:read', L()),
  // --- Clients, contacts, sites ---
  'GET /api/v1/clients': K('clients:read', L()),
  'POST /api/v1/clients': K('clients:write', A()),
  'GET /api/v1/clients/:id': K('clients:read', L('client')),
  'PUT /api/v1/clients/:id': K('clients:write', A('client')),
  'DELETE /api/v1/clients/:id': K('clients:write', B('client')),
  'POST /api/v1/clients/:clientId/contacts': K('clients:write', A('client')),
  'PUT /api/v1/clients/:clientId/contacts/:id': K('clients:write', A('contact')),
  'POST /api/v1/clients/:clientId/sites': K('clients:write', A('client')),
  'PUT /api/v1/clients/:clientId/sites/:id': K('clients:write', A('site')),
  // --- Parc d'équipements ---
  'GET /api/v1/clients/:clientId/equipements': K('equipements:read', L('client')),
  'POST /api/v1/clients/:clientId/equipements': K('equipements:write', A('client')),
  'POST /api/v1/clients/:clientId/equipements/:id/archiver': K('equipements:write', B('equipement')),
  // --- Catalogue ---
  'GET /api/v1/catalogue/categories': K('catalogue:read', L()),
  'POST /api/v1/catalogue/categories': K('catalogue:write', A()),
  'GET /api/v1/catalogue/:family': K('catalogue:read', L()),
  'POST /api/v1/catalogue/:family': K('catalogue:write', A()),
  // Une clé reçoit 403 sur une main d'œuvre existante (catalogue/main-oeuvre.ts, modifierPrestation), après la
  // validation du corps : à corps vide, 400 (choix par défaut, passation section 4, « Main d'œuvre au catalogue »).
  'PUT /api/v1/catalogue/:family/:id': K('catalogue:write', A('fiche-catalogue', VAD_CLE)),
  'DELETE /api/v1/catalogue/:family/:id': K('catalogue:write', B('fiche-catalogue')),
  // --- Devis ---
  'GET /api/v1/devis': K('devis:read', L()),
  'POST /api/v1/devis': K('devis:write', A(null, VAD)),
  'PATCH /api/v1/devis/:id': K('devis:write', A('devis', VAD)),
  'POST /api/v1/devis/:id/revisions': K('devis:write', B('devis')),
  'PUT /api/v1/devis/:id/statut': K('devis:write', A('devis')),
  'POST /api/v1/devis/:id/convertir': K('devis:write', A('devis', VAD)),
};
