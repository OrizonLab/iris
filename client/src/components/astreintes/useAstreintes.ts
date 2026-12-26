import { useEffect, useState } from 'react';
import { apiFetch } from '../../api';
import type { Astreinte } from '../../lib/astreintes';

/**
 * Astreintes qui chevauchent les jours [debut, fin] (AAAA-MM-JJ), lues par GET /api/astreintes (lot J-2) quand le module est
 * actif pour le compte. Le technicien n'en reçoit que ses astreintes publiées (filtre du serveur). Une plage absente, inversée ou
 * refusée (plus de 92 jours, module désactivé) rend une liste vide ; `version` relit la plage après une écriture.
 */
export function useAstreintes(debut: string | null, fin: string | null, actif: boolean, version = 0): { astreintes: Astreinte[]; lues: boolean } {
  const cle = actif && debut && fin && fin >= debut ? `${debut}|${fin}|${version}` : '';
  const [donnees, setDonnees] = useState<{ cle: string; astreintes: Astreinte[] } | null>(null);
  useEffect(() => {
    if (!cle) return;
    let vivant = true;
    apiFetch(`/astreintes?start=${debut}&end=${fin}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (vivant) setDonnees({ cle, astreintes: res.ok && Array.isArray(data) ? data : [] });
      })
      .catch(() => { if (vivant) setDonnees({ cle, astreintes: [] }); });
    return () => { vivant = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle]);
  return { astreintes: donnees?.cle === cle ? donnees.astreintes : [], lues: !cle || donnees?.cle === cle };
}
