-- #729 (décision de Nelson du 30-11-2026, 18:29:01 UTC : « Suppression d’un commercial : A desactivé le compte a la
-- place ») : les primes mensuelles d'un commercial entrent dans le calcul de sa prime ; supprimer le compte les effaçait
-- en cascade. La clé passe en RESTRICT, comme les autres données tracées : la base refuse la suppression d'un compte qui
-- en porte, même hors de l'API ou dans une course avec le décompte de DELETE /api/users/:id. Aucune reprise de données.
ALTER TABLE "PrimeMensuelleCommercial" DROP CONSTRAINT "PrimeMensuelleCommercial_commercialId_fkey";
ALTER TABLE "PrimeMensuelleCommercial" ADD CONSTRAINT "PrimeMensuelleCommercial_commercialId_fkey"
  FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
