# Iris — état et passation du développement

Cette passation est courte depuis le 13-12-2026 (décision de Nelson du 13-12-2026 sur le coût du circuit, piste 1 : [historique](HISTORIQUE-DECISIONS.md#décision-du-13-12-2026-sur-le-coût-du-circuit)). Elle garde l'état, ce qui reste à faire, les questions ouvertes et les choix par défaut en vigueur, une ligne chacun. Le détail au 13-12-2026 est figé dans [l'archive de la passation](PASSATION-ARCHIVE-2026-12-13.md) (copie intégrale de la passation à `d0930d9`, plus de 1 Mo) : la lire par recherche ciblée (`grep -n` et lignes voisines), jamais en entier. Les lots livrés sont dans les sections « Lot du … » de [l'historique](HISTORIQUE-DECISIONS.md). Les liens `PASSATION-ARCHIVE-2026-12-13.md#…` renvoient à une section de l'archive ; quand l'élément est une puce ou un bloc en gras de cette section, la ligne le nomme pour le retrouver par `grep -n`.

Iris est la propriété exclusive de Nelson Cabral (OrizonLab) ; c'est un ERP français natif pour métiers techniques, une instance et une base par société. Il est **en développement, rien n'est en production** : seul Nelson décide de la mise en service ([CLAUDE.md](../CLAUDE.md#mode-de-livraison)). Voir la [vision produit](PRODUCT-VISION-ERP-TECHNIQUE.md), le [modèle de droits](MODELE-DROITS-COMPTES.md) et la [configuration](CONFIGURATION-ENVIRONNEMENT.md). Distinction constante : **implémenté** (fusionné, testé), **partiel**, **prévu**, **validé comptablement** (décision de Nelson citée, ou avis favorable sans réserve de l'`expert-comptable` depuis le 06-12-2026) et **validé pour mise en service** (décision de Nelson citée seulement).

## Point de reprise (13-12-2026)

- **État** : `main` à `35eedaf` (13-12-2026, fusion de #880), après `7815249` (passation #875). Dernier lot de code applicatif : [#880](https://github.com/OrizonLab/iris/pull/880) (correctif FE-2b Q2 A), précédé de [#876](https://github.com/OrizonLab/iris/pull/876) (FE-2c-1b) et [#878](https://github.com/OrizonLab/iris/pull/878) (FE-2c-2) : tous **implémentés**, non validés comptablement (avis « favorable sous réserves »), non validés pour mise en service. Détail : [historique](HISTORIQUE-DECISIONS.md#lots-du-13-12-2026-soir--876-878-et-880).
- **PR ouvertes** : aucune, hors la PR documentaire de cette passation. Suivis non bloquants : [#874](https://github.com/OrizonLab/iris/issues/874), [#877](https://github.com/OrizonLab/iris/issues/877), [#879](https://github.com/OrizonLab/iris/issues/879), [#881](https://github.com/OrizonLab/iris/issues/881) (options a, b et c de l'avis pour le cadrage de FE-2d).
- **Issues ouvertes** (relevé du 13-12-2026, après #881) : 180, dont 173 étiquetées `suivi-audit`.
- **Relais de session** : le compte Claude Code habituel est en limite hebdomadaire jusqu'au vendredi 18-12-2026 à 4 h. Une autre session reprend le développement et s'arrête en fin de lot avant cette heure, pour éviter deux sessions simultanées.
- **Lots suivants, dans l'ordre proposé par Claude Code (à confirmer par Nelson)** : FE-2d (modèle canonique et contrôle avant le numéro ; son cadrage traite les options a, b et c de l'avis sur #880, issue #881), puis les lots de la section 2 ([lots prévus par les réponses du 13-12-2026](PASSATION-ARCHIVE-2026-12-13.md#lots-prévus-par-les-réponses-du-13-12-2026-ordre-proposé-par-claude-code-à-confirmer-par-nelson)). L'écart d'écran de FE-2c-1b (date de la prestation d'un particulier posée par l'API seulement) est levé par #878 (MC-19).
- **Circuit** : Claude Code fusionne toute PR de Claude Code (CI verte et audits fusionnables sur la même SHA) ; une passation documentaire par jour de travail ; règles du coût du circuit dans [CLAUDE.md](../CLAUDE.md#mode-de-livraison).
- **Décisions de Nelson à relayer, pas des questions** : relecture humaine des articles L441-9, L441-10, L441-16 et D441-5 du Code de commerce (« Ok », non faite) ; permissions Microsoft 365 `Mail.Send` et `User.Read` à ajouter à l'inscription Entra (« ok », non constatées) ; décision de mise en production : rien n'est validé ([archive](PASSATION-ARCHIVE-2026-12-13.md#point-de-reprise-13-12-2026), puce « À Nelson, pas des questions »).
- **Réponses de Nelson récentes** (citées mot pour mot dans l'historique) : [questions groupées du 13-12-2026](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-13-12-2026-questions-groupées) ; [QB-1 et QF-4](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-13-12-2026-qb-1-et-qf-4) ; [QC1 à QC6 et #790](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-06-12-2026-qc2-à-qc6-et-790) ; [FE-2 et validation comptable](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-06-12-2026-073116-utc) ; [validation comptable du 26-11-2026](HISTORIQUE-DECISIONS.md#validation-comptable-du-26-11-2026).

## 1. État actuel par domaine

Statuts au 13-12-2026. « Implémenté » veut dire fusionné et testé ; aucun lot n'est « validé pour mise en service », sauf les deux lots nommés en section 5. Détail de chaque domaine : [archive, section 1](PASSATION-ARCHIVE-2026-12-13.md#1-état-actuel-par-domaine) (puce du même nom).

- **Identité, accès et droits** : implémenté (comptes, rôles, périmètres, journal des paramètres et des droits, matrice de non-régression D1a, Directeur aligné sur l'administration #504, assistante technique AT-1 à AT-4, booléens stricts, accès de secours) ; non validé pour mise en service. Choix « pas encore appliqués » : section 4, bloc « Droits et comptes ».
- **Dates** : implémenté (jour de la société, `JJ-MM-AAAA`) ; reste la date de la demande curative, qui n'accepte que `JJ-MM-AAAA`.
- **Formats d'affichage des montants, heures et pourcentages (A5)** : partiel, non validé pour mise en service, sans validation comptable.
- **Saisies décimales en texte (#394, lot U, #658)** : implémenté ; validé comptablement par Nelson le 26-11-2026 ; non validé pour mise en service.
- **Clients, sites, contacts** : implémenté ; journal des clients (#780), identité fiscale des clients et des sites (FE-1, #799) et pays codés (FE-2a-1, #810) implémentés ; non validé pour mise en service.
- **Catalogue et parc** : implémenté, y compris les mains d'œuvre au catalogue, **validées pour mise en service par Nelson le 24-10-2026** (section 5) ; reste la connexion aux catalogues fournisseurs (A8, plus tard).
- **Devis et affaire** : partiel (devis au temps passé, **validé pour mise en service par Nelson le 26-10-2026**, section 5 ; conversion, acompte et annulation en cascade implémentés ; reste : paiement ou rapprochement de l'acompte, absent).
- **Travaux (chantiers, heures, achats, rentabilité)** : implémenté ; la place dans le pilote reste une question (section 3).
- **SAV, planning, mobile** : partiel (parcours technicien, planning limité, remise à planifier, annulation, intervention de suivi liée, comptes rendus et PDF, journaux en ajout seul implémentés ; lot « Intervention d'une affaire annulée » #784 implémenté) ; non validé pour mise en service.
- **Contrats de maintenance** : partiel (échéances, visites automatiques #293, PDF et envoi) ; non validé pour mise en service.
- **Facturation et comptabilité** : partiel. Implémentés : règlements, avoirs, statut « réglée » par avoirs, TVA française et aux taux réels, facture au temps passé, FE-2a-1, FE-2a-2, FE-2b-1, FE-2b-2, FE-2c-1, FE-2c-1b (#876), FE-2c-2 (#878), correctif FE-2b Q2 A (#880) (aucun n'est validé comptablement : avis « favorable sous réserves », section 5 ; aucun n'est validé pour mise en service). **Prévus** : FE-2d, puis FE-3 (facturation électronique : formats structurés, plateforme agréée, statuts, e-reporting, absents).
- **Paiements, banque, télécom, financeurs** : absent, hors règlements saisis à la main et acompte constaté ; banque et rapprochement après le pilote.
- **Abonnements et contrats récurrents (lot (k))** : partiel, hors pilote. Implémentés : K-1a-1 à K-1a-4 (#709, #712, #715, #718, montants corrigés par #790), K-1b-1 (#821), K-1b-3 (#829) ; le reste est prévu ; #790 et #821 non validés comptablement.
- **Commissionnement** : fermé (aucune commission sans plan commercial, #159) ; le plan commercial (lot (i)) est prévu, hors pilote.
- **Microsoft 365 et personnalisation** : partiel (connexion Entra ; envoi des documents par Microsoft Graph, lot 6b, implémenté ; ni synchronisation ni modèles d'e-mails) ; non validé pour mise en service.
- **Installation et mise en service** : partiel, préparé et non validé (compose, migrations, CI, accès de secours, restauration éprouvée en CI sur données de synthèse) ; ne sont pas attestés : portail de secours de plateforme, configuration guidée de l'authentification, recette de production, sauvegarde et restauration sur l'instance pilote.

### Défauts connus et points à surveiller

Détail : [archive](PASSATION-ARCHIVE-2026-12-13.md#défauts-connus-et-points-à-surveiller) (puce du même nom).

- Création d'une intervention par un conducteur hors de son périmètre : non corrigée, tranchée par un choix par défaut « à appliquer » (section 4) ; question de calendrier ouverte (section 3).
- Saisie sur un chantier pendant l'annulation de son devis : non corrigée, choix par défaut « à appliquer ».
- Date de la demande curative : ne lit que `JJ-MM-AAAA` ; choix par défaut : l'aligner.
- Instabilités de tests suivies : [#505](https://github.com/OrizonLab/iris/issues/505) (tests sous charge), `types-compte.spec.ts` ([#498](https://github.com/OrizonLab/iris/issues/498), durée), « socket hang up » à surveiller en CI E2E ; relevé des familles de montant de `formats.test.ts` ([#499](https://github.com/OrizonLab/iris/issues/499)) à reprendre au passage à TypeScript 7.
- Performances sans rentabilité ([#506](https://github.com/OrizonLab/iris/issues/506)), `/admin` sur téléphone ([#147](https://github.com/OrizonLab/iris/issues/147), #150), périmètre des conducteurs par l'affaire ([#269](https://github.com/OrizonLab/iris/issues/269)), parcours `entetes-mobile` ([#152](https://github.com/OrizonLab/iris/issues/152)) : suivis `suivi-audit`, après le pilote.
- Réponses 404 sur identifiant inexistant ([#426](https://github.com/OrizonLab/iris/issues/426)), devis d'un client désactivé ([#438](https://github.com/OrizonLab/iris/issues/438), en partie corrigé, reste le complément de #468) : voir l'archive.
- Écarts d'affichage de la matrice des droits à l'écran (E1 et suivants, [#472](https://github.com/OrizonLab/iris/issues/472)) et libellés ([#475](https://github.com/OrizonLab/iris/issues/475)) : non corrigés, après le pilote.
- Autres suivis `suivi-audit` : une issue par PR depuis le 13-12-2026, une liste par date dans l'archive (puce « Autres suivis d'audit ouverts ») ; les listes à jour sont les issues elles-mêmes (170 ouvertes).

## 2. Pilote

Périmètre (A1, décision du 16-10-2026) : **option 1, SAV et maintenance** (clients, sites et contacts, devis, interventions SAV, contrats de maintenance et visites, planning, facturation des interventions et des contrats). Lots 1 à 6 décidés pour le premier jour, tous **implémentés**, **non validés pour mise en service** : règlements (#155), catalogue dans les devis (#161), parcours technicien sur téléphone (#166, #255, #257, #268, #272, #275), conversion des devis (#281), génération automatique des visites (#293, #302), envoi des documents (6a, 6b). Détail et tableau : [archive, section 2](PASSATION-ARCHIVE-2026-12-13.md#2-pilote). La facturation électronique (A2) suit la [cible](FACTURATION-ELECTRONIQUE-CIBLE.md) : lot 0 fusionné (#620), lots de code prévus, recette sur bac à sable avant le 01-06-2027 ; détail dans l'archive, section 2.

### Lots prévus par les décisions du 24-10-2026 (ordre décidé le 24-10-2026)

Tous **implémentés**, non validés pour mise en service, sauf les deux de la section 5 ([archive](PASSATION-ARCHIVE-2026-12-13.md#lots-prévus-par-les-décisions-du-24-10-2026-ordre-décidé-le-24-10-2026) ; [nuit du 26 au 27-10-2026](PASSATION-ARCHIVE-2026-12-13.md#lots-prévus-par-les-décisions-de-la-nuit-du-26-au-27-10-2026-ordre-proposé-à-confirmer) ; [04-11-2026](PASSATION-ARCHIVE-2026-12-13.md#lots-prévus-par-les-décisions-du-04-11-2026-ordre-de-mise-en-œuvre-de-claude-code-à-confirmer-par-nelson)).

- Main d'œuvre paramétrable, devis au temps passé, intervention de suivi liée, facture au temps passé, marge d'un SAV hors contrat, matériel d'une curative, marge d'un contrat de maintenance (#550) : implémentés.
- Directeur aligné (#504), assistante technique (AT-1 à AT-4) : implémentés.
- Statut d'une facture couverte par des avoirs (#524), pas d'avoir à 0,00 € (#530), détail des avoirs comme règlements (#534) : implémentés, validés comptablement par Nelson le 26-11-2026.
- Refus de facturer une origine annulée (#361), TVA française (#364), budget et heures prévues du chantier : implémentés.
- Anomalies d'écran #202 à #206 et correctif #499 : implémentés, lot terminé.

### Lots décidés hors pilote

[Archive](PASSATION-ARCHIVE-2026-12-13.md#lots-décidés-hors-pilote).

- **(i) Plan commercial** : **prévu**, hors pilote, aucun code ; recommandations des commissions à rédiger au cadrage et à présenter à Nelson avant le code (montants).
- **(j) Horaires de la société et astreintes** : **prévu**, hors pilote, aucun code.
- **(k) Abonnements et locations** : **partiel** (section 1) ; reste prévu : K-1b suite, lots « contrats récurrents, suites » ; cadrage [Abonnements et locations cible](ABONNEMENTS-LOCATIONS-CIBLE.md).
- **Date de clôture de l'exercice** : implémentée par [#846](https://github.com/OrizonLab/iris/pull/846), non validée pour mise en service.

### Lots prévus par les réponses du 13-12-2026 (ordre proposé par Claude Code, à confirmer par Nelson)

Tous **prévus** sauf le premier (aucun validé) ; texte complet : [archive](PASSATION-ARCHIVE-2026-12-13.md#lots-prévus-par-les-réponses-du-13-12-2026-ordre-proposé-par-claude-code-à-confirmer-par-nelson).

1. FE-2c-1b (#876), FE-2c-2 (#878) et correctif FE-2b Q2 A (#880) : **implémentés** le 13-12-2026, non validés pour mise en service.
2. FE-2d : modèle canonique et contrôle avant le numéro (QF-2 A, FE-1 Q1 A, Q3 A, Q4 A).
3. Lot « PDF des factures et des avoirs » (FE-2b Q3 A, RC-10, QN-2, AVO-1 avec RC-11 ; montants).
4. Lot « contrats récurrents, suites » (K-1b Q2, Q3, Q5, FE-2b Q4, RC-6, QN-1, QN-3, QN-5 ; montants).
5. Lot « paramètres de facturation » (RC-17 : 30 jours par défaut, paramétrable ; QN-4 : seuil d'avertissement, vide à l'installation).
6. Exercice : état des périodes à cheval sur la clôture (E5 A), avant la première clôture concernée.
7. Lots indépendants en parallèle : archive datée du catalogue (QC5 A, E6 (1)), conservation du journal depuis la clôture de l'exercice (E6 (2)), régime de TVA de la société (FE-1 Q2 A), journal du cycle de vie d'un devis, sélecteur de clients commun (#139).
8. Plus tard, hors pilote : couleurs paramétrables, lot (k) et augmentation automatique des abonnements, lot (i), FE-3 multi-plateformes, durées de conservation légales, export des ventes par exercice.

Sans code, à documenter : numérotation après une restauration (`deploy_guide.md`).

### Ordre de travail (proposé, à confirmer par Nelson)

Depuis le 16-10-2026 l'ordre suit le pilote ; l'ordre de travail de Nelson du 05-12-2026 ([historique](HISTORIQUE-DECISIONS.md#ordre-de-travail-et-règle-des-montants-de-nelson-du-05-12-2026-135113-utc)) remplace la consigne du 30-11-2026 « Traite les issues déjà ouvertes ». Ordre en vigueur : voir la liste ci-dessus ; le détail de l'ordre antérieur et des lots de suivis est dans l'[archive](PASSATION-ARCHIVE-2026-12-13.md#ordre-de-travail-proposé-à-confirmer-par-nelson). Pendant le pilote, un correctif ne passe avant un lot que s'il est bloquant ou s'il touche un montant ([CLAUDE.md](../CLAUDE.md#méthode-de-travail-décision-de-nelson-du-16-10-2026)).

### Chantiers techniques (décision de Nelson du 17-10-2026)

[Archive](PASSATION-ARCHIVE-2026-12-13.md#chantiers-techniques-décision-de-nelson-du-17-10-2026).

1. Dépendance `xlsx` et failles `npm audit` : implémenté (#175, #544).
2. Découpage de `server/index.ts` (14 PR, 204 lignes) et des écrans (PR A à D : #213, #214, #478, #852) : implémentés ; aucun fichier de code applicatif ne dépasse 800 lignes.
3. Droits flexibles ([`MODELE-DROITS-CIBLE.md`](MODELE-DROITS-CIBLE.md), validé par #182) et 4. paramétrage plutôt que règles en dur ([`PARAMETRAGE-CIBLE.md`](PARAMETRAGE-CIBLE.md), validé par #183) : propositions validées ; refonte des droits et lots P0 à P5 : voir l'archive pour l'état de chacun.
5. **Raccourcir `server/tests/README.md` (254 Ko) sous 60 Ko, à faire** (piste 1 du coût du circuit, [CLAUDE.md](../CLAUDE.md#mode-de-livraison)).

## 3. Questions ouvertes pour Nelson

Une ligne par question ouverte, aucune réponse n'est présumée ; texte et options : [archive, section 3](PASSATION-ARCHIVE-2026-12-13.md#3-questions-ouvertes-pour-nelson) (puce du même nom). Les questions tranchées sont dans [l'historique](HISTORIQUE-DECISIONS.md).

- **Q-EC (13-12-2026)** : appliquer aussi le format court des rapports (remarques R et C en détail, T et N en une ligne) à l'avis de l'`expert-comptable` ? ([CLAUDE.md](../CLAUDE.md#mode-de-livraison), piste 4.)
- **Dépendances et CI (#544, #546)** : cadence de `npm audit` en CI, version de Node (Node 20 en fin de vie), passage à react-router 8. Puce « Dépendances et CI ».
- **Charte graphique propre à Iris** : typographie, logo, remplacement de Montserrat ; seul le réglage basique des couleurs est répondu (13-12-2026). Puce « Charte graphique propre à Iris ».
- **Licence propriétaire et accès de l'éditeur (#538)** : lectures retenues, relecture juridique ([#539](https://github.com/OrizonLab/iris/issues/539)).
- **Travaux dans le pilote** : les écrans des chantiers restent-ils ouverts au pilote en l'état ? (non tranchée).
- **Lot (i), commissions** : jour de coupure, structure du barème, changement de plan, commissions récurrentes (NK-23), marge du commercial et essais successifs (lot (d)) ; recommandations à rédiger au cadrage. Le fait générateur est confirmé (13-12-2026).
- **Acompte et encaissé** (montants) : recommandation à rédiger au cadrage ; acompte constaté au-delà du devis ; case « acompte exigé » `null` refusé (#592, non visée par « Acompte : ok »).
- **Lot (k)** : NK-02 à NK-26 et QK non répondues ou à confirmer (modèle commun NK-01 A, NK-16 et NK-26 répondues) ; API des financeurs Grenke (NK-22). Puce « Lot (k), abonnements et locations ».
- **Facturation électronique (A2)** : plateforme agréée, date d'obligation de la société, N-01 à N-17 pour Nelson (N-01 et N-09 répondues), Q-01 à Q-25 pour le cabinet que Nelson porte, Q-PA-1 à Q-PA-3, EX-02. Puce « Facturation électronique (A2) ».
- **Catégorie d'opération de l'échéance d'un équipement loué** (à trancher avant FE-3) : proposition de Claude Code, location par la société : S ; vente à un financeur qui loue : B ; les types de contrat récurrent actuels sont ABONNEMENT et MAINTENANCE ; aucune réponse présumée ([historique](HISTORIQUE-DECISIONS.md#lots-du-13-12-2026-soir--876-878-et-880)).
- **FE-1 Q5** : sans réponse, réglée en pratique par FE-2a-1 ; **R4** (#815) : option (c) retenue au 13-12-2026, « à vérifier » dans l'avis ; **QK-04 / V-2** : section 5.
- **Conservation** : durée du tracé de la signature dessinée (valeur légale à sourcer) ; données personnelles du journal des chantiers (#585, RGPD) ; lecture « au moins six ans, dix ans » de QC3 A, à confirmer.
- **Auteur des écritures** : `RESTRICT` ou alignement sur #133 ([#136](https://github.com/OrizonLab/iris/issues/136)) ; auteur des écritures du démarrage (`SUPERADMIN_EMAILS`) par le compte système ?
- **Questions du planning public et de #784** (Q-P1, Q-P2, [#786](https://github.com/OrizonLab/iris/issues/786)) ; **périmètre d'une suite d'intervention** ([#776](https://github.com/OrizonLab/iris/issues/776), non posée).
- **Questions de #444** (Q1 à Q3 : facture sans ressaisie, une ou plusieurs factures par intervention, site et contact sur le devis) ; **Q1 à Q3 du passage hebdomadaire du 16-11-2026** ([#557](https://github.com/OrizonLab/iris/issues/557), jamais posées) ; chantier encaissé mais en cours, date de fin saisie avant la clôture.
- **Création d'une intervention hors du périmètre du conducteur** : le choix « à appliquer » n'a ni lot ni échéance.
- **Ordre des lots** : la lecture « K-1b avant la suite de FE-2 » et la place de l'archive annuelle du catalogue, de NC-1 et de NC-3 dans l'ordre sont à confirmer.
- **Points à confirmer par Nelson, sans réponse présumée** : Directeur (#504), assistante technique (AT-1 à AT-4), marge d'un contrat de maintenance (#550), entrée `REGLEMENT` du journal au nom de l'auteur de l'avoir, copie du PDF envoyé ou empreinte (lot 6b), lots de #534 : blocs correspondants de la section 3 de l'archive.
- **Lots du 24-10-2026, questions restantes** (montants) : refuser ou non la conversion en chantier d'un devis dont l'intervention porte déjà une facture vivante ; voie pour un brouillon au temps passé que la numérotation chronologique empêche d'émettre (abandon ou autre) ; facturation du matériel d'une intervention au temps passé (choix par défaut : non) ; texte du rappel « peut coûter au client » pour la suite d'une intervention issue d'un devis, au temps passé ou d'une affaire ; restauration d'une heure archivée après la remise « à planifier » ou l'annulation. Bloc « Remise « à planifier » et annulation » de l'[archive, section 3](PASSATION-ARCHIVE-2026-12-13.md#3-questions-ouvertes-pour-nelson).
- **Devis : figement et catalogue** : devis figé dès l'envoi (vision) ou à la signature (code), question relancée par l'envoi Microsoft 365 qui confirme l'envoi ; prix d'achat d'une fiche du catalogue effacé par une modification qui l'omet (question à poser) ; mentions du PDF du devis (durée de validité, CGV, assurance professionnelle), à confirmer avec le cabinet. Blocs « Catalogue dans les devis (lot pilote 2, #161) », « PDF du devis (lot 6a-2, #301) » et « Lot 6b » de l'[archive, section 3](PASSATION-ARCHIVE-2026-12-13.md#3-questions-ouvertes-pour-nelson).
- **Documents remis au client (lots 6a-4 et 6b)** : portée de « ni montant ni heures » pour le rapport de chantier (pied de page qui porte souvent un montant, textes des comptes rendus imprimés tels quels) ; rapport client réservé à l'administration ; barre d'actions de la fiche chantier ; objets et textes des courriels du compte rendu, du contrat de maintenance et du rapport de chantier (seuls ceux des devis, factures et avoirs sont validés) ; droit `clients:read` exigé pour envoyer un compte rendu ; virgule décimale du PDF des factures (montants). Blocs « Lot 6a-4 : documents remis au client » et « Lot 6b : envoi des documents par Microsoft 365 » de l'[archive, section 3](PASSATION-ARCHIVE-2026-12-13.md#3-questions-ouvertes-pour-nelson).
- **Journal d'un chantier, volets non posés** : champs de la fiche qui pèsent sur un montant (montant vendu, budgets par poste, heures vendues, date de fin, barème réduit) et retrait d'un compte supprimé des chantiers ; la clôture et la réouverture (#699) et l'annulation par le devis (#703) sont faites. Bloc « Journal de la clôture d'un chantier et des champs de sa fiche qui pèsent sur un montant » de l'[archive, section 3](PASSATION-ARCHIVE-2026-12-13.md#3-questions-ouvertes-pour-nelson).
- **Méthode d'audit, tests manquants sur les montants** (#357) : bloc du même nom de l'[archive, section 3](PASSATION-ARCHIVE-2026-12-13.md#3-questions-ouvertes-pour-nelson).

## 4. Choix par défaut, à confirmer

Une ligne par thème ; chaque bloc de l'[archive, section 4](PASSATION-ARCHIVE-2026-12-13.md#4-choix-par-défaut-à-confirmer) porte, par choix, son état (appliqué, appliqué à l'écran, à appliquer) et sa PR. Règle 5 de la méthode : option la plus simple ou la plus restrictive, corrigée par Nelson si besoin. Les choix confirmés le 13-12-2026 sont devenus des décisions (bloc « Choix par défaut confirmés le 13-12-2026 »).

- **Droits et comptes, Technicien** : blocs « Droits et comptes », « Technicien », « Lot pilote 3b et planning limité », « Journal des paramètres et des droits (lot (a), #133) », « Lot (d) » et « Lot (f) ».
- **Identité de l'application et propriété** : blocs « Identité de l'application (lot P0, #280) » et « Propriété exclusive, licence et accès de l'éditeur (#538) ».
- **Conversion, remise à planifier, annulation, suites liées, génération des visites** : blocs du lot 4 (#281), « Deux conversions par affaire… », « Remise « à planifier » », « Annulation d'une intervention », « Intervention de suivi liée » (deux PR), « Génération automatique des visites de maintenance » (#293).
- **Dates, chantiers, interface** : blocs « Dates », « Chantiers », « Interface ».
- **Règlements, avoirs, factures à 0,00 €** : blocs « Règlements », « Pas d'avoir à 0,00 € (#530) », « Détail des avoirs comme règlements (#534) », « Libellés du statut et de l'origine des factures (#542) », « Avoir partiel » (#251, #573), « Facture émise à 0,00 € » (#568).
- **Sécurité, dépendances, CI** : blocs « Dépendances : failles corrigées… », « Consommation de la CI (#546) », « Sécurité de la connexion (#562) », « Accès de secours… (#644) », « Variables d'environnement (#263) ».
- **Saisie des montants, devis, acompte** : blocs « Saisie des montants refusée plutôt que faussée (#564) », « Devis : taux d'acompte… (#571) », « Acompte des devis (#576) », « Saisie des heures vendues et des budgets du chantier (#393) ».
- **Catalogue, temps passé, marges, budget** : blocs « Catalogue dans les devis », « Main d'œuvre au catalogue », « Devis au temps passé », « Temps minimum facturé… », « Facture au temps passé », « Marge d'un SAV hors contrat », « Matériel d'une intervention curative », « Marge d'un contrat de maintenance (#550) », « Coût matériel prévu », « Heures prévues », « Ligne de main d'œuvre au jour ».
- **TVA et refus de facturer** : blocs « Refus de facturer une origine annulée » et « TVA française » (#364), « TVA aux taux réels (#772) ».
- **Documents PDF et envois** : blocs de l'envoi par la messagerie (6a-3), « Identité de l'émetteur et modèle des documents », « PDF du devis », « Identité du client », PDF du compte rendu, du contrat, rapport de chantier, production commune des PDF, Microsoft 365 (6b-1b, 6b-2), « Documents PDF et envois (#757) ».
- **Matrices de droits D1a** : blocs « Matrice des … » (D1a-1 à D1a-6, plafonds de durée), « Désignation des origines au rattachement d'une facture », « Passage hebdomadaire du `controleur-coherence` ».
- **Écrans, anomalies, rôles de l'équipe** : blocs « Tableau du catalogue sur téléphone », « Anomalies d'écran… des 04 et 05-11-2026 », « Directeur aligné (#504) », « Assistante technique » (AT-1 à AT-4).
- **Journaux, tests, restauration** : blocs « Journal des chantiers, interventions et contrats (#583) », « Tests des fonctions en base », « Restauration d'une sauvegarde (#640, #650) », « Vitesse des tests (#830, #840) ».
- **Lot (k) et contrats récurrents** : blocs « Lot (k), K-1a-1 à K-1a-4 », « Montants des contrats récurrents (#790) », « Facture d'une échéance (#821) », « Écrans de la facture d'une échéance (#829) ».
- **Lots de suivi du 30-11 au 05-12-2026** : blocs #726, #727, #732, #735, #738, #739, #743, #744, #745, #753, #757, #764, #772, #775, #777, #780, #784.
- **Facturation électronique** : blocs « Identité fiscale de la société (#793) », « Préfixes de numérotation (#798) », « Identité fiscale des clients et des sites (#799) », « Pays codés (#810) », « NC-2 (#811) », « PDF d'un avoir (#824) », « Copies figées des identités (#837) », « FE-2b-1 (#859) », « FE-2b-2 (#864) », « FE-2c-1 (#868) » (MC-1 à MC-12), « FE-2 : points tranchés sans solliciter Nelson ».
- **Exercice et découpage** : blocs « Date de clôture de l'exercice (#846) », « Découpage de l'écran Factures (#852) ».
- **FE-2c-1b, FE-2c-2 et correctif FE-2b Q2 A (MC-13 à MC-29, MQ-1 à MQ-4)** : choix par défaut, à confirmer ; MC-13 à MC-19 dans [l'historique](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-13-12-2026-qb-1-et-qf-4), MC-20 à MC-29 et MQ-1 à MQ-4 dans le corps de #876, #878 et #880 (résumé : [historique](HISTORIQUE-DECISIONS.md#lots-du-13-12-2026-soir--876-878-et-880))
- **Coût du circuit (13-12-2026, pistes 1 à 5)** : plafond de 60 Ko de la passation, moment de la passation du jour, passages confiés à Sonnet, portée du format court, contrôles du script `controle-avant-push.mjs`, mesure après une semaine : puce « Coût du circuit », [CLAUDE.md](../CLAUDE.md#mode-de-livraison).
- **Vitesse des tests (12-12-2026)** : un agent ne lance la suite complète en local que si un constat le demande ; même puce de [CLAUDE.md](../CLAUDE.md#mode-de-livraison).
- **Validation comptable par l'`expert-comptable`** (mise en œuvre) : [CLAUDE.md](../CLAUDE.md#validation-comptable-décision-de-nelson-du-06-12-2026).
- **Circuit des PR et sous-agents** (lecture du périmètre gelé, choix de l'auditeur, passage hebdomadaire) : [CLAUDE.md](../CLAUDE.md#circuit-dune-pr-et-sous-agents-de-projet-décision-de-nelson-du-31-10-2026).

## 5. Préalables à la mise en service et contrat d'une PR

Contrat d'une PR, critères de sortie, règles de migration et de fusion : [archive](PASSATION-ARCHIVE-2026-12-13.md#contrat-dune-pr-et-critères-de-sortie) et [CLAUDE.md](../CLAUDE.md#mode-de-livraison). Éléments sans objet tant qu'aucune donnée réelle n'existe : [archive](PASSATION-ARCHIVE-2026-12-13.md#sans-objet-tant-quaucune-donnée-réelle-ni-instance-nexiste).

### Préalables à la mise en service (règle 2)

Rien n'est en production ; seul Nelson décide de la mise en service, au vu des avis et de leurs réserves. Détail de chaque ligne : [archive](PASSATION-ARCHIVE-2026-12-13.md#préalables-à-la-mise-en-service-règle-2).

- **Déjà « validés pour mise en service » par Nelson, validation comptable des montants comprise** : le lot « main d'œuvre au catalogue » (24-10-2026, [historique](HISTORIQUE-DECISIONS.md#validation-du-24-10-2026-sur-la-main-dœuvre-au-catalogue)) et le lot « devis au temps passé » (26-10-2026, [historique](HISTORIQUE-DECISIONS.md#décisions-du-26-10-2026-sur-le-temps-passé-et-le-catalogue)) ; leur activation chez une société suit les autres préalables de cette liste.
- **Validés comptablement par Nelson le 26-11-2026** (« Tu as la validation comptable sur tout ce qui est en attente », [historique](HISTORIQUE-DECISIONS.md#validation-comptable-du-26-11-2026)), non validés pour mise en service : les lots de montants #393, #449, #453, #524, #530, #534, #357, #564, #568, #571, #573, #576, #592, #598, #658, #669, #675, #678 et #692 ; #550 validé comptablement le 16-11-2026. Les lots de montants postérieurs passent par l'avis de l'`expert-comptable`.
- **Avis de l'`expert-comptable`** (QC1 A du 06-12-2026 : un avis favorable sans réserve vaut validation comptable) : tous les avis rendus sont **« favorable sous réserves »** (#809 sur les questions du cabinet, #790, #810, #811, #821, #824, #829, #837, #846 sur le cadrage, #859, #864, #868, #876, #878, #880) ; **aucun lot n'est validé comptablement par avis**. Un avis « favorable sous réserves » ne vaut validation qu'une fois ses réserves levées par un nouvel avis.
- **Non-conformités qui bloquent la mise en service** ([#809](https://github.com/OrizonLab/iris/issues/809)) : **NC-1** (mention du cas de TVA à 0 % : traitée en partie par #859, **NC-1/2 levée en partie par #880** (mélange) ; reste la facture dont toutes les lignes à 0 % sont sans cas, jusqu'au refus de FE-2d actif à la mise en service ; **R-1 (NC-1) reste non conforme pour la mise en service**) ; **NC-3** (lieu et date des travaux d'un particulier : part de la date levée par #876, **reste ouverte pour le lieu, RF-3**). **RF-1 levée en entier** (RF-1a, avis sur #878) et **RB-2 levée** ; RF-2 b, RB-1 et V-7 levées (avis sur #876). **NC-2** levée (#811) ; **NC-A** levée (#824) ; AVO-2 levée (#868).
- **Réserves et points « à vérifier »** à lever par un nouvel avis : R-1 de #790 (remise acquise dès la facture, à écrire dans les CGV), V-2 (exercice décalé, QK-04), AV-1 et AV-2 (relecture des art. L441-9 du Code de commerce et 242 nonies A de l'annexe II du CGI), AVO-1 (total HT et TVA après réduction sur le PDF d'un avoir), AV-U, AV-4, R1 de #810, R4 de #811, R2 et R3 du premier avis sur #811, QN-4, RF-2 (hors b), RF-3 et RF-5 ; **RF-4 inchangée** (relecture humaine de Nelson, ci-dessous).
- **Relecture humaine** à faire avant la mise en service : texte officiel de la loi n° 2026-534 du 25-06-2026, art. 36 (LPF L102 B, délai de dix ans du journal des référentiels de facturation) ; articles L441-9, L441-10, L441-16 et D441-5 du Code de commerce.
- **RGPD** : durée de conservation des autres types du journal et de `auteurNom` et `auteurId` (cabinet juridique).
- **Instance pilote** : recette métier et sécurité, configuration vide réelle, sauvegarde **et restauration testées sur l'instance pilote** (la procédure #640 est seulement éprouvée en CI sur données de synthèse), supervision, validation du cabinet, autorisation explicite de Nelson ; permissions Microsoft 365 `Mail.Send` et `User.Read` à ajouter à l'inscription Entra ; pas de déploiement automatique.
- **Lots non validés comptablement** dont la validation reste à obtenir : #790, #810, #811, #821, #824, #829, #837, #859, #864, #868, #876, #878, #880 (liste complète des lots, avec leurs choix de montants : [archive](PASSATION-ARCHIVE-2026-12-13.md#préalables-à-la-mise-en-service-règle-2)).
