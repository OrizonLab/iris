import { useState } from 'react';
import { apiFetch } from '../api';
import { JOURS_FERIES, JOURS_SEMAINE, libelleJoursFeries, libelleJoursOuvres, type Calendrier } from '../lib/calendrier';

// ---------------------------------------------------------------------------
// Calendrier de la société (lot K-2c) : jours ouvrés et jours fériés retenus. Modifiable dans Administration → Calendrier
// seulement (lot J-1, ./CalendrierHorairesSociete.tsx ; PUT /api/parametres, journalisé) ; affiché en lecture dans la
// facturation automatique, lu dans son état (l'assistante technique ne lit pas les paramètres). Lu par la facturation
// automatique (un jour non ouvré, Iris n'émet rien) et, depuis le lot J-1, par le planning, qui grise ces jours.
// ---------------------------------------------------------------------------
export function CalendrierSociete({ calendrier, modifiable, onEnregistre }: {
  calendrier: Calendrier; modifiable: boolean; onEnregistre: (message: string) => Promise<void>;
}) {
  const [saisie, setSaisie] = useState<Calendrier | null>(null);
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);

  const basculer = (liste: readonly (string | number)[], valeur: string | number) =>
    (liste.includes(valeur) ? liste.filter((v) => v !== valeur) : [...liste, valeur]);

  const enregistrer = async () => {
    if (!saisie || enCours) return;
    setEnCours(true); setErreur('');
    try {
      const res = await apiFetch('/parametres', { method: 'PUT', body: JSON.stringify({ joursOuvres: saisie.joursOuvres, joursFeries: saisie.joursFeries }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) { setErreur(data?.error || 'Enregistrement du calendrier impossible.'); return; }
      setSaisie(null);
      await onEnregistre('Calendrier de la société enregistré.');
    } catch {
      setErreur('Enregistrement du calendrier impossible.');
    } finally {
      setEnCours(false);
    }
  };

  return <div className="space-y-2 text-sm text-gray-700">
    <h3 className="font-medium text-gray-900">Jours ouvrés</h3>
    {!saisie && <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <p>Jours ouvrés de la société : {libelleJoursOuvres(calendrier.joursOuvres)}, hors jours fériés retenus ({libelleJoursFeries(calendrier.joursFeries)}). La facturation automatique n’émet rien un jour non ouvré ; le planning grise ces jours.{!modifiable && ' Réglés par l’administration (Administration → Calendrier).'}</p>
      {modifiable && <button type="button" className="btn btn-secondary shrink-0" onClick={() => { setErreur(''); setSaisie({ joursOuvres: [...calendrier.joursOuvres], joursFeries: [...calendrier.joursFeries] }); }}>Modifier les jours ouvrés…</button>}
    </div>}
    {saisie && <div className="rounded-lg border px-4 py-3 space-y-3">
      <fieldset>
        <legend className="font-medium">Jours de la semaine ouvrés</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{JOURS_SEMAINE.map((j) => <label key={j.numero} className="flex items-center gap-1">
          <input type="checkbox" checked={saisie.joursOuvres.includes(j.numero)} onChange={() => setSaisie({ ...saisie, joursOuvres: basculer(saisie.joursOuvres, j.numero) as number[] })} />
          {j.libelle}
        </label>)}</div>
      </fieldset>
      <fieldset>
        <legend className="font-medium">Jours fériés retenus</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">{JOURS_FERIES.map((f) => <label key={f.code} className="flex items-center gap-1">
          <input type="checkbox" checked={saisie.joursFeries.includes(f.code)} onChange={() => setSaisie({ ...saisie, joursFeries: basculer(saisie.joursFeries, f.code) as string[] })} />
          {f.libelle}
        </label>)}</div>
        <p className="mt-1 text-gray-500">Décochez un jour férié travaillé par la société (le lundi de Pentecôte, journée de solidarité, par exemple). Les jours fériés propres à l’outre-mer (départements et régions d’outre-mer, Saint-Barthélemy, Saint-Martin) et les jours fériés locaux ne sont pas encore proposés.</p>
      </fieldset>
      {erreur && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{erreur}</div>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={enCours || !saisie.joursOuvres.length} onClick={() => void enregistrer()}>{enCours ? 'Enregistrement…' : 'Enregistrer les jours ouvrés'}</button>
        <button type="button" className="btn btn-secondary" disabled={enCours} onClick={() => setSaisie(null)}>Annuler</button>
      </div>
    </div>}
  </div>;
}
