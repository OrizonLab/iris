import { useState } from 'react';
import { apiFetch } from '../../api';
import { JOURS_RELEVE, type Releve, libelleReleve } from '../../lib/astreintes';

/**
 * Relève des astreintes (lot J-2b), dans Administration → Calendrier : jour de la semaine et heure auxquels une astreinte passe à
 * la suivante (réponse de Nelson à Q-J-2, « Une semaine »), ou aucune. Réglée par l'administration (PUT /api/parametres,
 * champ `releveAstreinte`, journal des paramètres). Vide à l'installation : Iris ne propose alors aucun roulement.
 */
export function ReleveAstreintes({ releve, onEnregistre }: { releve: Releve | null; onEnregistre: (message: string) => Promise<void> }) {
  const [saisie, setSaisie] = useState<{ jour: string; heure: string } | null>(null);
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);

  const enregistrer = async () => {
    if (!saisie || enCours) return;
    if (Boolean(saisie.jour) !== Boolean(saisie.heure)) { setErreur('Choisissez le jour et l’heure de la relève, ou laissez les deux vides.'); return; }
    setEnCours(true); setErreur('');
    try {
      const corps = { releveAstreinte: saisie.jour ? { jour: Number(saisie.jour), heure: saisie.heure } : null };
      const res = await apiFetch('/parametres', { method: 'PUT', body: JSON.stringify(corps) });
      const data = await res.json().catch(() => null);
      if (!res.ok) { setErreur(data?.error || 'Enregistrement de la relève impossible.'); return; }
      setSaisie(null);
      await onEnregistre('Relève des astreintes enregistrée.');
    } catch {
      setErreur('Enregistrement de la relève impossible.');
    } finally {
      setEnCours(false);
    }
  };

  return <div className="space-y-2 text-sm text-gray-700">
    <h3 className="font-medium text-gray-900">Relève des astreintes</h3>
    {!saisie && <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <p>{libelleReleve(releve)} Elle sert seulement au module Astreintes.</p>
      <button type="button" className="btn btn-secondary shrink-0" onClick={() => { setErreur(''); setSaisie({ jour: releve ? String(releve.jour) : '', heure: releve?.heure ?? '' }); }}>Modifier la relève</button>
    </div>}
    {saisie && <div className="rounded-lg border px-4 py-3 space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1"><span>Jour de la relève</span>
          <select name="releveJour" className="form-input" value={saisie.jour} onChange={(e) => setSaisie({ ...saisie, jour: e.target.value })}>
            <option value="">Aucun</option>
            {JOURS_RELEVE.map((j) => <option key={j.jour} value={j.jour}>{j.nom.charAt(0).toUpperCase() + j.nom.slice(1)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1"><span>Heure de la relève</span>
          <input type="time" name="releveHeure" className="form-input" value={saisie.heure} onChange={(e) => setSaisie({ ...saisie, heure: e.target.value })} />
        </label>
      </div>
      <p className="text-gray-500">Chaque astreinte va d’une relève à la suivante. Un changement ne modifie pas les astreintes déjà au tableau : il vaut pour les propositions suivantes.</p>
      {erreur && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{erreur}</div>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={enCours} onClick={() => void enregistrer()}>{enCours ? 'Enregistrement…' : 'Enregistrer la relève'}</button>
        <button type="button" className="btn btn-secondary" disabled={enCours} onClick={() => setSaisie(null)}>Annuler</button>
      </div>
    </div>}
  </div>;
}
