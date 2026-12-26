-- Refus de la clôture d'une location financée sans site de livraison.
-- Réponse de Nelson du 26-12-2026 (13:28:01 UTC) à la carte « Location clôturée sans adresse : que faire, puisque l'émission
-- sera bloquée ? » : « Refuser la clôture sans adresse » ; réserve R-1066-1 de l'avis de l'expert-comptable sur #1066. Une
-- location clôturée ne se modifie plus : sans site, les factures de son matériel en livraison de biens seraient refusées sans
-- remède (contrainte Facture_livraison_location_site_check, migration 20261226120000_emission_livraison_sans_site).
-- L'API refuse la clôture (src/domaines/contratsRecurrents/routes.ts, PATCH /api/contrats-recurrents/:id/statut) ; ce
-- déclencheur en est la garde en base : une location financée ne passe à TERMINE (ni n'est créée TERMINE) que si elle porte un
-- site de livraison. Transition seulement : l'annulation n'est pas visée, et aucune donnée réelle n'existe (règle 4).
CREATE OR REPLACE FUNCTION "garder_cloture_location_site"() RETURNS trigger AS $$
BEGIN
  IF NEW."type" = 'LOCATION' AND NEW."statut" = 'TERMINE' AND NEW."siteLivraisonId" IS NULL
    AND (TG_OP = 'INSERT' OR OLD."statut" IS DISTINCT FROM 'TERMINE') THEN
    RAISE EXCEPTION 'Location financée : elle ne se clôture qu''avec son site de livraison.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER contrat_recurrent_cloture_location_site BEFORE INSERT OR UPDATE OF "statut" ON "ContratRecurrent"
  FOR EACH ROW EXECUTE FUNCTION "garder_cloture_location_site"();
