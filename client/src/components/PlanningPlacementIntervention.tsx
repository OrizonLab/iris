import { useState } from 'react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import type { Intervenant } from '../planningUtils';
import { planningDayToIso } from '../lib/contractPlanningDate';
import { type ContractQueueItem, dateDue } from '../lib/fileAPlanifier';
import { heurePlacementProposee, type Horaires } from '../lib/horaires';
import { mentionAstreinte } from '../lib/astreintes';
import { useAstreintes } from './astreintes/useAstreintes';
import { useCompanyTimezone } from '../companyTimezoneContext';

// Durée proposée pour placer une curative, modifiable avant de confirmer (choix par défaut).
const DUREE_CURATIVE_MINUTES = 60;

// Heure de début proposée : début du matin de la société (lot J-1), sinon 09:00 comme avant le lot.
// Module Astreintes actif (lot J-2b) : le choix du technicien signale celui qui est d'astreinte le jour saisi.
export const ContractPlacement = ({ item, intervenants, horaires, astreintesActives, onClose, onSaved }: {
  item: ContractQueueItem; intervenants: Intervenant[]; horaires: Horaires; astreintesActives: boolean; onClose: () => void; onSaved: () => void;
}) => {
  const [saving, setSaving] = useState(false);
  const [jourSaisi, setJourSaisi] = useState(dateDue(item));
  const jour = planningDayToIso(jourSaisi);
  const fuseau = useCompanyTimezone();
  const { astreintes } = useAstreintes(jour, jour, astreintesActives);
  const mention = (id: string) => { const m = jour ? mentionAstreinte(id, astreintes, jour, jour, fuseau) : ''; return m ? ` (${m})` : ''; };
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const dateDebut = planningDayToIso(String(fd.get('jour')));
    if (!dateDebut) {
      setError('Date invalide : saisissez un jour réel au format JJ-MM-AAAA.');
      return;
    }
    const heureDebut = String(fd.get('heureDebut'));
    const duree = Number(fd.get('duree'));
    const depart = Number(heureDebut.slice(0, 2)) * 60 + Number(heureDebut.slice(3));
    if (!Number.isInteger(duree) || duree < 1 || depart + duree >= 1440) {
      setError('La durée doit être positive et se terminer le même jour.');
      return;
    }
    const fin = depart + duree;
    const heureFin = `${String(Math.floor(fin / 60)).padStart(2, '0')}:${String(fin % 60).padStart(2, '0')}`;
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch(`/interventions/${item.id}/planning`, { method: 'PUT', body: JSON.stringify({
        dateDebut, creneau: 'HEURES', heureDebut, heureFin,
        intervenantIds: [String(fd.get('technicienId'))],
      }) });
      if (!res.ok) { setError(await messageRefus(res, 'Placement impossible.')); return; }
      onSaved();
    } catch { setError('Impossible de joindre le serveur.'); }
    finally { setSaving(false); }
  };
  return <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
    <div role="dialog" aria-label={`Planifier ${item.reference}`} className="bg-white rounded-xl p-6 w-full max-w-md">
      <h2 className="font-bold mb-2">Planifier {item.reference}</h2>
      <p className="text-sm mb-4">{item.titre} — {item.client.raisonSociale}</p>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label>Technicien<select required name="technicienId" className="form-input" defaultValue=""><option value="" disabled>Choisir</option>{intervenants.map(i => <option key={i.id} value={i.id}>{i.nom}{mention(i.id)}</option>)}</select></label>
        <label>Jour<input required type="text" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" name="jour" className="form-input" defaultValue={dateDue(item)} onChange={(e) => setJourSaisi(e.target.value)} /></label>
        <label>Heure de début<input required type="time" name="heureDebut" className="form-input" defaultValue={heurePlacementProposee(horaires)} /></label>
        <label>Durée (minutes)<input required type="number" name="duree" min="1" max="1439" className="form-input" defaultValue={item.dureePrevisionnelleMinutes ?? DUREE_CURATIVE_MINUTES} /></label>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex gap-2"><button disabled={saving} className="btn btn-primary">Confirmer le placement</button><button type="button" className="btn" onClick={onClose}>Annuler</button></div>
      </form>
    </div>
  </div>;
};
