import { useEffect, useState } from 'react';
import { apiFetch } from '../../api';
import { messageRefus } from '../../lib/appelServeur';
import { refreshModules } from '../../modules';

/**
 * Module Astreintes (lot J-2b), dans Administration → Modules : activé ou désactivé par le super administrateur (PUT /api/modules,
 * champ `astreintesActives`, journal MODULES). Désactivé à l'installation. Le tableau des astreintes se lit au planning : le module
 * suppose le Planning actif. Désactivé, il disparaît pour les autres comptes, sans rien supprimer.
 */
export function ModuleAstreintes() {
  const [actif, setActif] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    apiFetch('/modules')
      .then(async (res) => { const data = await res.json().catch(() => null); if (res.ok && data) setActif(data.astreintesActivesGlobal === true); else setErreur('Lecture du module Astreintes impossible.'); })
      .catch(() => setErreur('Lecture du module Astreintes impossible.'));
  }, []);

  const regler = async (valeur: boolean) => {
    if (enCours) return;
    setEnCours(true); setMessage(''); setErreur('');
    try {
      const res = await apiFetch('/modules', { method: 'PUT', body: JSON.stringify({ astreintesActives: valeur }) });
      if (!res.ok) { setErreur(await messageRefus(res, 'Réglage du module Astreintes impossible.')); return; }
      const data = await res.json().catch(() => null);
      setActif(data?.astreintesActivesGlobal === true);
      setMessage(valeur ? 'Module Astreintes activé : le tableau des astreintes apparaît au planning.' : 'Module Astreintes désactivé : rien n’est supprimé.');
      await refreshModules();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="card">
      <div className="p-4 rounded border bg-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="font-bold text-gray-800">Astreintes</div>
          <div className="text-sm text-muted mt-0.5">
            Tableau des astreintes au planning : roulement proposé par Iris, validé et publié par l’encadrement du planning. Ni relevé
            ni montant. Suppose le module Planning actif ; la relève se règle dans Administration → Calendrier.
          </div>
          {actif !== null && <div className="text-sm mt-2">
            État actuel :{' '}
            <strong className={actif ? 'text-green-700' : 'text-red-700'}>
              {actif ? 'Activé (visible par tous les comptes)' : 'Désactivé (visible du super administrateur uniquement)'}
            </strong>
          </div>}
        </div>
        <div className="flex gap-2 shrink-0">
          <button type="button" onClick={() => void regler(true)} disabled={actif !== false || enCours} className={`btn ${actif ? 'bg-white' : 'btn-primary'} disabled:opacity-40 disabled:cursor-not-allowed`}>Activer les astreintes</button>
          <button type="button" onClick={() => void regler(false)} disabled={actif !== true || enCours} className="btn bg-red-100 hover:bg-red-200 text-red-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed">Désactiver les astreintes</button>
        </div>
      </div>
      {message && <div role="status" className="mt-3 p-3 bg-blue-50 text-blue-800 rounded text-sm">{message}</div>}
      {erreur && <div role="alert" className="mt-3 p-3 bg-red-50 text-red-700 rounded text-sm">{erreur}</div>}
    </div>
  );
}
