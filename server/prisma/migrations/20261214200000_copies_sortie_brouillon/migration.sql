-- Lot FE-2d-3c : variante stricte de M-10 (migration 20261213120000_lignes_unite_cas_tva_zero, l. 59 et 77) et du choix 8
-- de #837 (note N3 de l'audit des droits de #837 : « la variante stricte, un déclencheur à la sortie du brouillon, est à
-- reprendre avec FE-2d, quand les copies deviendront exigibles »). Option (a) du contrôle de cohérence du cadrage (B5) :
-- à la sortie du brouillon d'une facture (BROUILLON -> EMISE, seul chemin d'émission d'une facture par l'API ; une facture
-- insérée directement au statut émis, en SQL, n'est pas couverte, ses lignes étant insérées après elle : N2 de l'audit des
-- droits et N-7 de l'avis sur #899), les copies écrites par l'API doivent être égales à leur source du jour, sous le verrou
-- du paramétrage que l'émission tient déjà :
--   - copie du type de client, toujours faite depuis #837 ;
--   - par ligne, les quatre copies du cas de TVA à 0 % égales aux valeurs du cas, ou toutes nulles sans cas
--     (« toutes ou aucune, motif selon la catégorie », que le cas porte) ;
--   - par ligne, le code d'unité égal à celui de la correspondance de son unité (texte exact, M-4), nul sans unité ou sans
--     correspondance.
-- Un avoir, créé émis et qui recopie sa facture d'origine (nulle avant FE-2a-2 et FE-2b-1, règle 4), n'est pas concerné ;
-- aucune pièce existante non plus (aucune transition). Les copies des lignes sont écrites avant le passage à EMISE
-- (copierLignesALEmission), celle du type dans la même mise à jour que le statut. Le déclencheur est nommé pour passer après
-- les gardes existants de la table (ordre alphabétique de PostgreSQL ; B3 du contrôle du cadrage), dont
-- facture_identite_emetteur_emission et facture_temps_passe_figee. Message technique : l'API ne l'atteint pas.
CREATE FUNCTION exiger_copies_sortie_brouillon() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."statut" = 'BROUILLON' AND NEW."statut" = 'EMISE' AND NEW."type" = 'FACTURE' THEN
    IF NEW."clientTypeClient" IS NULL THEN
      RAISE EXCEPTION 'Une facture ne s’émet qu’avec la copie du type de client.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "FactureLigne" l
      LEFT JOIN "CasTvaZero" c ON c."id" = l."casTvaZeroId"
      WHERE l."factureId" = NEW."id" AND (
        l."tvaCategorie" IS DISTINCT FROM c."tvaCategorie" OR
        l."tvaMotifCode" IS DISTINCT FROM c."tvaMotifCode" OR
        l."tvaMotifTexte" IS DISTINCT FROM c."tvaMotifTexte" OR
        l."tvaMention" IS DISTINCT FROM c."tvaMention"
      )
    ) THEN
      RAISE EXCEPTION 'Une facture ne s’émet qu’avec les copies du cas de TVA à 0 %% de chaque ligne.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "FactureLigne" l
      LEFT JOIN "CorrespondanceUnite" u ON u."unite" = l."unite"
      WHERE l."factureId" = NEW."id" AND l."uniteCode" IS DISTINCT FROM u."uniteCode"
    ) THEN
      RAISE EXCEPTION 'Une facture ne s’émet qu’avec le code d’unité de la correspondance de chaque ligne.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER facture_verifie_copies_emission BEFORE UPDATE ON "Facture"
FOR EACH ROW EXECUTE FUNCTION exiger_copies_sortie_brouillon();
