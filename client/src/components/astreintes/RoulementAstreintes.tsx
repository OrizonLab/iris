import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { apiFetch } from '../../api';
import { messageRefus } from '../../lib/appelServeur';
import { type Releve, libelleReleve } from '../../lib/astreintes';
import type { Intervenant } from '../../planningUtils';

type Fiche = { id: string; nom: string };

/**
 * Liste du roulement des astreintes (lot J-2b) : techniciens dans l'ordre du roulement (réponse de Nelson à Q-J-3, « Iris propose,
 * vous validez »), lue par GET et enregistrée par PUT /api/astreintes/roulement (encadrement du planning, journalisé). La relève
 * réglée par l'administration s'affiche ici, en lecture.
 */
export function RoulementAstreintes({ intervenants }: { intervenants: Intervenant[] }) {
  const [releve, setReleve] = useState<Releve | null>(null);
  const [liste, setListe] = useState<Fiche[] | null>(null);
  const [modifiee, setModifiee] = useState(false);
  const [ajout, setAjout] = useState('');
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');
  const [enCours, setEnCours] = useState(false);

  const charger = async () => {
    try {
      const res = await apiFetch('/astreintes/roulement');
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) { setErreur(data?.error || 'Lecture du roulement impossible.'); return; }
      setReleve(data.releve ?? null);
      setListe(Array.isArray(data.intervenants) ? data.intervenants.map((f: Fiche) => ({ id: f.id, nom: f.nom })) : []);
      setModifiee(false);
    } catch {
      setErreur('Lecture du roulement impossible.');
    }
  };
  useEffect(() => { void charger(); }, []);

  const changer = (nouvelle: Fiche[]) => { setListe(nouvelle); setModifiee(true); setSucces(''); };
  const deplacer = (index: number, sens: -1 | 1) => {
    if (!liste) return;
    const cible = index + sens;
    if (cible < 0 || cible >= liste.length) return;
    const copie = [...liste];
    [copie[index], copie[cible]] = [copie[cible], copie[index]];
    changer(copie);
  };
  const ajouter = () => {
    const fiche = intervenants.find((i) => i.id === ajout);
    if (!liste || !fiche) return;
    changer([...liste, { id: fiche.id, nom: fiche.nom }]);
    setAjout('');
  };
  const enregistrer = async () => {
    if (!liste || enCours) return;
    setEnCours(true); setErreur('');
    try {
      const res = await apiFetch('/astreintes/roulement', { method: 'PUT', body: JSON.stringify({ intervenantIds: liste.map((f) => f.id) }) });
      if (!res.ok) { setErreur(await messageRefus(res, 'Enregistrement du roulement impossible.')); return; }
      await charger();
      setSucces('Liste du roulement enregistrée.');
    } catch {
      setErreur('Enregistrement du roulement impossible.');
    } finally {
      setEnCours(false);
    }
  };

  const horsListe = intervenants.filter((i) => !liste?.some((f) => f.id === i.id));
  return (
    <section aria-label="Liste du roulement" className="bg-white rounded-xl border p-4 space-y-3 text-sm">
      <h2 className="font-bold text-base">Liste du roulement</h2>
      <p className="text-gray-600">{libelleReleve(releve)} Iris propose les semaines à venir en suivant cet ordre, à la suite du technicien de la dernière astreinte qui n’est pas un remplacement.</p>
      {succes && <p role="status" className="text-green-800">{succes}</p>}
      {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
      {liste === null ? <p className="text-muted">Chargement de la liste…</p> : <>
        {liste.length === 0 ? <p className="text-muted">La liste est vide : ajoutez les techniciens d’astreinte, dans l’ordre du roulement.</p> : (
          <ol className="space-y-1">
            {liste.map((f, i) => (
              <li key={f.id} className="flex items-center gap-2">
                <span className="w-6 text-right text-gray-500">{i + 1}.</span>
                <span className="flex-1 font-medium">{f.nom}</span>
                <button type="button" className="p-1 rounded hover:bg-gray-100 disabled:opacity-30" disabled={i === 0} onClick={() => deplacer(i, -1)} aria-label={`Monter ${f.nom}`}><ArrowUp size={14} /></button>
                <button type="button" className="p-1 rounded hover:bg-gray-100 disabled:opacity-30" disabled={i === liste.length - 1} onClick={() => deplacer(i, 1)} aria-label={`Descendre ${f.nom}`}><ArrowDown size={14} /></button>
                <button type="button" className="p-1 rounded hover:bg-red-50 text-red-700" onClick={() => changer(liste.filter((x) => x.id !== f.id))} aria-label={`Retirer ${f.nom}`}><X size={14} /></button>
              </li>
            ))}
          </ol>
        )}
        {horsListe.length > 0 && <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1"><span>Ajouter un technicien</span>
            <select className="form-input" value={ajout} onChange={(e) => setAjout(e.target.value)}><option value="">Choisir</option>{horsListe.map((i) => <option key={i.id} value={i.id}>{i.nom}</option>)}</select>
          </label>
          <button type="button" className="btn btn-secondary" disabled={!ajout} onClick={ajouter}>Ajouter à la liste</button>
        </div>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={!modifiee || enCours} onClick={() => void enregistrer()}>{enCours ? 'Enregistrement…' : 'Enregistrer la liste'}</button>
          {modifiee && <button type="button" className="btn btn-secondary" disabled={enCours} onClick={() => void charger()}>Annuler les changements</button>}
        </div>
      </>}
    </section>
  );
}
