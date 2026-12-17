import { useEffect, useId, useState } from 'react';
import { CalendarRange, Pencil, Save, Trash2 } from 'lucide-react';
import { apiFetch } from '../api';
import { corpsRefus, ErreurReponseIllisible, ErreurReseau, messageRefus } from '../lib/appelServeur';
import { jourFrancais } from '../lib/dateFormatting';
import {
  choixDepuisFinFevrier, clotureDejaPassee, exercicesClos, exerciceSuivant, finFevrierAEnvoyer, libelleFinFevrier,
  libelleStatutExercice, periodeExercice, regleFevrier, LIBELLE_DERNIER_JOUR_FEVRIER, LIBELLE_VINGT_HUIT_FEVRIER,
  type ChoixFevrier, type EtatExercices, type ExerciceLu,
} from '../lib/exercices';
import EtatPeriodesACheval from './EtatPeriodesACheval';
import ArchivesCatalogue from './ArchivesCatalogue';
import { AVERTISSEMENT_ARCHIVE_SANS_DATE } from '../lib/archivesCatalogue';

/**
 * Bloc « Exercice comptable » de la page Société (lot « Date de clôture de l'exercice », demande de Nelson du
 * 12-12-2026). Tant que rien n'est saisi, Iris ne suppose aucune date : l'écran affiche « non renseignée », sans valeur
 * préremplie. Saisie, changement et effacement sont réservés au super administrateur (le serveur refuse les autres
 * comptes) ; l'administrateur et le directeur voient le bloc en lecture seule, comme le reste de la page.
 * Une durée autre que douze mois se confirme (message du serveur, puis nouvel envoi avec `confirmerDuree`). Après une
 * clôture passée, le début de l'exercice en cours est figé et les dates ne s'effacent plus : l'écran ne propose alors
 * que la clôture. L'état des périodes à cheval sur la clôture (./EtatPeriodesACheval.tsx, lot 6, E5 A) et les archives du
 * catalogue à la clôture (./ArchivesCatalogue.tsx, QC5 A, E6 (1)) lisent ces dates ; comme le reste du bloc, ils sont visibles des
 * comptes d'administration en lecture seule. Le serveur les lit aussi pour la conservation du journal (E6 (2), #942) : aucun
 * écran ne la montre ici. Tant que la date n'est pas renseignée, le bloc avertit qu'aucune archive du catalogue n'est prise.
 */
const MESSAGE_CHARGEMENT = 'Chargement de l’exercice comptable impossible.';
const MESSAGE_ENREGISTREMENT = 'Enregistrement de l’exercice impossible.';
const MESSAGE_EFFACEMENT = 'Effacement des dates de l’exercice impossible.';

// Serveur injoignable ou réponse illisible : le message français de l'appel ; toute autre erreur : le message de l'écran.
function messageErreur(erreur: unknown, defaut: string): string {
  return erreur instanceof ErreurReseau || erreur instanceof ErreurReponseIllisible ? erreur.message : defaut;
}

function suffixeFevrier(exercice: ExerciceLu): string {
  const regle = libelleFinFevrier(exercice.finFevrier);
  return regle ? ` (clôture en fin février : ${regle.toLowerCase()})` : '';
}

const ExerciceComptable = ({ modifiable }: { modifiable: boolean }) => {
  const id = useId();
  const [etat, setEtat] = useState<EtatExercices | null>(null);
  const [erreur, setErreur] = useState('');
  const [message, setMessage] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [edition, setEdition] = useState(false);
  const [debut, setDebut] = useState('');
  const [cloture, setCloture] = useState('');
  const [choix, setChoix] = useState<ChoixFevrier>('');

  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const res = await apiFetch('/company/exercices');
        if (!res.ok) { if (actif) setErreur(await messageRefus(res, MESSAGE_CHARGEMENT)); return; }
        const donnees = (await res.json()) as EtatExercices;
        if (actif) setEtat(donnees);
      } catch (e) {
        if (actif) setErreur(messageErreur(e, MESSAGE_CHARGEMENT));
      }
    })();
    return () => { actif = false; };
  }, []);

  if (!etat) {
    return (
      <section data-testid="exercice-comptable" className="space-y-2">
        <h2 className="font-semibold flex items-center gap-2 text-gray-800"><CalendarRange size={18} /> Exercice comptable</h2>
        {erreur ? <div className="p-3 bg-red-100 text-red-700 rounded-md text-sm">{erreur}</div> : <p className="text-sm text-gray-500">Chargement…</p>}
      </section>
    );
  }

  const figee = clotureDejaPassee(etat);
  const enCoursLu = etat.exerciceEnCours;
  const suivant = exerciceSuivant(etat);
  const clos = exercicesClos(etat);
  // Le début se saisit à la première saisie et se corrige tant qu'aucune clôture n'est passée ; ensuite, il est figé.
  const debutModifiable = !figee;
  const formulaireVisible = modifiable && (!etat.renseigne || edition);
  const regle = regleFevrier(cloture);

  const ouvrirChangement = () => {
    setErreur(''); setMessage('');
    setDebut(enCoursLu ? jourFrancais(enCoursLu.debut) : '');
    setCloture(enCoursLu ? jourFrancais(enCoursLu.cloture) : '');
    setChoix(choixDepuisFinFevrier(enCoursLu?.finFevrier ?? null));
    setEdition(true);
  };

  const apresEcriture = (donnees: EtatExercices, texte: string) => {
    setEtat(donnees);
    setEdition(false);
    setDebut(''); setCloture(''); setChoix('');
    setMessage(texte);
  };

  const envoyer = async (confirmerDuree: boolean): Promise<void> => {
    const corps: Record<string, string | boolean> = { cloture: cloture.trim() };
    if (debutModifiable) corps.debut = debut.trim();
    const finFevrier = finFevrierAEnvoyer(regle, choix);
    if (finFevrier !== undefined) corps.finFevrier = finFevrier;
    if (confirmerDuree) corps.confirmerDuree = true;
    const res = await apiFetch('/company/exercice-en-cours', { method: 'PUT', body: JSON.stringify(corps) });
    if (!res.ok) {
      const refus = await corpsRefus(res);
      const texte = typeof refus.error === 'string' && refus.error.trim() ? refus.error : MESSAGE_ENREGISTREMENT;
      // Durée autre que douze mois : le serveur la fait confirmer ; l'écran repose sa question telle quelle.
      if (res.status === 409 && refus.confirmationDuree === true && !confirmerDuree) {
        if (window.confirm(texte)) return envoyer(true);
        // Rien n'est enregistré : le message s'affiche comme un refus, et non dans le vert d'un succès.
        setErreur('Exercice non enregistré : sa durée n’a pas été confirmée.');
        return;
      }
      setErreur(texte);
      return;
    }
    apresEcriture((await res.json()) as EtatExercices, 'Exercice comptable enregistré.');
  };

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErreur(''); setMessage(''); setEnCours(true);
    try {
      await envoyer(false);
    } catch (err) {
      setErreur(messageErreur(err, MESSAGE_ENREGISTREMENT));
    } finally {
      setEnCours(false);
    }
  };

  const effacer = async () => {
    setErreur(''); setMessage(''); setEnCours(true);
    try {
      const res = await apiFetch('/company/exercices', { method: 'DELETE' });
      if (!res.ok) { setErreur(await messageRefus(res, MESSAGE_EFFACEMENT)); return; }
      apresEcriture((await res.json()) as EtatExercices, 'Dates de l’exercice effacées.');
    } catch (err) {
      setErreur(messageErreur(err, MESSAGE_EFFACEMENT));
    } finally {
      setEnCours(false);
    }
  };

  return (
    <section data-testid="exercice-comptable" className="space-y-3">
      <h2 className="font-semibold flex items-center gap-2 text-gray-800"><CalendarRange size={18} /> Exercice comptable</h2>
      {erreur && <div className="p-3 bg-red-100 text-red-700 rounded-md text-sm">{erreur}</div>}
      {message && <div className="p-3 bg-emerald-50 text-emerald-800 rounded-md text-sm">{message}</div>}

      {!etat.renseigne ? (
        <div className="space-y-1 text-sm">
          <p className="text-gray-800">Date de clôture de l’exercice : non renseignée</p>
          <p className="text-gray-500">
            {modifiable
              ? 'Saisissez les dates de l’exercice en cours, selon vos statuts ou votre cabinet. Tant qu’elles ne sont pas renseignées, Iris ne suppose aucune date.'
              : 'Tant que les dates de l’exercice ne sont pas renseignées, Iris ne suppose aucune date.'}
          </p>
          <p className="text-amber-800">{AVERTISSEMENT_ARCHIVE_SANS_DATE}</p>
        </div>
      ) : (
        <div className="space-y-1 text-sm text-gray-800">
          <p>
            {enCoursLu
              ? `${libelleStatutExercice('EN_COURS')} : ${periodeExercice(enCoursLu)}${suffixeFevrier(enCoursLu)}`
              : `${libelleStatutExercice('EN_COURS')} : aucun à ce jour`}
          </p>
          {suivant && <p>{`${libelleStatutExercice('A_VENIR')} : ${periodeExercice(suivant)}${suffixeFevrier(suivant)}`}</p>}
          {clos.length > 0 && (
            <div className="pt-1">
              <p className="font-medium">Exercices clos</p>
              <ul className="list-disc pl-5 text-gray-600">
                {clos.map((exercice) => <li key={exercice.debut}>{`Exercice ${periodeExercice(exercice)}`}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {modifiable && etat.renseigne && !edition && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary flex items-center gap-2" disabled={enCours} onClick={ouvrirChangement}>
            <Pencil size={16} /> Changer la date de clôture de l’exercice en cours
          </button>
          {!figee && (
            <button type="button" className="btn btn-secondary flex items-center gap-2" disabled={enCours} onClick={() => void effacer()}>
              <Trash2 size={16} /> Effacer les dates de l’exercice
            </button>
          )}
        </div>
      )}

      {formulaireVisible && (
        <form onSubmit={enregistrer} className="space-y-3">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="form-group min-w-0">
              <label className="form-label" htmlFor={`${id}-debut`}>Début de l’exercice en cours</label>
              {debutModifiable ? (
                <input
                  id={`${id}-debut`}
                  type="text"
                  inputMode="numeric"
                  pattern="\d{2}-\d{2}-\d{4}"
                  placeholder="JJ-MM-AAAA"
                  autoComplete="off"
                  value={debut}
                  onChange={(e) => setDebut(e.target.value)}
                  className="form-input"
                />
              ) : (
                <input id={`${id}-debut`} type="text" value={enCoursLu ? jourFrancais(enCoursLu.debut) : ''} disabled className="form-input" />
              )}
            </div>
            <div className="form-group min-w-0">
              <label className="form-label" htmlFor={`${id}-cloture`}>Clôture de l’exercice en cours</label>
              <input
                id={`${id}-cloture`}
                type="text"
                inputMode="numeric"
                pattern="\d{2}-\d{2}-\d{4}"
                placeholder="JJ-MM-AAAA"
                autoComplete="off"
                value={cloture}
                onChange={(e) => setCloture(e.target.value)}
                className="form-input"
              />
            </div>
          </div>
          {!debutModifiable && (
            <p className="text-xs text-gray-500">Une clôture d’exercice est déjà passée : le début de l’exercice en cours ne se change plus.</p>
          )}

          {regle === 'CHOIX' && (
            <fieldset className="space-y-1">
              <legend className="form-label">Règle de fin février des exercices suivants</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${id}-fevrier`} checked={choix === 'DERNIER_JOUR'} onChange={() => setChoix('DERNIER_JOUR')} />
                {LIBELLE_DERNIER_JOUR_FEVRIER}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${id}-fevrier`} checked={choix === 'VINGT_HUIT'} onChange={() => setChoix('VINGT_HUIT')} />
                {LIBELLE_VINGT_HUIT_FEVRIER}
              </label>
            </fieldset>
          )}
          {regle === 'DERNIER_JOUR' && <p className="text-xs text-gray-500">Clôture au 29-02 : les exercices suivants se clôturent le dernier jour de février.</p>}
          {regle === 'VINGT_HUIT' && <p className="text-xs text-gray-500">Clôture au 28-02 d’une année bissextile : les exercices suivants se clôturent le 28 février.</p>}

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={enCours} className="btn btn-primary flex items-center gap-2">
              <Save size={16} /> {enCours ? 'Enregistrement…' : 'Enregistrer l’exercice'}
            </button>
            {etat.renseigne && (
              <button type="button" className="btn btn-secondary" disabled={enCours} onClick={() => { setEdition(false); setErreur(''); }}>Annuler</button>
            )}
          </div>
        </form>
      )}

      {!modifiable && <p className="text-sm text-gray-500">Seul un super administrateur peut saisir ou modifier l’exercice comptable.</p>}

      {etat.renseigne && <EtatPeriodesACheval etat={etat} />}
      {etat.renseigne && <ArchivesCatalogue etat={etat} />}
    </section>
  );
};

export default ExerciceComptable;
