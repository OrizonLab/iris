import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { CAS_LISTE_INDISPONIBLE } from '../lib/lignesEtTva';

// Cas de TVA à 0 % actifs, pour le choix sur une ligne de brouillon (lot FE-2b-2 ; cadrage, § 2.2 et § 2.3) : lus avec les
// droits de la facture (GET /api/cas-tva-zero/actifs, requireGestionFactures). Liste vide : aucun choix ne s'affiche. Lecture
// impossible (refus, échec réseau, réponse illisible) : un message et « Actualiser la liste des cas », sans bloquer le
// brouillon (MB-10). `lue` dit qu'une lecture a réussi (FE-2d-1 : une liste lue vide n'est pas une liste illisible ni pas
// encore lue). `actif` faux (pièce qui n'est pas un brouillon) : rien n'est lu, le panneau n'affiche que les copies.
export type CasActif = { id: string; libelle: string; tvaCategorie: string; tvaMotifCode: string | null; tvaMotifTexte: string | null; tvaMention: string };

export function useCasActifs(actif = true) {
  const [cas, setCas] = useState<CasActif[]>([]);
  const [erreur, setErreur] = useState('');
  const [lue, setLue] = useState(false);
  const requete = useRef(0);

  const charger = useCallback(async () => {
    const numero = ++requete.current;
    setErreur('');
    setLue(false);
    try {
      const res = await apiFetch('/cas-tva-zero/actifs');
      const data = await res.json();
      if (!res.ok || !Array.isArray(data)) throw new Error();
      if (numero === requete.current) { setCas(data as CasActif[]); setLue(true); }
    } catch {
      if (numero === requete.current) { setCas([]); setErreur(CAS_LISTE_INDISPONIBLE); }
    }
  }, []);

  useEffect(() => {
    if (actif) void charger();
    return () => { requete.current += 1; };
  }, [actif, charger]);

  return { cas, erreur, lue, actualiser: () => void charger() };
}
