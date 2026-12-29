import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Award } from 'lucide-react';
import { apiFetch } from '../api';
import { decalerReference } from '../lib/dateFormatting';
import { useReferencePeriode } from '../lib/referencePeriode';
import { AffairesPeriode } from '../components/AffairesPeriode';
import { NotesPeriode } from '../components/NotesPeriode';
import { arrondiCentime } from '../lib/montants';
import { fmtEuroCentime } from '../lib/formats';
import {
  TEXTE_PARTS_ADMINISTRATION, bornesPeriode, libellePeriode, type LigneStatistiques, type PeriodeStatistiques, type StatistiquesCommerciaux,
} from '../lib/statistiquesCommerciales';

// Suivi des commerciaux, réservé à l'administration (PrivateRoute requiredRole ; serveur : GET /api/stats/commerciaux rend toutes
// les lignes à l'administration seule). Depuis I-3c-2 (lot (i)) : CA et marge des affaires dont le fait générateur tombe dans les
// mois de commission de la période (réponse de Nelson du 29-12-2026, « Ceux des affaires du mois »), lus à la date de lecture ;
// commission = somme des montants dus de ces mois (arrêtés : relevé figé ; ouvert : calcul indicatif ; réputé arrêté : 0,00 €).
// La case « Encaissé » ne compte plus dans ces chiffres (règle 11 du cadrage du lot (i)) : elle quitte cette page (choix 6 du
// cadrage d'I-3c-2) et reste sur la fiche du chantier. Le détail des parts est dans le relevé de l'écran « Commissions ».
const MesCommerciaux = () => {
  const [stats, setStats] = useState<StatistiquesCommerciaux | null>(null);
  const [erreur, setErreur] = useState(false);
  const [period, setPeriod] = useState<PeriodeStatistiques>('month');
  const [ref, setRef] = useReferencePeriode();
  // Seule la dernière demande s'affiche : une réponse dépassée (période changée, ou fuseau de la société lu entre-temps) est ignorée.
  const requete = useRef(0);
  const [ouvert, setOuvert] = useState<string | null>(null);

  useEffect(() => {
    const numero = ++requete.current;
    apiFetch(`/stats/commerciaux?period=${period}&ref=${ref}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('refus'))))
      .then((donnees) => { if (numero === requete.current) { setStats(donnees); setErreur(false); } })
      .catch(() => { if (numero === requete.current) { setStats(null); setErreur(true); } });
  }, [period, ref]);

  const commerciaux: LigneStatistiques[] = stats?.commerciaux ?? [];
  const decaler = (sens: 1 | -1) => stats && setRef(decalerReference(`${stats.mois}-01`, period, sens));

  return (
    <div>
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 mb-6 bg-white p-4 rounded-xl shadow-sm border border-gray-100">
        <div>
          <h1 className="text-2xl font-bold text-primary-dark m-0 flex items-center gap-2"><Award size={22} /> Mes Commerciaux</h1>
          <p className="text-sm text-muted mt-1">
            Classés par chiffre d'affaires de la période (mois de commission, trimestre ou année, navigable). Visible uniquement par les administrateurs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
          <div className="flex gap-1 bg-gray-100 p-1 rounded-lg w-fit">
            {(['month', 'quarter', 'year'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setPeriod(g)}
                className={`text-sm font-semibold px-3 py-1.5 rounded-md transition-colors ${period === g ? 'bg-white shadow-sm text-primary-dark' : 'text-gray-500 hover:text-gray-700'}`}
              >
                {g === 'month' ? 'Mois' : g === 'quarter' ? 'Trimestre' : 'Année'}
              </button>
            ))}
          </div>
          {/* Sur un téléphone étroit, le libellé se replie pour garder ‹ › sur la même ligne. */}
          <div className="flex max-w-full items-center gap-2 bg-white border border-gray-200 rounded-lg p-1.5">
            <button type="button" disabled={!stats} onClick={() => decaler(-1)} className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-500 font-bold" title="Période précédente">‹</button>
            <span className="min-w-0 flex-1 text-center text-sm font-semibold text-gray-700 px-2 sm:flex-none sm:whitespace-nowrap">
              {stats ? libellePeriode(period, stats.mois) : '…'}
            </span>
            <button type="button" disabled={!stats} onClick={() => decaler(1)} className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-500 font-bold" title="Période suivante">›</button>
            <button type="button" onClick={() => setRef(null)} className="ml-1 text-xs font-semibold px-2 py-1.5 rounded-md hover:bg-gray-100 text-accent">Aujourd'hui</button>
          </div>
        </div>
      </div>

      {erreur ? (
        <div role="alert" className="card text-center py-12 text-red-600">Lecture des statistiques impossible.</div>
      ) : !stats ? (
        <div className="card text-center py-12 text-gray-400 italic">Chargement...</div>
      ) : (
        <>
          <p className="text-xs text-gray-500 mb-1">Mois de commission {bornesPeriode(stats.periodStart, stats.periodEnd)}.</p>
          <NotesPeriode stats={stats} />
          {commerciaux.length === 0 ? (
            <div className="card text-center py-12 text-gray-400 italic">
              Aucun commercial enregistré (menu Administration &gt; Utilisateurs pour en autoriser un).
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {commerciaux.map((c, i) => {
                const deplie = ouvert === c.id;
                return (
                  <div key={c.id} className="bg-white rounded-xl shadow-sm border border-gray-100 p-5">
                    <button
                      type="button"
                      aria-expanded={deplie}
                      className="w-full text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                      onClick={() => setOuvert(deplie ? null : c.id)}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-gray-100 text-gray-500 font-bold text-sm flex items-center justify-center shrink-0">#{i + 1}</div>
                        <div className="min-w-0">
                          <div className="font-bold text-gray-800 break-words">{c.name}{!c.actif && <span className="ml-2 text-xs font-normal text-gray-400">(désactivé)</span>}</div>
                          <div className="text-xs text-muted break-all">{c.email ? `${c.email} · ` : ''}{c.nbAffaires} affaire{c.nbAffaires > 1 ? 's' : ''}</div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="text-right">
                          <div className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">CA</div>
                          <div className="font-bold text-gray-800">{fmtEuroCentime(c.caTotal)}</div>
                        </div>
                        {stats.margeVisible && c.margeTotal != null && (
                          <div className="text-right">
                            <div className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Marge</div>
                            <div className={`font-bold ${arrondiCentime(c.margeTotal) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{fmtEuroCentime(c.margeTotal)}</div>
                          </div>
                        )}
                        <div className="text-right">
                          <div className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Commission</div>
                          <div className="font-bold text-purple-600">{fmtEuroCentime(c.commissionTotal)}</div>
                        </div>
                        <span className="text-gray-400 text-xs" aria-hidden="true">{deplie ? '▲' : '▼'}</span>
                      </div>
                    </button>

                    {deplie && (
                      <div className="mt-4 pt-4 border-t border-gray-100">
                        <AffairesPeriode affaires={c.affaires} margeVisible={stats.margeVisible} libelleBaremeReduit={stats.libelleBaremeReduit} renvoi={TEXTE_PARTS_ADMINISTRATION} />
                        <Link to="/commissions" className="text-xs font-semibold text-accent hover:underline">Ouvrir l’écran « Commissions »</Link>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default MesCommerciaux;
