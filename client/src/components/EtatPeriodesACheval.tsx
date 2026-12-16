import { useId, useState } from 'react';
import { Download } from 'lucide-react';
import { apiFetch } from '../api';
import { ErreurReponseIllisible, ErreurReseau, messageRefus } from '../lib/appelServeur';
import { jourFrancais } from '../lib/dateFormatting';
import { cloturesPourEtat, nomFichierEtatPeriodes, type EtatExercices } from '../lib/exercices';
import { telechargerFichier } from '../lib/telechargement';

/**
 * État des périodes à cheval sur la clôture (lot 6 de la passation, réponse de Nelson du 13-12-2026 « E5: A » ; RC-3 de
 * l'avis de l'expert-comptable sur #846). Sous-bloc du bloc « Exercice comptable » de la page Société, que voient les seuls
 * comptes d'administration, comme l'export comptable (le serveur refuse les autres : requireAdmin). Données sans calcul :
 * ni produit constaté d'avance ni facture à établir ne sont calculés.
 */
export const MESSAGE_ETAT_IMPOSSIBLE = 'Téléchargement de l’état impossible.';

export const AIDE_ETAT_PERIODES =
  'Pour une clôture, liste les lignes des factures d’échéance des contrats récurrents dont les jours couverts et la date de la facture sont de part et d’autre de la clôture, avec les avoirs de ces factures et ceux émis après la clôture sur des périodes antérieures. '
  + 'Iris ne calcule ni produit constaté d’avance ni facture à établir : la méthode se choisit avec votre cabinet. '
  + 'Les échéances pas encore facturées n’y figurent pas, notamment la période à terme échu en cours à la clôture, qui ne se facture qu’à sa fin : relevez-les dans l’échéancier des contrats. '
  + 'Téléchargez l’état après avoir émis les factures datées au plus tard de la clôture.';

const EtatPeriodesACheval = ({ etat }: { etat: EtatExercices }) => {
  const id = useId();
  const clotures = cloturesPourEtat(etat);
  const [choix, setChoix] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const cloture = clotures.includes(choix) ? choix : (clotures[0] ?? '');

  if (!clotures.length) return null;

  const telecharger = async () => {
    setErreur('');
    setEnCours(true);
    try {
      const res = await apiFetch(`/company/exercices/etat-periodes-a-cheval.csv?cloture=${encodeURIComponent(jourFrancais(cloture))}`);
      if (!res.ok) { setErreur(await messageRefus(res, MESSAGE_ETAT_IMPOSSIBLE)); return; }
      telechargerFichier(await res.blob(), nomFichierEtatPeriodes(cloture));
    } catch (e) {
      setErreur(e instanceof ErreurReseau || e instanceof ErreurReponseIllisible ? e.message : MESSAGE_ETAT_IMPOSSIBLE);
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div data-testid="etat-periodes-a-cheval" className="space-y-2 border-t border-gray-100 pt-3">
      <h3 className="font-medium text-gray-800">État des périodes à cheval sur la clôture</h3>
      <p className="text-sm text-gray-500">{AIDE_ETAT_PERIODES}</p>
      {erreur && <div role="alert" className="p-3 bg-red-100 text-red-700 rounded-md text-sm">{erreur}</div>}
      <div className="flex flex-wrap items-end gap-2">
        <div className="form-group min-w-0">
          <label className="form-label" htmlFor={`${id}-cloture`}>Clôture</label>
          <select id={`${id}-cloture`} className="form-input" value={cloture} onChange={(e) => setChoix(e.target.value)}>
            {clotures.map((jour) => <option key={jour} value={jour}>{jourFrancais(jour)}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn-secondary flex items-center gap-2" disabled={enCours} onClick={() => void telecharger()}>
          <Download size={16} /> {enCours ? 'Téléchargement…' : 'Télécharger l’état (CSV)'}
        </button>
      </div>
    </div>
  );
};

export default EtatPeriodesACheval;
