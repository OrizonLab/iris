import { useCallback, useEffect, useId, useState } from 'react';
import { Printer } from 'lucide-react';
import { apiFetch } from '../../api';
import { messageRefus } from '../../lib/appelServeur';
import { jourFrancais } from '../../lib/dateFormatting';
import { cloturesPourEtat, type EtatExercices } from '../../lib/exercices';
import {
  AIDE_PART_DATE, AIDE_PART_MOIS, TEXTE_ARRONDI, TEXTE_CHARGES_A_PAYER, TEXTE_CONTRATS_CLOTURE, TEXTE_ESTIMATIONS_EGALES, TEXTE_ETAT, TEXTE_ETAT_VIDE, TEXTE_FAIT_GENERATEUR_CHANGE, TEXTE_PAIE,
  TITRE_CONTRATS_ETAT, TITRE_CONTRATS_SANS_MONTANT_ETAT,
  cloturesPassees, estimationsEgales, faitGenerateurChangeDepuis, texteExerciceAnterieur, texteIntitule, texteLecture,
  type ArreteLu, type EtatCommissions as Etat,
} from '../../lib/etatCommissions';
import { TEXTE_ARRONDI_CONTRATS } from '../../lib/commissionsContrats';
import { ContratsComptesEtat, ContratsSansMontantEtat } from './ContratsEtat';
import { LignesEtat, PrimesEtat, TotauxEtatCommissions, UnitesEtat } from './TablesEtat';

// Onglet « État à une date » de l'écran « Commissions » (lot (i), sous-lot I-3c-3b ; cadrage d'I-3c-3, version 2, #1080,
// commentaire 8177113281 ; serveur : I-3c-3a, #1125). Mêmes lecteurs que l'écran (GET /api/commissions/etat : requireAdmin).
// La date se saisit en JJ-MM-AAAA ; sans saisie, le serveur prend la clôture du dernier exercice clos, sinon aujourd'hui. Les
// refus du serveur s'affichent tels quels ; aucun montant n'est calculé ici. Vue imprimable par le navigateur ; aucun export.
// Depuis I-4b-3 : commissions de contrats (unités et tableau) et contrats sans montant, hors des totaux.

export function EtatCommissions({ fuseau }: { fuseau: string }) {
  const id = useId();
  const [etat, setEtat] = useState<Etat | null>(null);
  const [saisie, setSaisie] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [clotures, setClotures] = useState<string[]>([]);
  const [arretes, setArretes] = useState<ArreteLu[]>([]);

  const lire = useCallback(async (date: string | null) => {
    setErreur(''); setEnCours(true);
    try {
      const res = await apiFetch(date === null ? '/commissions/etat' : `/commissions/etat?date=${encodeURIComponent(date)}`);
      if (!res.ok) { setErreur(await messageRefus(res, 'Lecture de l’état des commissions impossible.')); return; }
      const e = (await res.json()) as Etat;
      setEtat(e);
      setSaisie(jourFrancais(e.date));
    } catch {
      setErreur('Lecture de l’état des commissions impossible.');
    } finally {
      setEnCours(false);
    }
  }, []);

  // Clôtures proposées (exercices de la société) et arrêtés (avertissement T15) : lectures d'appoint, sans effet si elles échouent.
  useEffect(() => {
    void lire(null);
    apiFetch('/company/exercices').then((r) => (r.ok ? r.json() : null)).then((e: EtatExercices | null) => setClotures(e ? cloturesPourEtat(e) : [])).catch(() => setClotures([]));
    apiFetch('/commissions/arretes').then((r) => (r.ok ? r.json() : [])).then((a: ArreteLu[]) => setArretes(Array.isArray(a) ? a : [])).catch(() => setArretes([]));
  }, [lire]);

  const proposees = etat ? cloturesPassees(clotures, etat.aujourdhui) : [];
  const egales = etat ? estimationsEgales(etat) : true;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted print:hidden">{TEXTE_ETAT}</p>
      <form className="flex flex-wrap items-end gap-2 print:hidden" onSubmit={(ev) => { ev.preventDefault(); void lire(saisie.trim() || null); }}>
        <div className="form-group min-w-0">
          <label className="form-label" htmlFor={`${id}-date`}>Date de l’état</label>
          <input id={`${id}-date`} className="form-input" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" value={saisie} onChange={(e) => setSaisie(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={enCours}>Afficher</button>
        {proposees.map((c) => (
          <button key={c} type="button" className="text-xs font-semibold px-2 py-1.5 rounded-md hover:bg-gray-100 text-accent" disabled={enCours} onClick={() => void lire(c)}>
            Clôture du {jourFrancais(c)}
          </button>
        ))}
        {etat && (
          <button type="button" className="btn bg-white flex items-center gap-2" onClick={() => window.print()}><Printer size={16} /> Imprimer</button>
        )}
      </form>

      {erreur && <p role="alert" className="text-sm text-red-600">{erreur}</p>}
      {!etat ? (!erreur && <div className="text-center py-10 text-gray-400 italic">Chargement...</div>) : (
        <div className="space-y-4" data-testid="etat-commissions">
          <div>
            <h2 className="font-bold text-gray-800 text-base m-0">{texteIntitule(etat.date)}</h2>
            <p className="text-xs text-gray-500 mt-1">{texteLecture(etat.lectureLe, fuseau)}</p>
            {etat.exercice && <p className="text-xs text-gray-500">Exercice du {jourFrancais(etat.exercice.debut)} au {jourFrancais(etat.exercice.cloture)}.</p>}
          </div>
          {etat.avertissements.map((a) => <p key={a} role="alert" className="text-sm text-amber-700">{a}</p>)}
          {faitGenerateurChangeDepuis(etat.date, etat.reglages.faitGenerateur, arretes) && <p role="alert" className="text-sm text-amber-700">{TEXTE_FAIT_GENERATEUR_CHANGE}</p>}
          <div className="space-y-1 text-xs text-gray-600" role="note">
            <p>{TEXTE_CHARGES_A_PAYER}</p>
            <p>{TEXTE_CONTRATS_CLOTURE}</p>
            <p>{TEXTE_PAIE}</p>
            <p>{TEXTE_ARRONDI}</p>
            {etat.contrats.length > 0 && <p>{TEXTE_ARRONDI_CONTRATS}</p>}
            {etat.exercice && etat.unites.some((u) => u.exerciceAnterieur) && <p>{texteExerciceAnterieur(etat.exercice.debut)}</p>}
          </div>
          {!etat.unites.length && !etat.lignes.length && !etat.contrats.length ? <p className="text-gray-400 italic">{TEXTE_ETAT_VIDE}</p> : (
            <>
              <section className="space-y-2">
                <h3 className="font-semibold text-gray-800">Totaux</h3>
                {egales && <p className="text-xs text-gray-600">{TEXTE_ESTIMATIONS_EGALES}</p>}
                <TotauxEtatCommissions etat={etat} egales={egales} />
              </section>
              <section className="space-y-2">
                <h3 className="font-semibold text-gray-800">Montants dus</h3>
                <UnitesEtat etat={etat} />
              </section>
              {etat.primes.length > 0 && (
                <section className="space-y-2">
                  <h3 className="font-semibold text-gray-800">Primes du mois à cheval sur la date</h3>
                  <PrimesEtat etat={etat} />
                </section>
              )}
              <section className="space-y-2">
                <h3 className="font-semibold text-gray-800">Affaires, par jour du fait générateur</h3>
                <p className="text-xs text-gray-600"><span className="font-semibold">Part du mois</span> : {AIDE_PART_MOIS}</p>
                <p className="text-xs text-gray-600"><span className="font-semibold">Part à la date</span> : {AIDE_PART_DATE}</p>
                <LignesEtat etat={etat} fuseau={fuseau} />
              </section>
              {etat.contrats.length > 0 && (
                <section className="space-y-2">
                  <h3 className="font-semibold text-gray-800">{TITRE_CONTRATS_ETAT}</h3>
                  <ContratsComptesEtat contrats={etat.contrats} />
                </section>
              )}
            </>
          )}
          {etat.contratsSansMontant.length > 0 && (
            <section className="space-y-2">
              <h3 className="font-semibold text-gray-800">{TITRE_CONTRATS_SANS_MONTANT_ETAT}</h3>
              <ContratsSansMontantEtat contrats={etat.contratsSansMontant} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
