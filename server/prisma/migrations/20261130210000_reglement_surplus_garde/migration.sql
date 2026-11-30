-- #156, point 2 (décision de Nelson du 30-11-2026, 18:29:01 UTC : « Surplus d’un reglement, A ») : la règle du surplus,
-- confirmée, est garantie aussi par la base. Un surplus (part au-delà du reste dû, qui devient un trop-perçu) ne va sur une
-- facture que si les autres factures du même règlement sont entièrement couvertes : au COMMIT, un règlement ne peut pas
-- laisser à la fois une facture au reste dû négatif et une autre au reste dû positif. Même règle que l'API
-- (reglements/routes.ts), qui refuse d'abord avec son propre message ; la garde ne change aucun cas admis par l'API : à la
-- validation, le reste dû inclut les parts du règlement, comme le reste après part de l'API, et les factures sont
-- verrouillées. Les déclencheurs restent AFTER INSERT : une contre-passation ultérieure ne rejoue pas la règle. Aucune
-- reprise de données (règle 4).
CREATE OR REPLACE FUNCTION verifier_total_affectations_reglement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE reglement_id TEXT; montant_attendu NUMERIC; total_affecte NUMERIC;
BEGIN
  -- Deux branches distinctes : PL/pgSQL résout chaque champ de NEW, même dans un CASE.
  IF TG_TABLE_NAME = 'Reglement' THEN
    reglement_id := NEW."id";
  ELSE
    reglement_id := NEW."reglementId";
  END IF;
  SELECT "montant" INTO montant_attendu FROM "Reglement" WHERE "id" = reglement_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM("montant"), 0) INTO total_affecte FROM "AffectationReglement" WHERE "reglementId" = reglement_id;
  IF total_affecte <> montant_attendu THEN
    RAISE EXCEPTION 'Règlement % : ses affectations totalisent % au lieu de %.', reglement_id, total_affecte, montant_attendu;
  END IF;
  IF EXISTS (SELECT 1 FROM "AffectationReglement" p WHERE p."reglementId" = reglement_id AND reste_du_facture(p."factureId") < 0)
     AND EXISTS (SELECT 1 FROM "AffectationReglement" p WHERE p."reglementId" = reglement_id AND reste_du_facture(p."factureId") > 0) THEN
    RAISE EXCEPTION 'Règlement % : un surplus ne va sur une facture que si les autres factures du règlement sont entièrement couvertes.', reglement_id;
  END IF;
  RETURN NULL;
END $$;
