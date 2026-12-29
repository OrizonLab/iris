import { useState, useEffect } from 'react';
import { TrendingUp, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetch } from '../api';
import { decalerReference } from '../lib/dateFormatting';
import { useReferencePeriode } from '../lib/referencePeriode';
import { MonPlanCommercial } from '../components/MonPlanCommercial';
import { MesCommissions } from '../components/commissions/MesCommissions';
import { AffairesPeriode } from '../components/AffairesPeriode';
import { NotesPeriode } from '../components/NotesPeriode';
import { arrondiCentime } from '../lib/montants';
import { fmtEuroCentime } from '../lib/formats';
import {
  TEXTE_PARTS_COMMERCIAL, bornesPeriode, libellePeriode, type PeriodeStatistiques, type StatistiquesCommerciaux,
} from '../lib/statistiquesCommerciales';

// Résultat commercial du commercial (type COMMERCIAL ; App.tsx) : son plan, son relevé (« Mes commissions », I-3c-1), puis ses
// statistiques par période (I-3c-2, GET /api/stats/commerciaux, sa seule ligne) : CA et marge des affaires dont le fait
// générateur tombe dans les mois de commission de la période, commission = somme des montants dus de ces mois. La navigation
// part de la clé du mois de commission rendue par le serveur (le 1er du mois civil de la clé lui appartient toujours).
const ResultatCommercial = () => {
  const [period, setPeriod] = useState<PeriodeStatistiques>('month');
  const [ref, setRef] = useReferencePeriode();
  const [data, setData] = useState<StatistiquesCommerciaux | null>(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    // Une réponse dépassée (période changée, ou fuseau de la société lu entre-temps) est ignorée.
    let actuelle = true;
    apiFetch(`/stats/commerciaux?period=${period}&ref=${ref}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('refus'))))
      .then((donnees) => { if (actuelle) { setData(donnees); setErreur(false); } })
      .catch(() => { if (actuelle) { setData(null); setErreur(true); } });
    return () => { actuelle = false; };
  }, [period, ref]);

  const moi = data?.commerciaux?.[0] || null;
  const decaler = (sens: 1 | -1) => data && setRef(decalerReference(`${data.mois}-01`, period, sens));

  return (
    <div>
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-4 gap-4">
        <div>
          <h1 className="text-primary font-bold m-0 flex items-center gap-2"><TrendingUp size={24} /> Résultat Commercial</h1>
          <p className="text-sm text-muted mt-1">Votre plan commercial, vos commissions et vos affaires par période.</p>
        </div>
      </div>

      {/* Plan commercial du commercial (lot (i), I-1b) : la page n'est ouverte qu'au compte commercial (App.tsx). */}
      <MonPlanCommercial />

      {/* Relevé de commissions du commercial selon son plan (I-3c-1). */}
      <MesCommissions />

      <div className="card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex gap-1 bg-gray-100 p-1 rounded-lg w-fit">
            {(['month', 'quarter', 'year'] as PeriodeStatistiques[]).map((g) => (
              <button
                key={g}
                onClick={() => setPeriod(g)}
                className={`text-sm font-semibold px-3 py-1.5 rounded-md transition-colors ${period === g ? 'bg-white shadow-sm text-primary-dark' : 'text-gray-500 hover:text-gray-700'}`}
              >
                {g === 'month' ? 'Mois' : g === 'quarter' ? 'Trimestre' : 'Année'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg p-1.5">
            <button type="button" disabled={!data} onClick={() => decaler(-1)} className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-500" title="Période précédente">
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm font-semibold text-gray-700 px-2 whitespace-nowrap min-w-[10rem] text-center">
              {data ? libellePeriode(period, data.mois) : '…'}
            </span>
            <button type="button" disabled={!data} onClick={() => decaler(1)} className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-500" title="Période suivante">
              <ChevronRight size={16} />
            </button>
            <button type="button" onClick={() => setRef(null)} className="ml-1 text-xs font-semibold px-2 py-1.5 rounded-md hover:bg-gray-100 text-accent">
              Aujourd'hui
            </button>
          </div>
        </div>

        {erreur ? (
          <div role="alert" className="text-center py-16 text-red-600">Lecture de vos statistiques impossible.</div>
        ) : !data || !moi ? (
          <div className="text-center py-16 text-gray-400 italic">Chargement...</div>
        ) : (
          <>
            <p className="text-xs text-gray-500 mb-3">Mois de commission {bornesPeriode(data.periodStart, data.periodEnd)}.</p>
            <div className={`grid grid-cols-1 ${data.margeVisible ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-4 mb-4`}>
              <div className="bg-gray-50 rounded-xl border border-gray-100 p-5">
                <div className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-1">Chiffre d'affaires (période)</div>
                <div className="text-2xl font-black text-primary-dark">{fmtEuroCentime(moi.caTotal)}</div>
              </div>
              {data.margeVisible && moi.margeTotal != null && (
                <div className="bg-gray-50 rounded-xl border border-gray-100 p-5">
                  <div className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-1">Marge commerciale (période)</div>
                  <div className={`text-2xl font-black ${arrondiCentime(moi.margeTotal) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{fmtEuroCentime(moi.margeTotal)}</div>
                </div>
              )}
              <div className="bg-gray-50 rounded-xl border border-gray-100 p-5">
                <div className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-1">Commission (période)</div>
                <div className="text-2xl font-black text-purple-600">{fmtEuroCentime(moi.commissionTotal)}</div>
              </div>
            </div>
            <NotesPeriode stats={data} />
            <AffairesPeriode affaires={moi.affaires} margeVisible={data.margeVisible} libelleBaremeReduit={data.libelleBaremeReduit} renvoi={TEXTE_PARTS_COMMERCIAL} />
          </>
        )}
      </div>
    </div>
  );
};

export default ResultatCommercial;
