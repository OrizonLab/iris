import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { CalendrierSociete } from './CalendrierSociete';
import { libelleHoraires, type Horaires } from '../lib/horaires';
import type { Calendrier } from '../lib/calendrier';
import { ReleveAstreintes } from './astreintes/ReleveAstreintes';

// ---------------------------------------------------------------------------
// Administration → Calendrier (lot J-1) : seul éditeur du calendrier de la société (jours ouvrés et jours fériés retenus, lot
// K-2c, auparavant réglés depuis la facturation automatique) et des horaires du matin et de l'après-midi (réponse de Nelson du
// 26-12-2026 à Q-J-4, « Non » : ils servent au planning). Lus par GET /api/parametres et réglés par PUT /api/parametres,
// réservés à l'administration et journalisés. Le planning les lit par GET /api/planning/calendrier. Depuis le lot J-2b, la relève
// des astreintes s'y règle aussi.
// ---------------------------------------------------------------------------
type ParametresCalendrier = Calendrier & {
  horaireMatinDebut: string | null; horaireMatinFin: string | null; horaireApresMidiDebut: string | null; horaireApresMidiFin: string | null;
  releveAstreinteJour: number | null; releveAstreinteHeure: string | null;
};
const horairesDe = (p: ParametresCalendrier): Horaires => ({
  matin: p.horaireMatinDebut && p.horaireMatinFin ? { debut: p.horaireMatinDebut, fin: p.horaireMatinFin } : null,
  apresMidi: p.horaireApresMidiDebut && p.horaireApresMidiFin ? { debut: p.horaireApresMidiDebut, fin: p.horaireApresMidiFin } : null,
});

export function CalendrierHorairesSociete() {
  const [parametres, setParametres] = useState<ParametresCalendrier | null>(null);
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');
  const charger = async () => {
    try {
      const res = await apiFetch('/parametres');
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) { setErreur(data?.error || 'Lecture du calendrier impossible.'); return; }
      setErreur('');
      setParametres(data);
    } catch {
      setErreur('Lecture du calendrier impossible.');
    }
  };
  useEffect(() => { void charger(); }, []);
  const enregistre = async (message: string) => { setSucces(message); await charger(); };

  return <section className="card space-y-4">
    <h2 className="text-primary-dark">Calendrier et horaires de la société</h2>
    {succes && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{succes}</div>}
    {erreur && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erreur}</div>}
    {parametres && <>
      <CalendrierSociete calendrier={{ joursOuvres: parametres.joursOuvres, joursFeries: parametres.joursFeries }} modifiable onEnregistre={enregistre} />
      <HorairesSociete horaires={horairesDe(parametres)} onEnregistre={enregistre} />
      <ReleveAstreintes releve={parametres.releveAstreinteJour && parametres.releveAstreinteHeure ? { jour: parametres.releveAstreinteJour, heure: parametres.releveAstreinteHeure } : null} onEnregistre={enregistre} />
    </>}
  </section>;
}

type SaisieHoraires = { matinDebut: string; matinFin: string; apresMidiDebut: string; apresMidiFin: string };
const plageEnvoyee = (debut: string, fin: string) => (debut || fin ? { debut, fin } : null);

function HorairesSociete({ horaires, onEnregistre }: { horaires: Horaires; onEnregistre: (message: string) => Promise<void> }) {
  const [saisie, setSaisie] = useState<SaisieHoraires | null>(null);
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);

  const ouvrir = () => {
    setErreur('');
    setSaisie({
      matinDebut: horaires.matin?.debut ?? '', matinFin: horaires.matin?.fin ?? '',
      apresMidiDebut: horaires.apresMidi?.debut ?? '', apresMidiFin: horaires.apresMidi?.fin ?? '',
    });
  };
  const enregistrer = async () => {
    if (!saisie || enCours) return;
    setEnCours(true); setErreur('');
    try {
      const corps = { horaires: { matin: plageEnvoyee(saisie.matinDebut, saisie.matinFin), apresMidi: plageEnvoyee(saisie.apresMidiDebut, saisie.apresMidiFin) } };
      const res = await apiFetch('/parametres', { method: 'PUT', body: JSON.stringify(corps) });
      const data = await res.json().catch(() => null);
      if (!res.ok) { setErreur(data?.error || 'Enregistrement des horaires impossible.'); return; }
      setSaisie(null);
      await onEnregistre('Horaires de la société enregistrés.');
    } catch {
      setErreur('Enregistrement des horaires impossible.');
    } finally {
      setEnCours(false);
    }
  };
  const champ = (nom: keyof SaisieHoraires, libelle: string) => <label className="flex flex-col gap-1">
    <span>{libelle}</span>
    <input type="time" name={nom} className="form-input" value={saisie?.[nom] ?? ''} onChange={(e) => saisie && setSaisie({ ...saisie, [nom]: e.target.value })} />
  </label>;

  return <div className="space-y-2 text-sm text-gray-700">
    <h3 className="font-medium text-gray-900">Horaires</h3>
    {!saisie && <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <p>{libelleHoraires(horaires)} Ils servent seulement à proposer des heures au planning.</p>
      <button type="button" className="btn btn-secondary shrink-0" onClick={ouvrir}>Modifier les horaires</button>
    </div>}
    {saisie && <div className="rounded-lg border px-4 py-3 space-y-3">
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="font-medium">Matin</legend>
        {champ('matinDebut', 'Début du matin')}
        {champ('matinFin', 'Fin du matin')}
      </fieldset>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="font-medium">Après-midi</legend>
        {champ('apresMidiDebut', 'Début de l’après-midi')}
        {champ('apresMidiFin', 'Fin de l’après-midi')}
      </fieldset>
      <p className="text-gray-500">Laissez une plage vide pour ne pas la régler. Le planning propose le début du matin pour placer une intervention, et la plage du matin pour des heures précises.</p>
      {erreur && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{erreur}</div>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={enCours} onClick={() => void enregistrer()}>{enCours ? 'Enregistrement…' : 'Enregistrer les horaires'}</button>
        <button type="button" className="btn btn-secondary" disabled={enCours} onClick={() => setSaisie(null)}>Annuler</button>
      </div>
    </div>}
  </div>;
}
