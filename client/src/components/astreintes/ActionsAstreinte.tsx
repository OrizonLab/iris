import { useState } from 'react';
import { apiFetch } from '../../api';
import { messageRefus } from '../../lib/appelServeur';
import { planningDayToIso } from '../../lib/contractPlanningDate';
import { jourFrancais } from '../../lib/dateFormatting';
import { type Astreinte, astreinteCommencee, periodeAstreinte } from '../../lib/astreintes';
import type { Intervenant } from '../../planningUtils';

/**
 * Actions sur une astreinte non finie (lot J-2b), réservées à l'encadrement du planning :
 * - changer le technicien de toute la période (PATCH) ; une astreinte commencée ne se corrige ainsi qu'en cas d'erreur de saisie ;
 * - remplacer à partir d'un jour et d'une heure (POST …/remplacement ; réponse de Nelson du 26-12-2026, « Couper la période au
 *   remplacement ») : le technicien actuel garde la période jusqu'à cet instant, le remplaçant prend la suite ;
 * - échanger les techniciens avec une autre astreinte non finie ;
 * - supprimer, pour la dernière astreinte proposée du tableau (le serveur refuse les autres).
 */
export function ActionsAstreinte({ astreinte, autres, intervenants, fuseau, aujourdhui, supprimable, onFait }: {
  astreinte: Astreinte; autres: Astreinte[]; intervenants: Intervenant[]; fuseau: string; aujourdhui: string; supprimable: boolean;
  onFait: (message: string) => void;
}) {
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const commencee = astreinteCommencee(astreinte);
  const autresFiches = intervenants.filter((i) => i.id !== astreinte.intervenant.id);

  const envoyer = async (chemin: string, options: RequestInit, refus: string, message: string) => {
    if (enCours) return;
    setEnCours(true); setErreur('');
    try {
      const res = await apiFetch(chemin, options);
      if (!res.ok) { setErreur(await messageRefus(res, refus)); return; }
      onFait(message);
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnCours(false);
    }
  };

  const changer = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const intervenantId = String(new FormData(e.currentTarget).get('intervenantId') || '');
    if (!intervenantId) { setErreur('Choisissez le technicien.'); return; }
    void envoyer(`/astreintes/${astreinte.id}`, { method: 'PATCH', body: JSON.stringify({ intervenantId }) }, 'Modification de l’astreinte impossible.', 'Technicien de l’astreinte enregistré.');
  };
  const remplacer = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const jour = planningDayToIso(String(fd.get('jour') || ''));
    const heure = String(fd.get('heure') || '');
    const intervenantId = String(fd.get('intervenantId') || '');
    if (!jour) { setErreur('Date invalide : saisissez un jour réel au format JJ-MM-AAAA.'); return; }
    if (!heure || !intervenantId) { setErreur('Saisissez l’heure du remplacement et choisissez le remplaçant.'); return; }
    void envoyer(`/astreintes/${astreinte.id}/remplacement`, { method: 'POST', body: JSON.stringify({ jour, heure, intervenantId }) }, 'Remplacement de l’astreinte impossible.', 'Remplacement enregistré : la période est coupée à l’instant choisi.');
  };
  const echanger = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const secondeId = String(new FormData(e.currentTarget).get('secondeId') || '');
    if (!secondeId) { setErreur('Choisissez l’astreinte avec laquelle échanger.'); return; }
    void envoyer('/astreintes/echanges', { method: 'POST', body: JSON.stringify({ premiereId: astreinte.id, secondeId }) }, 'Échange des astreintes impossible.', 'Techniciens échangés.');
  };
  const supprimer = () => {
    if (!confirm(`Supprimer l’astreinte proposée ${periodeAstreinte(astreinte, fuseau)} (${astreinte.intervenant.nom}) ?`)) return;
    void envoyer(`/astreintes/${astreinte.id}`, { method: 'DELETE' }, 'Suppression de l’astreinte impossible.', 'Astreinte supprimée.');
  };

  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-accent font-semibold">Modifier</summary>
      <div className="mt-2 space-y-3 rounded-lg border px-3 py-2 bg-gray-50">
        <form onSubmit={changer} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span>{commencee ? 'Corriger le technicien de toute la période (erreur de saisie)' : 'Changer le technicien de toute la période'}</span>
            <select name="intervenantId" className="form-input" defaultValue=""><option value="" disabled>Choisir</option>{autresFiches.map((i) => <option key={i.id} value={i.id}>{i.nom}</option>)}</select>
          </label>
          <button disabled={enCours} className="btn btn-secondary">Enregistrer le technicien</button>
        </form>
        <form onSubmit={remplacer} className="space-y-2">
          <div className="font-medium">Remplacer en cours de période</div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1"><span>À partir du</span><input name="jour" type="text" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" className="form-input" defaultValue={jourFrancais(aujourdhui)} /></label>
            <label className="flex flex-col gap-1"><span>Heure</span><input name="heure" type="time" className="form-input" /></label>
            <label className="flex flex-col gap-1"><span>Remplaçant</span><select name="intervenantId" className="form-input" defaultValue=""><option value="" disabled>Choisir</option>{autresFiches.map((i) => <option key={i.id} value={i.id}>{i.nom}</option>)}</select></label>
            <button disabled={enCours} className="btn btn-secondary">Remplacer</button>
          </div>
          <p className="text-gray-500">{astreinte.intervenant.nom} reste d’astreinte jusqu’à cet instant ; le remplaçant prend la suite jusqu’à la fin de la période. Un instant déjà passé est admis tant que l’astreinte n’est pas finie.</p>
        </form>
        {autres.length > 0 && <form onSubmit={echanger} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span>Échanger les techniciens avec l’astreinte</span>
            <select name="secondeId" className="form-input" defaultValue=""><option value="" disabled>Choisir</option>{autres.map((a) => <option key={a.id} value={a.id}>{periodeAstreinte(a, fuseau)}, {a.intervenant.nom}</option>)}</select>
          </label>
          <button disabled={enCours} className="btn btn-secondary">Échanger</button>
        </form>}
        {supprimable && <button type="button" disabled={enCours} className="btn bg-red-100 hover:bg-red-200 text-red-700" onClick={supprimer}>Supprimer cette astreinte proposée</button>}
        {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
      </div>
    </details>
  );
}
