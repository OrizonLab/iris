# Tests du backend Iris

Ce guide donne une ligne par fichier de tests (allégé le 19-12-2026 sous 60 Ko, piste 1 « Passation courte » de [`CLAUDE.md`](../../CLAUDE.md#mode-de-livraison), lot choisi par Nelson le 19-12-2026). Le détail de chaque fichier tel qu'il était écrit jusqu'au 19-12-2026 (lots, cadrages, témoins, mutants) est conservé mot pour mot dans l'[archive du guide](README-ARCHIVE-2026-12-19.md) ; un fichier de tests ajouté ou étendu ensuite reçoit ici une ligne courte, son détail allant dans la PR qui l'ajoute, puis dans l'historique par la passation du jour.

Deux niveaux, lancés ensemble par `npm test` :

| Fichier | Ce qu'il vérifie | Base de données |
|---|---|---|
| `validation.test.mjs` | Règles de saisie et calculs purs appelés directement : `booleenStrict`, heures au quart d'heure, coût de ligne de main-d'œuvre au centime (lot AB), validateurs d'identité fiscale et de numérotation (FE-1a, FE-1b), clients, pays codés, copies à l'émission ; garde d'Express par HTTP. | non |
| `securite.test.mjs` | Empreinte des clés API et comparaison à temps constant, par appel direct des fonctions. | non |
| `serveur.test.mjs` | Délais de connexion du serveur HTTP sur une vraie connexion TCP, et refus au démarrage d'une `MICROSOFT_GRAPH_URL` refusée (code 1, sans écoute, sans recopier la valeur, #411). | non |
| `api.test.mjs` | Requêtes HTTP réelles sur l'application montée en mémoire : assistante technique (AT-2a, AT-2b, AT-3), factures, règlements, journaux en ajout seul et horodatés par la base (#304, #582), comptes, TVA, accès de secours, gardes SQL ; refus nommés sans écriture. | **oui** |
| `aides/verrous.mjs` | Aide commune des tests de verrou : échéance de 30 s, arbre de blocage d'une transaction (`pg_blocking_pids`), attente bornée, publication du pid de la transaction tenante ; sans suffixe `.test.mjs`, elle n'est pas lancée seule. | sans objet (aide) |
| `aides/base-modele.mjs` | Aide des fichiers à base propre : la base jetable est copiée (`CREATE DATABASE … TEMPLATE`) d'une base modèle migrée une fois, sous verrou consultatif ; `supprimerModeles` nettoie les modèles ; elle n'est pas lancée seule. | sans objet (aide) |
| `aides/empreinte-base.mjs` | Aide : empreinte complète d'une base (données, migrations, déclencheurs, fonctions, contraintes, index, séquences, droits) et comparaison partie par partie, partagée par `restauration-sauvegarde.test.mjs` et `base-modele.test.mjs`. | sans objet (aide) |
| `aides/options-cycle-de-vie.mjs` | Aide du lot K-3a-1 : complète un corps de création de contrat récurrent par les options exigées depuis le lot (préavis, durée de reconduction égale à l'engagement avec une reconduction tacite, régime « non » hors particulier et association), valeurs de banc et non valeurs proposées par Iris ; elle n'est pas lancée seule. | sans objet (aide) |
| `base-modele.test.mjs` | Aide de la base modèle (mesure 3) : copie équivalente à une base migrée, copies isolées, verrou, concurrence, échec de construction, reprise après arrêt brutal, noms de bases et suppression des modèles ; bases propres au fichier. | **oui** |
| `assistante-technique-avoirs.test.mjs` | Lot AT-4 : avoirs de l'assistante technique, montants recalculés en décimal exact (avoirs partiels et totaux, plafonds, numérotation, reste dû), droits, envoi, repère `GET /api/factures/deja-facturee`, PDF (NC-A) ; HTTP réel sur base jetable propre au fichier. | **oui** |
| `rentabilite-assistantes-migration.test.mjs` | Migration `20261107120000_rentabilite_assistantes_techniques` (AT-2b) : réglage à `false` sur base existante et neuve, colonne booléenne `NOT NULL` qui refuse `NULL` ; bases jetables créées par le test. | **oui** |
| `facture-cree-par-type-migration.test.mjs` | Migration `20261109120000_facture_cree_par_type` (AT-3) : colonne `creeParType` nulle sans reprise, déclencheur `facture_cree_par_type_fige` qui fige le type posé (23514) ; bases jetables créées par le test. | **oui** |
| `statut-facture-avoirs.test.mjs` | Lot « Statut d'une facture couverte par des avoirs » : facture « réglée » ou « émise » selon ses avoirs, montants en décimal exact, journal, PDF, refus de règlement et d'annulation, gardes en base au COMMIT ; HTTP réel sur base propre au fichier. | **oui** |
| `avoir-partiel-decimal.test.mjs` | Lot #522 : cumuls et plafonds des avoirs partiels en décimal exact, séries de petits avoirs jusqu'aux plafonds par taux et total, refus d'un centime de trop, cas théoriques écrits en SQL ; HTTP réel sur base propre au fichier. | **oui** |
| `detail-avoirs-reglements.test.mjs` | Lot « Détail des avoirs comme règlements » : `GET /api/factures/:id/reglements` (parts, avoirs, solde) et PDF avec mention et bloc « Règlements et avoirs », ordre, droits, envoi Microsoft 365 simulé, insensible à minuit ; base propre au fichier. | **oui** |
| `reglee-par-avoirs-migration.test.mjs` | Migration `20261110090000_reglee_par_avoirs` : une facture soldée par un avoir partiel n'est pas reprise (empreinte de la base identique), puis toute écriture directe est refusée au COMMIT, sauf celle qui la passe « réglée » ; l'application la laisse « émise » ; base jetable propre au test. | **oui** |
| `avoir-non-nul.test.mjs` | Lot « Pas d'avoir à 0,00 € » : avoir partiel ou d'annulation arrondi à 0,00 € refusé par l'API et au COMMIT en base, limites de l'arrondi, annulation d'une facture à 0,00 € refusée, droits et ordre des refus ; HTTP réel sur base propre au fichier. | **oui** |
| `facture-zero-temps-passe.test.mjs` | Lot #529 : une facture émise à 0,00 € ne bloque pas la facture au temps passé ; montants en décimal exact, index `Facture_temps_passe_unique`, concurrence, droits, plafond exact ; HTTP réel sur base propre au fichier. | **oui** |
| `avoir-non-nul-migration.test.mjs` | Migration `20261110120000_avoir_non_nul` : avoirs et factures à 0,00 € déjà présents ne sont pas repris (empreinte identique), la garde se déclenche à la prochaine écriture, au COMMIT ; base jetable créée par le test. | **oui** |
| `coherence-pieces-emises.test.mjs` | Lot AC : cohérence en base des factures et avoirs émis (#243), fonction `verifier_coherence_piece` et déclencheur différé ; voies de l'API admises, refus au COMMIT par règle (signes, totaux, lignes, écritures), montants en décimal exact ; base propre au fichier. | **oui** |
| `coherence-pieces-emises-migration.test.mjs` | Migration `20261125120000_coherence_pieces_emises` (lot AC) : pièces antérieures incohérentes non reprises, déclencheur différé posé, refus à la prochaine écriture, comportement de l'application sur cette base ; base jetable créée par le test. | **oui** |
| `sommes-exactes-pieces.test.mjs` | Lot AF (#684) : sommes exactes des montants d'une pièce, `sommeMontants`, `totauxPiece`, `totauxDevis`, `montantsDesEcritures` et voisines, appelées directement, attendus recalculés en BigInt, cas théorique et réaliste. | non |
| `sommes-exactes-pieces-coherence.test.mjs` | Lot AF (#684) : cas théorique écrit en base (une grosse ligne puis 20 000 petites), totaux exacts admis au COMMIT, mêmes montants en flottants refusés par la cohérence (lot AC), plafond TTC à 9 999 999 999,99 € ; base propre. | **oui** |
| `avoir-cle-envoi.test.mjs` | Lot X : clé d'envoi `cleEnvoi` de `POST /api/factures/:id/avoirs` (#247), rejeu 201 puis 200, envois simultanés, 409 et 400 aux messages exacts, droits, clé figée en base ; HTTP réel sur base propre au fichier. | **oui** |
| `avoir-cle-envoi-migration.test.mjs` | Migration `20261123120000_avoir_cle_envoi` (lot X, #247) : colonne `cleEnvoi` nulle sans reprise, index unique, contrainte et déclencheur `facture_cle_envoi_figee` (23514) ; bases jetables créées par le test. | **oui** |
| `avoir-date-facture-origine.test.mjs` | Correctif NC-A : PDF d'un avoir partiel ou total avec la ligne « Facture d'origine : <numéro> du <JJ-MM-AAAA> », date de la facture d'origine, horloge figée, hors affaire et facture d'échéance ; HTTP réel sur base propre. | **oui** (base propre) |
| `acompte-defaut-migration.test.mjs` | Migration `20261117120000_acompte_defaut_40` : taux d'acompte par défaut à 40 sur nouvelle installation, valeur gardée sur installation existante, sans reprise ; base jetable distincte créée par le test. | **oui** |
| `journal-saisie-ajout-seul-migration.test.mjs` | Migration `20261117140000_journal_saisie_ajout_seul` (lot #304) : journal des saisies passé en ajout seul, lignes existantes identiques, `UPDATE`, `DELETE` et `TRUNCATE` refusés au message exact, clé de l'auteur ; base jetable distincte. | **oui** |
| `journal-saisie-horodatage-migration.test.mjs` | Migration `20261119140000_journal_saisie_horodate` (lot #582) : horodatage posé par la base par déclencheur, écritures existantes inchangées, fonction lue par `pg_trigger.tgfoid` (schéma `public`, `plpgsql`, corps exact, #629) ; base jetable distincte. | **oui** |
| `journaux-comptables-horodatage-migration.test.mjs` | Migration `20261119220000_journaux_comptables_horodates` (lot #615) : journaux des comptes et des règles comptables horodatés par la base, écritures existantes inchangées, gardes d'ajout seul conservées ; base jetable distincte. | **oui** |
| `restauration-sauvegarde.test.mjs` | Lot #618 : procédure « Restauration d'une sauvegarde » de `deploy_guide.md` jouée commande par commande (`pg_dump`, `dropdb`, `createdb`, `psql`), tables, déclencheurs et huit journaux identiques après restauration ; bases jetables distinctes. | **oui** |
| `chantier-saisie-montants.test.mjs` | Saisie des heures vendues et des budgets du chantier par `PATCH /api/chantiers/:id` (#393) : formes admises relues exactement en base, formes refusées en 400 sans écriture ; HTTP réel sur base propre au fichier. | **oui** |
| `taux-horaire-et-cloture.test.mjs` | Taux horaire d'un intervenant (`POST /api/intervenants`, `PUT /api/intervenants/:id`) : formes admises relues exactement, formes refusées en 400 sans écriture, droits ; montants en décimal exact (#443, #289) ; base propre au fichier. | **oui** |
| `devis-acompte-saisie.test.mjs` | Lots devis et acompte : taux d'acompte de `POST` et `PATCH /api/devis` et `/api/v1/devis`, formes admises et refusées (400 sans écriture), taux par défaut, droits ; montants en décimal exact (#252, #394) ; base propre au fichier. | **oui** |
| `chantier-annule-termine.test.mjs` | Correctif #285 et chantier terminé : encaissement d'une affaire annulée refusé (409) et contrainte `Chantier_annule_non_encaisse` (lot AG-a), annulation d'un devis dont le chantier est encaissé refusée (409), statut de la fiche ; HTTP réel sur base propre au fichier. | **oui** |
| `journal-cloture-chantier.test.mjs` | Lot AG-b (#451) : clôture et réouverture d'un chantier (`PATCH /api/chantiers/:id/statut`) inscrites au journal de la fiche, contenu exact de l'entrée, comptes admis, seules les tables prévues écrites ; base propre au fichier. | **oui** |
| `journal-annulation-chantier.test.mjs` | Lot AG-c (#451) : annulation d'une affaire par son devis (`POST /api/devis/:id/annulation`) inscrite au journal de la fiche chantier, contenu exact de l'entrée, comptes admis, tables écrites ; HTTP réel sur base propre. | **oui** |
| `journal-clients.test.mjs` | Lot « Journal des clients » : désactivation et réactivation d'une fiche client (`DELETE` et `PUT /api/clients/:id`) inscrites au journal des saisies, horodatage par la base, refus sans écriture, clé d'intégration ; base propre au fichier. | **oui** |
| `journal-clients-migration.test.mjs` | Migration `20261205120000_journal_clients` : aucune reprise (empreinte de la base identique), contraintes à cinq parents validées, aucune clé étrangère vers la fiche, gardes du journal en place ; base jetable propre au test. | **oui** (base propre) |
| `clients-selecteur.test.mjs` | Lot « Sélecteur de clients commun » (#139) : `GET /api/clients?vue=selecteur` rend `{ id, raisonSociale }` seulement, mêmes clients et même ordre que la réponse complète, recherche, limite de 200, filtre `actif` ; HTTP réel sur base propre. | **oui** |
| `journal-devis.test.mjs` | Lot « Journal du cycle de vie d'un devis » : chaque changement effectif de statut inscrit au journal des saisies (parent `devisId`), au nom du compte, horodaté par la base, refus sans écriture, clé `devis:write` ; base propre au fichier. | **oui** (base propre) |
| `journal-devis-migration.test.mjs` | Migration `20261216060000_journal_devis` : aucune reprise, contraintes à six parents validées, index `devisId`, aucune clé étrangère vers le devis, gardes du journal en place ; base propre au test. | **oui** (base propre) |
| `contrats-recurrents.test.mjs` | Lot (k), K-1a-1 : registre des contrats récurrents (`/api/contrats-recurrents`), droits de l'administration et de l'assistante technique, 401 et 403 sans écriture, création, journal, champs invalides ; depuis K-3a-1, les options du cycle de vie dans les réponses et les variantes de création ; HTTP réel sur base propre au fichier. | **oui** |
| `contrats-recurrents-augmentation.test.mjs` | Lot (k), K-4a : taux d'augmentation annuelle des abonnements, paramètre (bornes, droits, journal), copie à la création, maintenance sans taux, `PATCH …/:id/taux-augmentation` (ordre des refus, journal, après une facture d'échéance, concurrence), contraintes ; base propre. | **oui** (base propre) |
| `contrats-recurrents-augmentation-migration.test.mjs` | Migration `20261221120000_taux_augmentation_abonnements` sur une base qui porte déjà des contrats récurrents : abonnements actif, terminé et annulé à 0 %, maintenances sans taux, aucune autre colonne réécrite, déclencheur `contrat_recurrent_fige` réactivé, paramètre de la société à 0 ; base jetable créée et supprimée par le test (`TEST_DATABASE_URL` sert de connexion administrative). | **oui** |
| `contrats-recurrents-augmentation-calcul.test.mjs` | Lot (k), K-4b : calcul pur des augmentations annuelles sur `dist` (centime le plus proche, demi au-dessus, décimal exact ; première année augmentable ; exclusions et leur ordre ; prix de la période plafonné ; tirages contre un témoin). | non |
| `contrats-recurrents-augmentation-pose.test.mjs` | Lot (k), K-4b : pose par la tâche et à la création d'une facture d'échéance (lignes, journal, auteur), échéancier et aperçu sans écriture, alertes, liste `GET …/augmentations` (états, droits), rétroactivité, concurrence ; base propre. | **oui** (base propre) |
| `contrats-recurrents-lignes.test.mjs` | Lot (k), K-1a-2 : lignes de prix des contrats récurrents, droits, copie du catalogue, ajout et clôture d'une ligne, concurrence sous verrou, prix annuel et mensuel relus exactement, contraintes en base ; base propre. | **oui** (base propre) |
| `contrats-recurrents-echeancier-calcul.test.mjs` | Lot (k), K-1a-4 : calcul pur de l'échéancier prévisionnel des contrats récurrents, importé de `dist` : remise de paiement d'avance, prorata, régularisation, plafond de 1 200 périodes, comparé à une règle réécrite sur 600 contrats, dont un sur trois résilié (lot K-3a-2a : borne à la date d'effet). | non |
| `contrats-recurrents-echeancier.test.mjs` | Lot (k), K-1a-4 : `GET /api/contrats-recurrents/:id/echeancier`, droits, réponse à horloge figée, plafond de 1 200 périodes en 422, clôture refusée tant qu'il reste un jour à facturer ; HTTP réel sur base propre. | **oui** (base propre) |
| `contrats-recurrents-remises.test.mjs` | Correctif des montants des contrats récurrents : remises (`GET /api/contrats-recurrents/remises`), réglages, prix de période, copie figée, quatre chiffres de la fiche, échéancier avec remise, contraintes ; refus sans écriture ; base propre. | **oui** (base propre) |
| `contrats-recurrents-facture-echeance.test.mjs` | Lot (k), K-1b-1 : facture d'une échéance de contrat récurrent, montants en décimal exact (échéancier, aperçu, brouillon), copies figées, régularisation, concordance V-1, double facturation, avoir total puis refacturation ; base propre. | **oui** (base propre) |
| `contrats-recurrents-facture-echeance-brouillon.test.mjs` | K-1b-1 : mentions du brouillon d'une facture d'échéance (`PATCH /api/factures/:id/brouillon`), période, dates, avertissements, journal, option pour les débits, droits, verrou de la ligne ; HTTP réel sur base propre. | **oui** (base propre) |
| `contrats-recurrents-facture-echeance-registre.test.mjs` | K-1b-1 : gardes du registre une fois un contrat facturé, par l'API et en SQL direct (ligne, clôture, annulation, échéance facturée immuable, cohérence différée, gardes de montant, FE-2b-1) ; base propre. | **oui** (base propre) |
| `contrats-recurrents-facture-echeance-calcul.test.mjs` | K-1b-1 : fonctions pures de `dist` (`facturationCalcul`, `echeancier`) : concordance V-1 en centimes entiers, derniers jours facturés, période en partie facturée (CR-S3), désignation, mention de régularisation. | non |
| `contrats-recurrents-facture-echeance-tracabilite.test.mjs` | Lot (k), K-1b-3 : traçabilité d'une facture d'échéance (`GET /api/factures/:id/tracabilite`) : `contratRecurrent` et `echeancesFacturees`, avoirs, mêmes clés pour l'administration et l'assistante technique, droits ; base propre. | **oui** (base propre) |
| `contrats-recurrents-suites-crs1.test.mjs` | Lot CR-S1 : quantité non entière refusée sur une ligne à prix mensuel d'un contrat de maintenance, mentions du brouillon bornées par la période, option pour les débits « OUI », mention de régularisation par défaut ; base propre. | **oui** (base propre) |
| `contrats-recurrents-abandon-brouillon.test.mjs` | Lot CR-S2 : abandon d'un brouillon de facture d'échéance, statut `ABANDONNEE` sans numéro, échéances libérées, trace au journal `ABANDON_BROUILLON`, refacturation sans trou, garde `Facture_abandon_check` ; base propre. | **oui** (base propre) |
| `contrats-recurrents-facture-complementaire.test.mjs` | Lot CR-S3 : facture complémentaire d'une ligne ajoutée dans une période déjà facturée, statut « Complément à facturer », aperçu au centime en décimal exact, numérotation, concurrence, refus sans écriture ; base propre. | **oui** (base propre) |
| `contrats-recurrents-facturation-automatique.test.mjs` | Lot (k), K-2a : facturation automatique des contrats récurrents (réglage booléen journalisé, passage automatique du jour et manuel, factures créées et émises par Iris au nom du compte système, montants de l'aperçu, périodes d'avant l'activation ou déjà facturées, refus sans numéro, état et alertes, droits, gardes en base, concurrence, purge) ; depuis K-2b, `repriseAutomatique` des périodes dues sans facture et texte de l'alerte des factures non transmises ; depuis K-2c, calendrier de la société (réglage `joursOuvres` et `joursFeries` journalisé, passage d'un jour non ouvré consigné ou refusé, période facturée le jour ouvré suivant), période refusée pour un signal du brouillon, client désactivé, gardes en base et purge à dix ans des passages ; base propre. | **oui** (base propre) |
| `contrats-recurrents-cycle-de-vie.test.mjs` | Lot (k), K-3a-1 : options du cycle de vie d'un contrat récurrent (préavis de résiliation, durée de chaque reconduction, régime consommateur ou non-professionnel) : création (chaque refus, bornes suivant les paramètres de l'engagement, régime selon les six types de client, 404 du client d'abord), chaque compte admis et refusé, clé d'intégration, modification journalisée et 409 inchangé, contrat d'avant le lot, copies figées, gel par une facture d'échéance (API et SQL direct, levé par l'abandon), contraintes de la base ; base propre. | **oui** (base propre) |
| `contrats-recurrents-resiliation.test.mjs` | Lot (k), K-3a-2a : résiliation d'un contrat récurrent (`POST …/:id/resiliation` et `…/resiliation/annulation`) : chaque compte admis et refusé, clé d'intégration, clés en trop ignorées, chaque refus et son ordre, préavis de date à date depuis la réception (dernier jour du mois, année bissextile), rétractation (tout client, avertissement L221-3, effet entre la veille du début et la réception, la veille seule si elle est reçue avant), défaut d'information réservé au consommateur, avertissements, journaux RESILIATION et ANNULATION_RESILIATION ; borne de la facturation au centime (période raccourcie, aperçu, facture, facturation automatique : état et passage), date d'effet qui coupe une période d'un abonnement remisé refusée (taux ou prix de période saisi), périodes facturées au-delà listées sans écart de concordance (périmètre de l'assistante technique), brouillon au-delà non émis, prix gelé et taux d'augmentation figé, options figées, ligne après l'effet refusée, clôture d'un contrat résilié (à partir de l'effet, période au-delà la plus ancienne citée), annulation sous horloge figée ; CHECK (rétractation comprise) et déclencheurs en SQL direct ; base propre. | **oui** (base propre) |
| `contrats-recurrents-resiliation-calcul.test.mjs` | Lot (k), K-3a-2a : fonctions pures de `dist` : `finFacturationContrat`, bornes des lignes et de l'échéancier à la date d'effet (montants au centime contre un témoin exact), exemption de la concordance au-delà de l'effet, `dateEffetAuPlusTot` (de date à date, dernier jour du mois, année bissextile), `periodeRemiseeCoupee` (bloc civil de la périodicité, taux ou prix de période saisi), raison RESILIATION des augmentations et son rang, textes. | non |
| `factures-transmissions.test.mjs` | Lot K-2d : transmission d'une facture ou d'un avoir émis notée hors d'Iris (`GET` et `POST /api/factures/:id/transmissions`, `POST …/transmissions/:transmissionId/annulation`) : droits (401 sans session ou par clé, 403 hors administration et assistante technique, 404 hors du périmètre du poste), canaux et date bornée au fuseau de la société, avertissements « B2B France » et « Entité publique » confirmés par leur texte exact, annulation motivée et concurrente, liste « à transmettre » de la facturation automatique, gardes en base (ajout seul, seule annulation, horodatages imposés, vidage refusé), échéance à dix ans, gel et purge ; lot K-2e : raison obligatoire d'un avertissement confirmé (3 à 500 caractères en points de code après retrait des espaces, sans caractère de contrôle ; raison non texte ou de plus de 2 000 caractères refusée avant la transaction ; confirmation exacte contrôlée avant la raison ; raison ignorée sans avertissement ; exposée en saisie, lecture et annulation ; droits inchangés), gardes en base de la raison (avertissement sans raison refusé à l'ajout, contrainte des bornes, raison inchangeable à l'annulation, transmissions d'avant le lot annulables) ; base propre. | **oui** (base propre) |
| `calendrier-societe-calcul.test.mjs` | Lot K-2c : fonctions pures de `dist` (`commun/calendrier`) : dimanche de Pâques (table et calcul indépendant de 1583 à 4099), jours fériés mobiles et fixes, jour ouvré suivant, lecture et refus du réglage, codes identiques à la migration, au schéma et à l'écran ; sans base. | non |
| `chantier-annule-non-encaisse-migration.test.mjs` | Migration `20261126120000_chantier_annule_non_encaisse` (lot AG-a, #451) : contrainte `Chantier_annule_non_encaisse` posée sans reprise, refus en SQL direct au nom exact (23514) ; deux bases jetables créées par le test. | **oui** |
| `clients-drapeaux-transaction.test.mjs` | Lot #306 : drapeaux des sites et du contact principal d'un client retirés et écrits dans une seule transaction sous verrou du client, un seul porteur sous écritures simultanées, barrière par `pg_stat_activity` ; HTTP réel sur base propre. | **oui** |
| `comptes-partage-booleens.test.mjs` | Lot #587, droits : drapeaux de `PATCH /api/users/:id/actif`, `acces-finance`, `est-commercial` et `PATCH /api/planning/share` lus en booléen strict, refus en 400 sans écriture, ordre des contrôles ; base propre au fichier. | **oui** |
| `chantiers-booleens.test.mjs` | Lot #587, montants : encaissement d'un chantier, barème réduit de la fiche et suivi administratif d'un commercial lus en booléen strict, refus en 400 sans écriture, ordre des refus ; HTTP réel sur base propre au fichier. | **oui** |
| `catalogue-booleens.test.mjs` | Lots #587 et #602, catalogue : `stockSuivi` d'un article et `actif` des trois familles lus en booléen strict, en session et par clé `catalogue:write`, refus en 400 sans écriture ; HTTP réel sur base propre au fichier. | **oui** |
| `saisies-decimales.test.mjs` | Lot U (fin de #394) : saisies décimales du catalogue (prix de vente et d'achat, stock, TVA) lues par `nombreDecimalNonNegatif`, formes admises relues exactement, formes refusées en 400 sans écriture ; base propre. | **oui** |
| `heures-quart-heure.test.mjs` | Lot W : heures d'un chantier au quart d'heure (`POST /api/heures`, `PATCH /api/heures/:id`), formes admises relues exactement, refus en 400 sans écriture, journal, coût de main-d'œuvre ; montants en décimal exact ; base propre. | **oui** |
| `heures-intervention-quart-heure.test.mjs` | Lot Z : heures d'une intervention au quart d'heure, zéro admis avec motif, par `POST` et `PATCH /api/interventions/:id/couts/heures`, formes refusées en 400 sans écriture ; montants en décimal exact ; base propre. | **oui** |
| `arrondi-main-oeuvre.test.mjs` | Lot AB : coût de la main-d'œuvre arrondi au centime ligne par ligne partout, jeu du cadrage à 140,00 €, coût horaire moyen, marges, rentabilité ; montants en décimal exact, lectures écartées commentées ; base propre. | **oui** |
| `envoi-rapport-chantier.test.mjs` | Envoi du rapport de chantier par la messagerie (`GET` et `POST /api/chantiers/:id/envois`, lot 6a-4e) : proposition, journal, droits, verrou ; requêtes HTTP réelles sur base propre au fichier. Verrous stabilisés par `aides/verrous.mjs` (#505, #758). | **oui** |
| `compte-rendu-pdf.test.mjs` | PDF du compte rendu d'intervention (`GET /api/interventions/:id/document.pdf`, lot 6a-4a) : contenu, fuseau de la société, signatures, absence de montants, droits par type de compte, identité incomplète (409) ; requêtes HTTP réelles sur base propre au fichier. | **oui** |
| `contrat-pdf.test.mjs` | PDF du contrat de maintenance (`GET /api/contrats-maintenance/:id/document.pdf`, lot 6a-4b) : contenu, visites, aucun montant, états du contrat, droits (administration et assistante technique, AT-2a), 404, 409 ; requêtes HTTP réelles sur base propre au fichier. | **oui** |
| `rapport-chantier-pdf.test.mjs` | PDF du rapport de chantier remis au client (`GET /api/chantiers/:id/document.pdf`, lot 6a-4c) : contenu, dates au fuseau de la société, ni montant ni heures, chantier annulé, interventions et comptes rendus, droits ; requêtes HTTP réelles sur base propre au fichier. | **oui** |
| `envoi-compte-rendu-contrat.test.mjs` | Envoi du compte rendu d'intervention et du contrat de maintenance par la messagerie (`POST …/envois`, lot 6a-4d) : proposition, journal en ajout seul, droits, ordre des contrôles, verrous (#505, #758) ; requêtes HTTP réelles sur base propre au fichier. | **oui** |
| `production-pdf.test.mjs` | Production commune des PDF (lot 6b-1a) : en-têtes, refus et leur ordre, droits et périmètre des cinq routes PDF (AT-3), pièces émises figées (octet pour octet hors `CreationDate` et `/ID`), PDF reproductible, en-tête des avoirs (NC-A) ; requêtes HTTP réelles sur base propre au fichier. | **oui** |
| `contrat-motif-migration.test.mjs` | Migration `20261007120000_contrat_journal_motif_obligatoire` : historique du journal des contrats conservé, et opérations sans motif ou à motif blanc refusées (23514) ; base jetable créée et supprimée par le test (`TEST_DATABASE_URL` sert de connexion administrative). | **oui** |
| `date-demande-migration.test.mjs` | Migration `20261007130000_intervention_date_demande` : date de demande historique laissée vide, renseignable une seule fois, rattachement au contrat d'un autre client refusé (23514) ; base jetable créée et supprimée par le test. | **oui** |
| `facture-ecritures-migration.test.mjs` | Migration `20261007140000_facture_ecritures_figees` : refusée (P3018) sur une base qui porte déjà une pièce numérotée, sans reconstruction ; pièce et statut intacts ; base jetable créée et supprimée par le test. | **oui** |
| `envoi-microsoft-365.test.mjs` | Envoi des documents par Microsoft 365 (lot 6b-1b) : cinq routes `POST …/envois` contre un Graph simulé (`MICROSOFT_GRAPH_URL`), journal, refus, échecs de Graph, jeton jamais gardé, mode réglé par le super administrateur (#411) ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `marge-contrat.test.mjs` | Marge d'un contrat de maintenance (`GET /api/contrats-maintenance/:id/marge`) : prix à l'heure figé à la saisie, calcul décimal exact, droits (administration seule), masquage du prix figé, isolation de la lecture (#551) ; requêtes HTTP réelles sur base propre au fichier. | **oui** |
| `matrice-droits-entrees.test.mjs` | Matrice de non-régression des droits, entrées (lot D1a-1) : réponse (code et message) de chaque route pour chaque type de compte, comparée à la référence `matrice-droits/entrees.txt` ; écritures sans effet (empreinte de la base), plage du planning datée du jeu (#700) ; base propre au fichier. | **oui** |
| `matrice-droits-cles.test.mjs` | Matrice de non-régression des droits, clés d'intégration (lot D1a-2) : chaque route `/api/v1` jouée par clé de chaque scope, clé absente, inconnue, révoquée ou expirée, comparée à `matrice-droits/cles.txt` ; aucune écriture ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `matrice-droits-donnees.test.mjs` | Matrice de non-régression des droits, données visibles (lot D1a-3) : éléments, clés, statut des montants masqués et permissions visibles par type de compte et par clé, selon les réglages de rentabilité (AT-2b) ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `matrice-droits-individuels.test.mjs` | Matrice de non-régression des droits individuels sans gain d'effet (lot D1a-4) : pour chaque type de compte et droit individuel, comparaison au caractère près de ce que le droit ajoute aux refus, éléments et montants ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `matrice-droits-ecritures-actions.test.mjs` | Matrice de non-régression des droits, écritures réelles des actions (lot D1a-5a) : actions sans corps et routes `validation-avant-droit` jouées par les 16 comptes dans et hors périmètre, réponse et tables écrites comparées à la référence, actions des comptes ajoutées par #587 ; base propre au fichier. | **oui** |
| `matrice-droits-ecritures-modifications.test.mjs` | Matrice de non-régression des droits, écritures réelles des créations et modifications (lot D1a-5b) : routes jouées avec un corps valide par chaque compte admis, dans et hors périmètre, champs ignorés en silence prouvés par l'empreinte ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `matrice-droits-journaux.test.mjs` | Matrice de non-régression des droits, journaux (lot D1a-5c) : chaque couple route et corps qui écrit un journal est rejoué, entrées de journal nouvelles comparées à la référence, avec les écritures qui journalisent sans y avoir été vues (#587) ; base propre au fichier. | **oui** |
| `matrice-droits-factures.test.mjs` | Matrice de non-régression des droits, factures, avoirs et règlements (lot D1a-5d-1) : routes jouées par l'administration et par les comptes refusés, avec les ouvertures de l'assistante technique (AT-3, AT-4) ; empreinte de la base ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `matrice-droits-montants.test.mjs` | Matrice de non-régression des droits, montants des écritures de session et réglages (lot D1a-5d-2) : état de chaque montant de la réponse (présent, null, absent) selon le compte et les contextes de rentabilité (AT-2b) ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `matrice-droits-cles-montants.test.mjs` | Matrice de non-régression des droits, écritures des clés d'intégration et leurs montants (lot D1a-5d-3) : 14 écritures et 4 actions de `/api/v1` jouées par clé de scope, avec et sans `finances:read`, montants masqués relevés ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `matrice-droits-directeur.test.mjs` | Lot « Directeur aligné sur l'administration » : dans chaque référence versionnée `matrice-droits/*.txt`, la colonne DIR est celle d'AD, sauf une liste fermée de lignes exactes dont chacune est vérifiée par sa transformation ; lecture de références, sans base. | non |
| `matrice-droits-assistante-technique.test.mjs` | Lot « Assistante technique » (AT-1, AT-2a) : dans chaque référence versionnée `matrice-droits/*.txt`, la colonne AT suit une règle fermée par route (lignes de CT, d'AD ou d'AC, montants réduits, refus nommés) ; lecture de références, sans base. | non |
| `perimetre-sans-porteur.test.mjs` | Lot AA, N1 de #668 : sans session ni clé, `perimetreChantiers` et `perimetreChantiersAnnulesCompris` rendent un filtre fermé (`{ id: { in: [] } }`), prouvé aussi par une petite application Express sur base propre au fichier ; formes inchangées pour les types de compte. | **oui** |
| `droits-sans-porteur.test.mjs` | Lot AE, #672 : sans porteur (ni session ni clé), les six gardes de type de compte répondent 401 au corps identique à `requireAuth`, verdict inchangé pour les onze types ; `voitMontantsChantier` et `saisieSelonDroits` testées ; partie sans base et partie sur base propre au fichier. | **oui** |
| `perimetre-curatives.test.mjs` | Lot « Périmètre des curatives » (#167) : une curative sans chantier ni contrat créée par un conducteur entre dans le périmètre SAV de son responsable ; liste, fiche et file « à planifier » par compte de la hiérarchie ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `intervention-affaire-annulee.test.mjs` | Lot « Intervention d'une affaire annulée » : interventions d'une affaire annulée par l'annulation du devis ; passages d'état refusés (409), annulation et suppression permises, compte rendu, heures et achats refusés, visibilité par compte ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `identite-fiscale-societe.test.mjs` | Lot FE-1a, identité fiscale de la société : migration `20261205170000_identite_fiscale_societe` (colonnes facultatives, contraintes nommées) et `PUT /api/company` (SIREN, SIRET, IBAN, BIC, TVA), refus 400 sans écriture ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `prefixes-numerotation.test.mjs` | Lot FE-1b, préfixes et numérotation des factures et des avoirs : migration `20261205210000_prefixes_numerotation` (contraintes nommées atteintes en SQL) et normalisation et refus par `PUT /api/company` ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `exercice-comptable-calcul.test.mjs` | Lot « Date de clôture de l'exercice » : fonctions pures importées de `dist`, « aujourd'hui » en argument : clôture suivante, durée de douze mois, fin février, liste des exercices, statut, contrôle de la saisie et messages de refus ; sans base. | non |
| `exercice-comptable.test.mjs` | Lot « Date de clôture de l'exercice » : migration `20261212180000_exercice_comptable` (contraintes nommées), `GET /api/company/exercices`, `PUT` et `DELETE` réservés au super administrateur, refus sans écriture, journal ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `journal-conservation-exercice.test.mjs` | Lot « Conservation du journal des référentiels de facturation depuis la clôture » (E6) : migrations `20261217140000_journal_conservation_exercice` et `20261217200000_journal_conservation_date_plus_tardive`, fonctions SQL de clôture et d'échéance de dix ans, purge ; base propre au fichier. | **oui** |
| `conservation-journaux.test.mjs` | Lot B des durées de conservation : migration `20261218170000_conservation_journaux` (réglage de 1 à 5 ans, 5 par défaut), fonctions de classement STABLE, déclencheurs d'ajout seul, classement des journaux sous trois fuseaux, purge des échus ; depuis K-2c, gardes en base et purge à dix ans des passages de la facturation automatique (dont le fuseau de la Martinique) ; depuis K-2d, classement et purge des transmissions notées hors d'Iris (dix ans depuis la saisie ou l'annulation) ; base propre au fichier. | **oui** (base propre) |
| `conservation-gel-litige.test.mjs` | Lot C-b des durées de conservation : migration `20261219200000_conservation_gel_litige` (table `GelConservation`, gardes), résolution du client gelé pour chaque table et chaque lien d'une chaîne d'interventions, refus des déclencheurs et purge pendant un gel, levée puis purge, routes `gels-conservation` (droits de chaque type de compte, clé d'intégration, refus, concurrence, journal réservé au super administrateur). | Base propre |
| `conservation-interventions.test.mjs` | Lot C-a des durées de conservation : migration `20261219140000_conservation_interventions` (durée supplémentaire de 0 à 10 ans), un test par lien des pièces rattachées à une chaîne d'interventions (RB-1), comptes rendus signés (cas de l'avis, durée supplémentaire), chaîne close, gardes et cascade de la signature, purge, route `conservation-comptes-rendus`, texte du PDF ; base propre. | **oui** (base propre) |
| `conservation-trace-gel.test.mjs` | Lot de la trace du gel (QN-964-1, décision du 21-12-2026) : migration `20261221090000_conservation_trace_gel` (fonction `trace_gel_echue`), refus du déclencheur du journal des paramètres et des droits pour une entrée `GEL_CONSERVATION` non échue ou d'un client gelé, purge (durée réglée, fuseau, levée puis purge), autres types inchangés. | Base propre |
| `etat-periodes-a-cheval.test.mjs` | Lot 6, état des périodes à cheval sur la clôture (#930) : fonctions pures puis `GET /api/company/exercices/etat-periodes-a-cheval.csv`, sélection au jour près, avoirs, refus 400 et 409, droits par rôle et par clé, aucune écriture ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `archive-catalogue.test.mjs` | Lot « Archive datée du catalogue » : migration `20261217160000_archive_catalogue`, archive prise avant la première écriture suivant une clôture passée, fuseaux de la société, contenu au format 1, figement, prises simultanées ; base propre au fichier. | **oui** |
| `couleurs-interface.test.mjs` | Lot « Couleurs paramétrables de l'interface » : migration `20261218090000_couleurs_interface`, trois réglages de la société, format et contraste WCAG d'au moins 4,5:1 contrôlés par `PUT /api/company` ; base propre au fichier, copie du modèle migré. | **oui** (base propre) |
| `identite-fiscale-clients.test.mjs` | Lot FE-1c, identité fiscale des clients et des sites : migration `20261205220000_identite_fiscale_clients` (contraintes nommées, transposition d'une base plus ancienne), type de client, SIREN, SIRET, adresse de facturation électronique ; base propre au fichier. | **oui** |
| `pays-codes.test.mjs` | Lot FE-2a-1, pays codés de la société et des sites (#801) : migration `20261206090000_pays_codes` appliquée en deux temps, retrait des colonnes `pays`, `PUT /api/company`, pays du site de facturation ; requêtes HTTP réelles, base propre au fichier. | **oui** |
| `copies-identite-emission.test.mjs` | Lot FE-2a-2, copies figées des identités de l'émetteur et du client à l'émission d'une facture et d'un avoir : migration `20261212130000_copies_identite_emission` en deux temps, pièces d'avant le lot, copies inchangées ; base propre au fichier. | **oui** |
| `reglages-tva-zero-unites.test.mjs` | Lot FE-2b-1, réglages de l'unité et des cas de TVA à 0 % : listes vides à l'installation, cas versionnés et journalisés, correspondance des unités, refus 400 sans écriture sur catégorie, code VATEX et motif ; requêtes HTTP réelles, base propre au fichier. | **oui** (base propre) |
| `lignes-unite-cas-tva-zero.test.mjs` | Lot FE-2b-1, unité et cas de TVA à 0 % sur les lignes de facture : saisie au brouillon, `PATCH /api/factures/:id/lignes/:ligneId`, refus, droits, copies figées à l'émission ; requêtes HTTP réelles, base propre au fichier ; un test sans base. | **oui** (base propre ; un test sans base) |
| `lignes-tva-zero-sans-cas.test.mjs` | Lot FE-2d-1 : refus d'émettre (409, sans numéro) une facture dont une ligne à 0 % est sans cas de TVA à 0 %, pour toutes les origines, puis émission après correction aux mêmes montants ; base propre au fichier ; un test sans base. | **oui** (base propre ; un test sans base) |
| `montants-fe2b-invariance.test.mjs` | Lot FE-2b-1, invariance des montants : factures et avoirs aux attendus écrits en dur, identiques sans puis avec unité et cas de TVA à 0 %, calcul décimal exact, refus d'une ligne à 0 % sans cas (FE-2d-1) ; requêtes HTTP réelles, base propre au fichier. | **oui** (base propre) |
| `pdf-mention-tva-zero.test.mjs` | Lot FE-2b-1, PDF des cas de TVA à 0 % : mention imprimée une fois sous « TVA 0 % sur … », absence sans ligne à 0 %, avoirs, pièce mêlée, cas modifié après l'émission sans effet ; base propre au fichier ; cinq tests sans base. | **oui** (base propre ; cinq tests sans base) |
| `listes-facturation-electronique.test.mjs` | Lot FE-2b-1, listes officielles de la facturation électronique gardées dans le code : 2 162 codes d'unité UN/ECE, 88 codes VATEX, catégories et paires, en-tête du fichier généré, script de génération versionné ; module importé de `dist`, sans base. | non |
| `en-tete-facture.test.mjs` | Lot FE-2c-1, en-tête de la facture : contraintes en base, préremplissage de la période et de la date depuis l'intervention ou le chantier, `PATCH /api/factures/:id/brouillon`, huit colonnes figées à l'émission ; requêtes HTTP réelles, base propre au fichier. | **oui** (base propre) |
| `mentions-legales-indemnite.test.mjs` | Lot FE-2c-1, mentions légales : cinq textes obligatoires, indemnité, versions journalisées (création, publication, activation), droits, indemnité d'une version publiée immuable, rendue à l'émission ; requêtes HTTP réelles, base propre au fichier. | **oui** (base propre) |
| `montants-fe2c-invariance.test.mjs` | Lot FE-2c-1 et FE-2c-1b, invariance des montants : factures aux natures mêlées émises sans puis avec en-tête et catégorie, écritures 706 et 707, avoirs total et partiel, témoin en décimal exact ; requêtes HTTP réelles, base propre au fichier. | **oui** (base propre) |
| `date-prestation-particulier.test.mjs` | Lot FE-2c-1b : refus d'émettre (409, sans numéro) la facture d'un particulier sans date de la prestation, selon l'origine ; professionnel non concerné, droits, avoirs sans refus ; requêtes HTTP réelles, base propre au fichier. | **oui** (base propre) |
| `impression-reference-indemnite.test.mjs` | Lot FE-2c-1b, impression au PDF de la référence du bon de commande et de l'indemnité forfaitaire : professionnel et particulier, copie du type nulle, avoirs, version figée ; texte extrait du PDF ; requêtes HTTP réelles, base propre au fichier. | **oui** (base propre) |
| `identite-fe2d2.test.mjs` | Lot FE-2d-2, identité : États membres de l'UE, libellés des types de client, SIREN exigé, `signalTypePays` sur 249 pays, refus de l'émission au changement de préfixe en cours d'année (409) ; base propre au fichier ; quatre tests sans base. | **oui** (base propre ; quatre tests sans base) |
| `lieu-travaux-ql1.test.mjs` | Lot QL-1, lieu des travaux d'un particulier hors affaire et en échéance : `decisionLieu`, `signalLieuTravaux`, rappel sur le seul brouillon, absent de la pièce émise et du PDF ; requêtes HTTP réelles, base propre au fichier ; trois tests sans base. | **oui** (base propre ; trois tests sans base) |
| `site-renseigne-apres.test.mjs` | Lot QL-2, site renseigné après coup : `POST /api/interventions/:id/site` sur une intervention terminée sans site, états admis, droits par type de compte, 400, 404 et 409, verrous ; requêtes HTTP réelles, base propre au fichier. | **oui** (base propre) |
| `pdf-factures-avoirs.test.mjs` | Lot « PDF des factures et des avoirs » : fonctions pures d'impression (réduction, colonnes, unité, TVA, SIREN, catégorie), PDF par HTTP, totaux des avoirs (exemples E1 à E5), périmètre de l'assistante technique, lecture sans écriture (RI-1, RI-2) ; base propre `banc('pdfav')`. | **oui** (base propre) |
| `modele-canonique-fe2d3a.test.mjs` | Lot FE-2d-3a, modèle canonique EN16931 et signal non bloquant des données obligatoires d'un brouillon : `modeleCanonique`, `donneesObligatoiresManquantes`, textes et cas BT ; base propre au fichier ; vingt et un tests sans base. | **oui** (base propre ; vingt et un tests sans base) |
| `controle-fe2d3b.test.mjs` | Lot FE-2d-3b, contrôle de la facture électronique avant le numéro : BR-CO-17 avec tolérance de 0,01 €, BR-O-11 et BR-O-12, RI-1 sous le réglage, avoirs tolérés ; fonctions du serveur compilé et HTTP, base propre au fichier ; huit tests sans base. | **oui** (base propre ; huit tests sans base) |
| `fe2d3c-pret-a-facturer.test.mjs` | Lot FE-2d-3c, « Prêt à facturer » : signal aligné sur le contrôle avant le numéro, variante stricte sous le réglage, textes, SIRET de la société ; fonctions du serveur compilé et HTTP, base propre au fichier ; six tests sans base. | **oui** (base propre ; six tests sans base) |
| `fe2d3c-ri1k.test.mjs` | Lot FE-2d-3c, RI-1/K : refus avant le numéro d'une facture avec une ligne K sans numéro de TVA du client, quel que soit le type de client, ligne AE, avoir toléré ; fonctions compilées et HTTP, base propre au fichier ; quatre tests sans base. | **oui** (base propre ; quatre tests sans base) |
| `ri2c-categorie-refus.test.mjs` | Lot RI-2/C : refus avant le numéro de toute facture sans catégorie d'opération (BT-23), sans réglage, quel que soit le client, ordre avec RI-1, signal sur brouillon ; fonctions compilées et HTTP, base propre au fichier ; sept tests sans base. | **oui** (base propre ; sept tests sans base) |
| `trust-proxy.test.mjs` | Correctif « sécurité de la connexion » (#261, #589) : `TRUST_PROXY` hors forme refuse le démarrage du serveur compilé ; derrière deux proxys simulés, blocage de l'accès de secours après cinq essais malgré une adresse forgée ; journaux `[SECOURS]` ; sans base. | non |
| `sso-identifiant.test.mjs` | Correctif « sécurité de la connexion » (#264) : connexion Microsoft contre des jetons RS256 de test (`fetch` remplacé), liaison `oid` et `tid` journalisée, refus 401 génériques sans écriture ni identifiants dans la trace ; requêtes HTTP réelles sur base propre au fichier. | **oui** |
| `secours-essais.test.mjs` | Lot #563 : compteur des essais de l'accès de secours purgé et borné, `tropDEssaisSecours` appelée directement sous deux horloges simulées (#614) ; blocage au sixième essai, fenêtre de 15 minutes depuis le premier essai, purge au fil des essais ; sans base. | non |
| `cles-microsoft.test.mjs` | Lot #589 : clés de signature Microsoft relues au plus une fois par minute, `verifyMicrosoftIdentity` appelée directement, Microsoft et horloge simulés, cache d'une heure, une seule lecture pour des jetons forgés, recul de l'horloge (#607, #612) ; sans base. | non |
| `secours-trace.test.mjs` | Lot #589 : trace `[SECOURS]` des essais bloqués limitée, application chargée avec l'accès de secours actif et une base injoignable (`TRUST_PROXY=1`), `console.*` capté, deux horloges simulées (#614), une seule ligne « Trop de tentatives » ; sans base. | non |
| `environnement.test.mjs` | Contrôle de configuration : chaque variable d'environnement lue par le code est documentée dans un modèle `.env.example` et dans `docs/CONFIGURATION-ENVIRONNEMENT.md` ; lecture des sources, sans base. | non |
| `messages-erreur-serveur.test.mjs` | Lot 5, #414 : lecture des sources du serveur par l'analyseur de TypeScript ; aucun littéral « Error … », chaque réponse 500 (toute réponse depuis #739) envoie un message fixé par le code, en français, sans le texte d'une exception ; témoin de l'analyseur ; sans base. | non |

## Pourquoi pas de test qui relit le code source

Une version précédente de ces tests lisait `index.ts` en texte et vérifiait par expression
régulière que telle route y était écrite. Ces tests passaient au vert sur une branche qui
**ne compilait pas** : ils ne prouvaient que la présence de caractères dans un fichier.

Un test doit exécuter le code : appeler la fonction, ou envoyer la requête et lire la
réponse. C'est la règle ici.

Seule exception : `environnement.test.mjs`, qui met en œuvre la consigne de Nelson du
20-10-2026 (choix par défaut, à confirmer). Il ne prétend rien prouver du comportement : la
propriété qu'il vérifie porte sur le texte lui-même, à savoir que chaque variable
d'environnement que le code lit figure dans un modèle et dans la documentation de
configuration. Son premier test est un témoin du relevé : il éprouve chaque motif sur un
échantillon, puis vérifie que les variables connues (Microsoft 365, secret JWT, base…) sont
trouvées dans chaque groupe ; un motif cassé fait donc échouer le test au lieu de laisser les
autres passer à vide. Le relevé ne voit que les formes écrites en toutes lettres : une lecture
par un nom calculé (`process.env[nom]`) lui échappe, et un accès indirect est refusé : alias
(`const env = process.env`, typé ou converti par `as`), `const { env } = process`,
`process['env']`. Le relevé lit aussi les commentaires et les chaînes : une lecture citée en
exemple y compte comme une vraie lecture. Pour qu'elle ne compte pas, la citer sous une autre
forme, par exemple « la variable X de process.env ».

`messages-erreur-serveur.test.mjs` (lot 5, #414 ; amendement T1 du contrôle de cohérence : « test structurel : aucun
littéral 'Error ou "Error dans server/src, et aucun renvoi de error.message sur un 500 ») relève de la même exception : la
propriété qu'il vérifie porte sur le texte lui-même, à savoir qu'aucun message anglais n'est écrit dans le code du serveur
et qu'aucune réponse 500 n'envoie un texte que le code ne fixe pas. Il lit les sources par l'analyseur syntaxique de
TypeScript, et non par expressions régulières, si bien qu'une chaîne, un commentaire ou une expression conditionnelle n'y
sont pas confondus ; son premier test est un témoin de l'analyseur, éprouvé sur les formes d'avant le lot et sur celles du
lot. Le comportement, lui, est prouvé par requête HTTP dans `api.test.mjs` (bloc du lot 5 : 404 au message exact, échecs
imprévus de `PUT /api/company` et de `PUT /api/parametres/remuneration` sans le détail de l'exception).

Côté client, `client/tests/identite.test.ts` (lot P0) relève de la même exception : il vérifie
que ni le nom de l'ancienne société, avec O ou Ø et quelle que soit la casse, ni les trois bleus
de son ancienne marque ne sont écrits dans le code livré (hors deux migrations déjà appliquées),
propriété du texte lui-même ; l'affichage du nom de l'application est prouvé par l'E2E
`identite-application`.

## Lancer les tests

```bash
npm test          # tout ; les tests HTTP sont ignorés s'il n'y a pas de base de test
```

`npm test` compile d'abord (`tsc`) puis exécute `tests/run.mjs`, qui découvre les fichiers
`*.test.mjs` de ce dossier et les passe à `node --test`.
Ce lanceur ignore ses arguments : `node tests/run.mjs <fichier>` joue tout le dossier
(437 s en médiane en CI, mesure citée dans `CLAUDE.md`). Pour quelques fichiers, lancer `node --test tests/<fichier>.test.mjs`
(après `npm run build` si le code a changé), avec `TEST_DATABASE_URL`.

Ce petit lanceur remplace un glob `node --test "tests/**/*.test.mjs"` : les globs ne sont
développés qu'à partir de Node 21, alors que la production et la CI tournent sous Node 20
(cf. les Dockerfile) — la commande y échouait sur « Could not find ». Lister les fichiers à
la main dans `package.json` marcherait aussi, mais rouvrirait le piège que ces tests
existent pour fermer : un test ajouté et jamais exécuté faute d'avoir été inscrit quelque
part. La découverte est donc automatique.

Node 20.11 au moins : deux tests du jour de la société figent l'horloge du processus avec
`mock.timers` (`Date`), que Node ne simule qu'à partir de cette version. La CI installe la
dernière version 20.

Les tests HTTP ont besoin d'une base PostgreSQL **jetable** (ils écrivent et suppriment des
données). Ne pointez jamais `TEST_DATABASE_URL` vers une base de production.

```bash
# Une base de test avec Docker
docker run --rm -d --name iris_test_db -e POSTGRES_PASSWORD=test -e POSTGRES_USER=iris \
  -e POSTGRES_DB=iris_test -p 5433:5432 postgres:16-alpine

export TEST_DATABASE_URL="postgresql://iris:test@localhost:5433/iris_test?schema=public"
npm test
docker stop iris_test_db
```

Rôle PostgreSQL de `TEST_DATABASE_URL`. Les tests de migration et les fichiers de tests propres
à un lot créent leurs bases à côté de la sienne : le rôle doit avoir le droit `CREATEDB`. Les
matrices des écritures réelles (lot D1a-5 : `matrice-droits-ecritures-*.test.mjs` pour 5a et 5b,
`matrice-droits-journaux.test.mjs` pour 5c, `matrice-droits-factures.test.mjs` pour 5d-1,
`matrice-droits-montants.test.mjs` pour 5d-2 et `matrice-droits-cles-montants.test.mjs` pour 5d-3) remettent en
plus leur base à l'état de référence entre deux cas en posant `session_replication_role`
(`SET LOCAL`, dans la seule transaction de la remise), que PostgreSQL réserve au
super-utilisateur : le rôle doit donc être super-utilisateur, ou, depuis PostgreSQL 15, avoir
reçu d'un super-utilisateur `GRANT SET ON PARAMETER session_replication_role TO <rôle>`. Le
rôle de la base Docker ci-dessus l'est (`POSTGRES_USER` est super-utilisateur dans l'image
officielle), comme celui de la CI (`.github/scripts/postgresql-runner.sh` crée le rôle `iris`
en `SUPERUSER`). Avec un rôle qui ne le peut pas, ces fichiers échouent dès leur préparation,
avec un message qui dit ce qu'il faut et pourquoi : ils ne s'annoncent pas ignorés, un `SKIP`
serait confondu avec une réussite. Le dernier test d'`avoir-partiel-decimal.test.mjs` (lot #522)
pose aussi `session_replication_role` (`SET LOCAL`, le temps d'écrire sa fixture théorique de
6 501 avoirs) et demande le même droit ; sans lui, ce test échoue sur le refus de PostgreSQL
(« permission denied to set parameter »), sans s'annoncer ignoré.

Outils clients PostgreSQL. Avec `TEST_DATABASE_URL`, `npm test` lance aussi `restauration-sauvegarde.test.mjs`
(lot #618), qui exécute les commandes de la procédure de restauration de `deploy_guide.md`. Il exige un PostgreSQL
local (`localhost`, `127.0.0.1` ou `[::1]` : il crée et supprime des bases à côté de celle de `TEST_DATABASE_URL`),
`pg_dump`, `psql`, `createdb` et `dropdb` dans le `PATH`, de version majeure au moins égale à celle du serveur (16
avec la base Docker ci-dessus : ces outils s'installent alors sur le poste, hors du conteneur), et `grep`. Son jeu
d'essai s'écrit en mode réplica : son rôle doit aussi pouvoir poser `session_replication_role`, comme ci-dessus.
S'il manque un prérequis, le fichier échoue avec un message qui le nomme, sans s'annoncer ignoré.

Bases propres à un fichier (mesure 3, décision de Nelson du 12-12-2026,
[historique](../../docs/HISTORIQUE-DECISIONS.md#décision-du-12-12-2026-sur-la-vitesse-des-tests)).

- Les fichiers qui ne mettent pas à l'épreuve une migration créent leur base par `creerBaseMigree`
  (`aides/base-modele.mjs`) : une copie (`CREATE DATABASE … TEMPLATE`) d'un modèle
  `<base de TEST_DATABASE_URL>_modele_<empreinte>` (en CI, `iris_test_modele_<empreinte>`), migré une fois par
  `prisma migrate deploy` et fermé aux connexions. La copie est une base migrée, équivalente à celle que produit
  `prisma migrate deploy` (`base-modele.test.mjs`) : les lignes du tableau qui disent « migrée puis supprimée »
  restent exactes.
- L'empreinte (12 caractères hexadécimaux) porte sur les dossiers de `prisma/migrations` et leurs `migration.sql`,
  l'aide elle-même, la version du CLI Prisma et celle du serveur PostgreSQL : un modèle n'est jamais réutilisé pour
  un autre état.
- Construction et copie se font sous le verrou consultatif `pg_advisory_lock(1230129491, hashtext('<modèle>'))`, pris
  sur la base `postgres`. La classe 1230129491 (« IRIS » en ASCII) donne une clé à deux entiers, distincte de celle de
  Prisma (un entier). Le modèle se construit sous le nom `<modèle>_construction_<8 caractères hexadécimaux>`, puis
  est renommé : le nom définitif n'est jamais connectable.
- Le nom de la base de `TEST_DATABASE_URL` s'écrit en `[a-z0-9_]` et tient en **21 octets au plus**, pour que le nom
  de construction tienne dans les 63 octets de PostgreSQL, qui tronquerait sans erreur. Au-delà, ces fichiers
  échouent avec un message qui le dit, sans s'annoncer ignorés. `iris_test` (CI) convient.
- Le modèle reste entre deux séries, ce qui fait le gain. `supprimerModeles` le supprime, avec les bases de
  construction de cette base restées d'un arrêt brutal, chacune sous le verrou de son modèle, et ne touche à aucune
  autre base. Depuis `server/`, `TEST_DATABASE_URL` posée :

```bash
node --input-type=module -e "import { supprimerModeles } from './tests/aides/base-modele.mjs'; const base = new URL(process.env.TEST_DATABASE_URL); const maintenance = new URL(base); maintenance.pathname = '/postgres'; console.log(await supprimerModeles(maintenance.toString(), decodeURIComponent(base.pathname.slice(1))));"
```

- Restent migrées par le fichier lui-même : les fichiers `*-migration.test.mjs`, `pays-codes.test.mjs`,
  `copies-identite-emission.test.mjs` (migration en deux temps de FE-2a-2, #837), la seconde base
  des quatre fichiers mixtes (`envoi-microsoft-365`, `envoi-compte-rendu-contrat`, `envoi-rapport-chantier`,
  `identite-fiscale-clients`) et `restauration-sauvegarde.test.mjs`. En CI, `prisma migrate deploy` sur `iris_test`
  puis le contrôle de dérive prouvent toujours qu'une base vide se migre en entier.

Sans `TEST_DATABASE_URL`, `api.test.mjs` s'annonce ignoré au lieu d'échouer : la suite
reste utilisable sur un poste sans Docker, sans faire croire à une couverture qui n'existe
pas.
