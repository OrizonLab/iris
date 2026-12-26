import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import type { ContratRecurrent } from '../lib/contratsRecurrents';
import { locationsDuFinanceur } from '../lib/financeurs';

// ---------------------------------------------------------------------------
// Location financée d'une facture hors affaire au financeur (lot K-6d-2 ; serveur de K-6d-1, réserve R-1055-1 de l'avis de
// l'expert-comptable sur #1055, point 1). Les locations du financeur se lisent dans le registre des contrats récurrents
// (GET /api/contrats-recurrents ; mêmes comptes que les factures, N-F de #1056), filtrées par la fiche client du financeur.
// Un compte sans accès au registre (403) ne voit pas le choix ; le serveur reste la source des refus (location d'un autre
// financeur, annulée, origine autre que hors affaire).
// ---------------------------------------------------------------------------
export function useLocationsDuFinanceur(clientId: string) {
  const [locations, setLocations] = useState<ContratRecurrent[] | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    setLocations(null);
    setErreur('');
    if (!clientId) return undefined;
    let actif = true;
    (async () => {
      try {
        const reponse = await apiFetch('/contrats-recurrents');
        const data = await reponse.json().catch(() => null);
        if (!actif) return;
        if (!reponse.ok) {
          setLocations([]);
          if (reponse.status !== 403) setErreur(data?.error || 'Lecture des locations financées impossible.');
          return;
        }
        setLocations(locationsDuFinanceur(Array.isArray(data) ? data as ContratRecurrent[] : [], clientId));
      } catch {
        if (actif) { setLocations([]); setErreur('Lecture des locations financées impossible.'); }
      }
    })();
    return () => { actif = false; };
  }, [clientId]);
  return { locations, erreur };
}
