import { useState } from 'react';
import { apiFetch } from '../../api';
import { messageRefus } from '../../lib/appelServeur';
import { formatCompanyDateTime, jourCivilEntrepriseIso, jourFrancais } from '../../lib/dateFormatting';
import { fmtEuroCentime } from '../../lib/formats';
import {
  TEXTE_MOIS_ORIGINE_INVALIDE, TEXTE_PRESCRIPTION, TEXTE_RETENUE, aRegularisationNegative, chantiersDuReleve, cleDuMoisSaisi, libelleMois,
  type RegularisationLue, type ReleveCommercial,
} from '../../lib/commissions';

// Régularisations d'un relevé de commissions (lot (i), sous-lots I-3a et I-3b ; cadrage d'I-3, version 2, #1080). En lecture pour
// tous les lecteurs du relevé ; au mois ouvert, le super administrateur saisit et annule (POST /api/commissions/regularisations,
// POST …/:id/annulation), avec les aides du serveur et ses alertes (R-1104-3 a, c, d ; R-1106-2 f). Les refus du serveur
// s'affichent tels quels ; une écriture réussie suivie d'une relecture impossible le dit (N4 de l'audit des droits de #1110).

export type EditionRegularisations = { aides: string[]; recharger: () => Promise<void> };
type Retour = { erreur?: string; alerte?: string; message?: string };

async function relire(recharger: () => Promise<void>, fait: string): Promise<Retour> {
  try {
    await recharger();
    return { message: fait };
  } catch {
    return { erreur: `${fait} La relecture du relevé a échoué : rechargez la page.` };
  }
}

function Annulation({ regularisation, edition, retour }: { regularisation: RegularisationLue; edition: EditionRegularisations; retour: (r: Retour) => void }) {
  const [ouverte, setOuverte] = useState(false);
  const [motif, setMotif] = useState('');
  const [enCours, setEnCours] = useState(false);
  if (!ouverte) {
    return <button type="button" className="text-xs font-semibold text-red-700 hover:underline ml-2" onClick={() => setOuverte(true)}>Annuler</button>;
  }
  const confirmer = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnCours(true);
    try {
      const res = await apiFetch(`/commissions/regularisations/${regularisation.id}/annulation`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ motif }),
      });
      if (!res.ok) {
        retour({ erreur: await messageRefus(res, 'Annulation de la régularisation impossible.') });
        return;
      }
      const corps = (await res.json()) as { alerte?: string | null };
      const lu = await relire(edition.recharger, 'Régularisation annulée.');
      retour({ ...lu, alerte: corps.alerte ?? undefined });
    } catch {
      retour({ erreur: 'Annulation de la régularisation impossible.' });
    } finally {
      setEnCours(false);
    }
  };
  return (
    <form onSubmit={confirmer} className="mt-1 flex flex-wrap items-center gap-2">
      <label className="text-xs text-gray-700">
        Motif de l’annulation{' '}
        <input className="form-input text-xs" required maxLength={500} value={motif} onChange={(e) => setMotif(e.target.value)} />
      </label>
      <button type="submit" className="btn text-xs" disabled={enCours}>Confirmer l’annulation</button>
      <button type="button" className="text-xs text-gray-500 hover:underline" onClick={() => setOuverte(false)}>Abandonner</button>
    </form>
  );
}

function Saisie({ releve, fuseau, edition, retour }: { releve: ReleveCommercial; fuseau: string; edition: EditionRegularisations; retour: (r: Retour) => void }) {
  const vide = () => ({ montant: '', motif: '', jour: jourFrancais(jourCivilEntrepriseIso(fuseau)), chantierId: '', moisOrigine: '' });
  const [champs, setChamps] = useState(vide);
  const [enCours, setEnCours] = useState(false);
  const chantiers = chantiersDuReleve(releve);
  const changer = (cle: keyof ReturnType<typeof vide>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setChamps({ ...champs, [cle]: e.target.value });
  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const moisOrigine = cleDuMoisSaisi(champs.moisOrigine);
    if (moisOrigine === undefined) {
      retour({ erreur: TEXTE_MOIS_ORIGINE_INVALIDE });
      return;
    }
    setEnCours(true);
    try {
      const res = await apiFetch('/commissions/regularisations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commercialId: releve.commercial.id, montant: champs.montant.trim(), motif: champs.motif, jour: champs.jour.trim(),
          chantierId: champs.chantierId || null, moisOrigine,
        }),
      });
      if (!res.ok) {
        retour({ erreur: await messageRefus(res, 'Saisie de la régularisation impossible.') });
        return;
      }
      const corps = (await res.json()) as { alerte?: string | null };
      setChamps(vide());
      const lu = await relire(edition.recharger, 'Régularisation enregistrée.');
      retour({ ...lu, alerte: corps.alerte ?? undefined });
    } catch {
      retour({ erreur: 'Saisie de la régularisation impossible.' });
    } finally {
      setEnCours(false);
    }
  };
  return (
    <details className="mt-3 rounded border border-gray-200 p-2">
      <summary className="cursor-pointer text-sm font-semibold text-gray-700">Saisir une régularisation</summary>
      <div className="mt-2 space-y-1 text-xs text-gray-600" role="note">
        {edition.aides.map((a) => <p key={a}>{a}</p>)}
        <p>{TEXTE_RETENUE}</p>
        <p>{TEXTE_PRESCRIPTION}</p>
      </div>
      <form onSubmit={enregistrer} className="mt-3 grid gap-2 sm:grid-cols-2 text-sm">
        <label className="flex flex-col gap-1">
          Montant (positif ou négatif, en euros)
          <input className="form-input" required inputMode="decimal" placeholder="-50,00" value={champs.montant} onChange={changer('montant')} />
        </label>
        <label className="flex flex-col gap-1">
          Date de la régularisation
          <input className="form-input" required inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" value={champs.jour} onChange={changer('jour')} />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          Motif
          <textarea className="form-input" required maxLength={500} rows={2} value={champs.motif} onChange={changer('motif')} />
        </label>
        <label className="flex flex-col gap-1">
          Chantier (facultatif)
          <select className="form-input" value={champs.chantierId} onChange={changer('chantierId')}>
            <option value="">Aucun</option>
            {chantiers.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Mois d’origine (facultatif, mois arrêté ou réputé arrêté)
          <input className="form-input" inputMode="numeric" placeholder="MM-AAAA" value={champs.moisOrigine} onChange={changer('moisOrigine')} />
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className="btn btn-primary" disabled={enCours}>Enregistrer la régularisation</button>
        </div>
      </form>
    </details>
  );
}

export function RegularisationsReleve({ releve, fuseau, note, edition }: {
  releve: ReleveCommercial; fuseau: string; note?: string; edition?: EditionRegularisations;
}) {
  const [retour, setRetour] = useState<Retour>({});
  if (!releve.regularisations.length && !edition) return null;
  return (
    <>
      <h4 className="text-sm font-bold text-gray-700 mt-5 mb-2">Régularisations</h4>
      {!releve.regularisations.length && <p className="text-gray-400 italic">Aucune régularisation ce mois-ci.</p>}
      <ul className="space-y-1">
        {releve.regularisations.map((g) => (
          <li key={g.id} className={g.annulation ? 'text-gray-400' : 'text-gray-700'}>
            <span className="whitespace-nowrap font-semibold">{fmtEuroCentime(g.montant)}</span>{g.annulation && ' (annulée, non comptée)'} le {jourFrancais(g.jour)} : {g.motif}
            {g.moisOrigine && <> (mois d’origine {libelleMois(g.moisOrigine)})</>}
            {g.chantier && <> ; chantier {g.chantier.nom}</>}
            <span className="text-xs text-gray-400"> ; saisie par {g.auteur} le {formatCompanyDateTime(g.creeLe, fuseau)}</span>
            {g.annulation && <div className="text-xs">Annulée par {g.annulation.par} le {formatCompanyDateTime(g.annulation.le, fuseau)} : {g.annulation.motif}</div>}
            {edition && !g.annulation && !g.figee && <Annulation regularisation={g} edition={edition} retour={setRetour} />}
          </li>
        ))}
      </ul>
      {note && aRegularisationNegative(releve) && <p role="note" className="text-xs text-gray-500 mt-2">{note}</p>}
      {retour.erreur && <p role="alert" className="text-xs text-red-600 mt-2">{retour.erreur}</p>}
      {retour.alerte && <p role="alert" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 mt-2">{retour.alerte}</p>}
      {retour.message && <p role="status" className="text-xs text-emerald-700 mt-2">{retour.message}</p>}
      {edition && <Saisie releve={releve} fuseau={fuseau} edition={edition} retour={setRetour} />}
    </>
  );
}
