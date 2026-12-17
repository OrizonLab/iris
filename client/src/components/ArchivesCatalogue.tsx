import { useEffect, useId, useState } from 'react';
import { Download } from 'lucide-react';
import { apiFetch } from '../api';
import { ErreurReponseIllisible, ErreurReseau, messageRefus } from '../lib/appelServeur';
import { jourFrancais } from '../lib/dateFormatting';
import {
  AIDE_ARCHIVES_CATALOGUE, MESSAGE_ARCHIVE_IMPOSSIBLE, MESSAGE_ARCHIVES_IMPOSSIBLES, TITRE_ARCHIVES_CATALOGUE, libelleArchiveCatalogue,
  messageAucuneArchive, nomFichierArchiveCatalogue, type ArchiveCatalogueLue,
} from '../lib/archivesCatalogue';
import type { EtatExercices } from '../lib/exercices';
import { telechargerFichier } from '../lib/telechargement';

/**
 * Archives du catalogue à la clôture (QC5 A, E6 (1)) : sous-bloc du bloc « Exercice comptable » de la page Société, affiché
 * quand la date de clôture est renseignée. Lecture et téléchargement réservés à l'administration (le serveur refuse les autres
 * comptes : requireAdmin), comme l'état des périodes à cheval. La liste est demandée au serveur, qui prend d'abord les archives
 * échues.
 */
const ArchivesCatalogue = ({ etat }: { etat: EtatExercices }) => {
  const id = useId();
  const [archives, setArchives] = useState<ArchiveCatalogueLue[] | null>(null);
  const [choix, setChoix] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const prochaine = etat.exerciceEnCours?.cloture.slice(0, 10) ?? null;

  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const res = await apiFetch('/company/exercices/archives-catalogue');
        if (!res.ok) { if (actif) setErreur(await messageRefus(res, MESSAGE_ARCHIVES_IMPOSSIBLES)); return; }
        const corps = await res.json() as { archives?: ArchiveCatalogueLue[] };
        if (actif) setArchives(Array.isArray(corps.archives) ? corps.archives : []);
      } catch (e) {
        if (actif) setErreur(e instanceof ErreurReseau || e instanceof ErreurReponseIllisible ? e.message : MESSAGE_ARCHIVES_IMPOSSIBLES);
      }
    })();
    return () => { actif = false; };
  }, []);

  const clotures = (archives ?? []).map((archive) => archive.cloture.slice(0, 10));
  const cloture = clotures.includes(choix) ? choix : (clotures[0] ?? '');

  const telecharger = async () => {
    setErreur('');
    setEnCours(true);
    try {
      const res = await apiFetch(`/company/exercices/archive-catalogue.csv?cloture=${encodeURIComponent(jourFrancais(cloture))}`);
      if (!res.ok) { setErreur(await messageRefus(res, MESSAGE_ARCHIVE_IMPOSSIBLE)); return; }
      telechargerFichier(await res.blob(), nomFichierArchiveCatalogue(cloture));
    } catch (e) {
      setErreur(e instanceof ErreurReseau || e instanceof ErreurReponseIllisible ? e.message : MESSAGE_ARCHIVE_IMPOSSIBLE);
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div data-testid="archives-catalogue" className="space-y-2 border-t border-gray-100 pt-3">
      <h3 className="font-medium text-gray-800">{TITRE_ARCHIVES_CATALOGUE}</h3>
      <p className="text-sm text-gray-500">{AIDE_ARCHIVES_CATALOGUE}</p>
      {erreur && <div role="alert" className="p-3 bg-red-100 text-red-700 rounded-md text-sm">{erreur}</div>}
      {archives !== null && archives.length === 0 && <p className="text-sm text-gray-800">{messageAucuneArchive(prochaine)}</p>}
      {archives !== null && archives.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="form-group min-w-0">
            <label className="form-label" htmlFor={`${id}-archive`}>Archive</label>
            <select id={`${id}-archive`} className="form-input" value={cloture} onChange={(e) => setChoix(e.target.value)}>
              {archives.map((archive) => <option key={archive.cloture} value={archive.cloture.slice(0, 10)}>{libelleArchiveCatalogue(archive)}</option>)}
            </select>
          </div>
          <button type="button" className="btn btn-secondary flex items-center gap-2" disabled={enCours} onClick={() => void telecharger()}>
            <Download size={16} /> {enCours ? 'Téléchargement…' : 'Télécharger l’archive (CSV)'}
          </button>
        </div>
      )}
    </div>
  );
};

export default ArchivesCatalogue;
