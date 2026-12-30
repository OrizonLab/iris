import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Wallet } from 'lucide-react';
import { apiFetch } from '../../api';
import { useCompanyTimezone } from '../../companyTimezoneContext';
import { messageRefus } from '../../lib/appelServeur';
import { fmtEuroCentime } from '../../lib/formats';
import { TEXTE_MES_COMMISSIONS, libelleMois, moisDecale, type MesCommissions as Reponse } from '../../lib/commissions';
import { useModules } from '../../modules';
import { BandeauMois } from './BandeauMois';
import { ReleveCommissions } from './ReleveCommissions';

// « Mes commissions » du commercial (lot (i), sous-lot I-3c-1 ; cadrage d'I-3, version 2, § 2, #1080, commentaire 8157037985) :
// son relevé par mois de commission, lu de GET /api/commissions/mes-commissions (ses seules lignes, marge masquée selon la société,
// comme sa marge aujourd'hui). À l'arrivée, le mois de commission du jour ; mois précédents sans borne, suivants jusqu'au mois du
// jour. Lecture seule : ni prime de suivi, ni régularisation, ni arrêté. Aucun montant n'est calculé ici.

export function MesCommissions() {
  const fuseau = useCompanyTimezone();
  const { libelleBaremeReduit } = useModules();
  const [mois, setMois] = useState<string | null>(null);
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState('');

  // Seule la dernière demande s'affiche : une réponse dépassée (mois changé entre-temps) est ignorée.
  useEffect(() => {
    let actuelle = true;
    setDonnees(null);
    apiFetch(mois ? `/commissions/mes-commissions?mois=${mois}` : '/commissions/mes-commissions')
      .then(async (res) => {
        if (!res.ok) throw new Error(await messageRefus(res, 'Lecture de vos commissions impossible.'));
        return (await res.json()) as Reponse;
      })
      .then((d) => { if (actuelle) { setDonnees(d); setErreur(''); } })
      .catch((e: Error) => { if (actuelle) setErreur(e.message); });
    return () => { actuelle = false; };
  }, [mois]);

  const affiche = donnees?.mois ?? mois;
  const dernier = donnees?.moisDuJour ?? null;

  return (
    <section className="card mb-6" aria-labelledby="titre-mes-commissions">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
        <div>
          <h2 id="titre-mes-commissions" className="text-primary-dark font-bold m-0 flex items-center gap-2 text-lg"><Wallet size={20} /> Mes commissions</h2>
          <p className="text-xs text-gray-500 mt-1">{TEXTE_MES_COMMISSIONS}</p>
        </div>
        <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg p-1.5 w-fit">
          <button type="button" disabled={!affiche} onClick={() => affiche && setMois(moisDecale(affiche, -1))} title="Mois précédent"
            className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-500 disabled:opacity-30"><ChevronLeft size={16} /></button>
          <span className="text-sm font-semibold text-gray-700 px-2 min-w-[7rem] text-center">{affiche ? libelleMois(affiche) : '…'}</span>
          <button type="button" disabled={!affiche || !dernier || affiche >= dernier} onClick={() => affiche && setMois(moisDecale(affiche, 1))} title="Mois suivant"
            className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-500 disabled:opacity-30"><ChevronRight size={16} /></button>
          {dernier && affiche !== dernier && (
            <button type="button" onClick={() => setMois(dernier)} className="ml-1 text-xs font-semibold px-2 py-1.5 rounded-md hover:bg-gray-100 text-accent">
              Mois du jour
            </button>
          )}
        </div>
      </div>

      {erreur && <p role="alert" className="text-sm text-red-600 mb-3">{erreur}</p>}
      {!donnees ? (
        !erreur && <div className="text-center py-10 text-gray-400 italic">Chargement...</div>
      ) : (
        <>
          <BandeauMois donnees={donnees} fuseau={fuseau} />
          {donnees.commercial ? (
            <>
              <div className="flex justify-between gap-2 font-bold text-gray-900 mb-1">
                <span>Montant dû{donnees.statut === 'OUVERT' ? ' à ce jour' : ''}</span>
                <span className="text-purple-700 whitespace-nowrap">{fmtEuroCentime(donnees.commercial.montantDu)}</span>
              </div>
              <ReleveCommissions
                releve={donnees.commercial} mois={donnees.mois} statut={donnees.statut} fuseau={fuseau} libelleBaremeReduit={libelleBaremeReduit}
                noteRegularisationNegative={donnees.noteRegularisationNegative} sansAlerteArrete
              />
            </>
          ) : (
            donnees.statut !== 'REPUTE_ARRETE' && <p className="text-gray-400 italic">Aucun relevé pour ce mois.</p>
          )}
        </>
      )}
    </section>
  );
}
