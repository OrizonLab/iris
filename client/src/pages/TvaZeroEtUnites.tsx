import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import CasTvaZero from '../components/CasTvaZero';
import CodesUnite from '../components/CodesUnite';
import type { ListesOfficielles } from '../lib/reglagesTvaZero';

// Page « TVA à 0 % et unités » (lot FE-2b-2 ; cadrage, § 2.1), sous le menu « Facturation » : réglages de l'administration
// (route sous ROLES_ADMIN, comme /comptabilite ; toutes ses routes d'API sont sous requireAdmin). Les listes de la norme
// (GET /api/listes-officielles) alimentent les deux formulaires ; tant qu'elles ne sont pas lues, rien ne se saisit.
// Le contenu des cas et des codes se saisit à l'installation, sur avis du cabinet : aucune valeur n'est proposée par défaut.
export default function TvaZeroEtUnites() {
  const [listes, setListes] = useState<ListesOfficielles | null>(null);
  const [erreurListes, setErreurListes] = useState('');
  const requete = useRef(0);

  const chargerListes = async () => {
    const numero = ++requete.current;
    setErreurListes('');
    try {
      const res = await apiFetch('/listes-officielles');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Lecture des listes officielles impossible.');
      if (numero === requete.current) setListes(data as ListesOfficielles);
    } catch (e) {
      if (numero === requete.current) setErreurListes(e instanceof Error && e.message ? e.message : 'Lecture des listes officielles impossible.');
    }
  };
  useEffect(() => { void chargerListes(); return () => { requete.current += 1; }; }, []);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">TVA à 0 % et unités</h1>
        <p className="text-gray-500">Cas de TVA à 0 % proposés sur les lignes de facture et codes officiels des unités, copiés à l’émission.</p>
      </div>
      {erreurListes && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-red-700">{erreurListes} Les formulaires restent fermés tant que les listes officielles ne sont pas lues.</p>
          <button type="button" className="btn btn-secondary" onClick={() => void chargerListes()}><RefreshCw size={16} /> Actualiser</button>
        </div>
      )}
      <CasTvaZero listes={listes} />
      <CodesUnite listes={listes} />
    </div>
  );
}
