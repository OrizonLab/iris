-- Lot K-5a-2 : un devis converti en abonnement (contrat récurrent ABONNEMENT), décisions de Nelson du 24-12-2026
-- (issue #1033) : « Oui, comme les autres paires » (un chantier et un abonnement depuis le même devis) et « Oui, trois
-- avec un abonnement » (conséquence affichée : « Installation, maintenance et abonnement peuvent naître du même devis,
-- jamais deux du même type »). Lecture retenue : une affaire se convertit au plus trois fois quand l'une des conversions
-- est un abonnement, deux fois sinon, jamais deux fois dans le même type. Aucune reprise de données (règle 4).

-- Nouveau type de cible : l'abonnement (ContratRecurrent de type ABONNEMENT). CONTRAT reste le contrat de maintenance.
ALTER TABLE "DevisConversion" DROP CONSTRAINT "DevisConversion_cibleType_check";
ALTER TABLE "DevisConversion" ADD CONSTRAINT "DevisConversion_cibleType_check" CHECK ("cibleType" IN ('CHANTIER', 'INTERVENTION', 'CONTRAT', 'ABONNEMENT'));

-- Rang 1 à 3, toujours unique par dossier (index DevisConversion_dossierId_rang_key) ; le troisième rang n'est admis que
-- si l'affaire compte un abonnement, la conversion écrite ou une autre du même dossier. L'application contrôle cette
-- règle sous le verrou du devis (devis/conversion.ts) ; la base la garantit si deux écritures se croisaient malgré tout.
ALTER TABLE "DevisConversion" DROP CONSTRAINT "DevisConversion_rang_check";
ALTER TABLE "DevisConversion" ADD CONSTRAINT "DevisConversion_rang_check" CHECK ("rang" IN (1, 2, 3));

CREATE FUNCTION verifier_troisieme_conversion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  dossier TEXT;
BEGIN
  -- Contrôle du dossier après l'écriture (insertion, modification ou suppression), une fois toute l'instruction appliquée : un
  -- rang 3 n'y reste que si l'une de ses conversions est un abonnement, y compris quand l'abonnement est modifié ou supprimé.
  FOREACH dossier IN ARRAY ARRAY[CASE WHEN TG_OP <> 'INSERT' THEN OLD."dossierId" END, CASE WHEN TG_OP <> 'DELETE' THEN NEW."dossierId" END] LOOP
    IF dossier IS NOT NULL
      AND EXISTS (SELECT 1 FROM "DevisConversion" WHERE "dossierId" = dossier AND "rang" = 3)
      AND NOT EXISTS (SELECT 1 FROM "DevisConversion" WHERE "dossierId" = dossier AND "cibleType" = 'ABONNEMENT') THEN
      RAISE EXCEPTION 'Conversion de devis : une troisième conversion n''est admise que si l''affaire compte un abonnement.';
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

CREATE TRIGGER devis_conversion_troisieme_rang AFTER INSERT OR UPDATE OR DELETE ON "DevisConversion"
FOR EACH ROW EXECUTE FUNCTION verifier_troisieme_conversion();
