import { useState } from 'react';
import { apiFetch } from '../api';
import { SaisieLigneContrat } from './SaisieLigneContrat';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import { fmtEuroCentime } from '../lib/formats';
import {
  corpsLigne, finDeLigne, jourDe, LIBELLES_NATURE, libellePeriodicite, ligneVide, prixUnitaireLisible, quantiteLisible, remiseLisible, tvaLisible,
  type ContexteLigne, type LigneContratRecurrent, type LigneSaisie,
} from '../lib/contratsRecurrents';

// Règle d'usage de la correction du texte (R-K5-4, 4e point, étendu par #1171) : réponse de Nelson du 02-01-2027, « Règle d'usage
// écrite » (« L'aide et le guide disent qu'une correction change l'écriture seule ; changer ce qui est vendu demande l'accord du
// client et un devis signé. ») ; texte de l'expert-comptable (N-1171-1), « un nouveau devis signé » au lieu d'« une nouvelle
// version signée du devis » (un devis converti ne se révise plus). Affichée pour tout contrat (choix par défaut, à confirmer).
const REGLE_USAGE_CORRECTION = 'La correction change la façon d’écrire la prestation, jamais la prestation elle-même : pour changer ce qui est vendu (autre prestation, autre unité de mesure), il faut l’accord du client, et, pour un contrat issu d’un devis signé, un nouveau devis signé.';
const REFUS_MOTIF = `Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`;

// Envoi d'une écriture : renvoie le message du serveur en cas de refus, rien en cas de succès.
async function envoyer(chemin: string, corps: Record<string, unknown>, method: 'POST' | 'PATCH' = 'POST'): Promise<string | null> {
  try {
    const reponse = await apiFetch(chemin, { method, body: JSON.stringify(corps) });
    if (reponse.ok) return null;
    const data = await reponse.json().catch(() => ({}));
    return data?.error || 'Enregistrement impossible.';
  } catch {
    return 'Impossible de joindre le serveur.';
  }
}

// ---------------------------------------------------------------------------
// Lignes de prix de la fiche d'un contrat récurrent (lot (k), écran K-1a-3) : chaque ligne telle que saisie
// (prix unitaire HT « par mois » ou « par an », jamais multiplié ni converti) ; sur un contrat actif, ajout et
// clôture d'une ligne, chacun avec un motif. On ne réécrit pas une ligne : un changement de prix se fait en
// clôturant la ligne la veille et en en ajoutant une nouvelle. La date de fin est le dernier jour couvert,
// inclus ; la veille du début retire une ligne saisie par erreur. Exception (réserve R-1168-1 ; réponse de Nelson du
// 02-01-2027, « Corriger le seul texte de la ligne ») : la désignation et l'unité d'une ligne se corrigent, avec un motif,
// sur un contrat actif ou terminé, ligne close comprise (propriété texteCorrigeable, distincte de modifiable).
// Abonnement (correctif des montants du 05-12-2026, « L'écran montre toujours trois chiffres ») : pour chaque ligne, le prix
// mensuel de base, le prix de la période, l'équivalent par mois et la remise affichée, tels que les rend la fiche du
// serveur ; montrés aussi quand ils sont égaux (mensuel ou non remisable), par ligne et non pour le total (choix
// d'affichage par défaut, à confirmer) ; remise « — » quand la base est nulle. Une ligne « par an » d'abonnement déjà en
// base (données de test) n'en a pas : « — ».
// ---------------------------------------------------------------------------
export function LignesContratRecurrent({ contratId, lignes, modifiable, onModifie, aujourdhui, contratAnnule = false, contexte, texteCorrigeable = false }: {
  contratId: string; lignes: LigneContratRecurrent[]; modifiable: boolean; onModifie: () => void; aujourdhui?: string; contratAnnule?: boolean;
  contexte?: ContexteLigne; texteCorrigeable?: boolean;
}) {
  const [ajout, setAjout] = useState<LigneSaisie | null>(null);
  const [motifAjout, setMotifAjout] = useState('');
  const [cloture, setCloture] = useState<{ ligne: LigneContratRecurrent; dateFin: string; motif: string } | null>(null);
  const [correction, setCorrection] = useState<{ ligne: LigneContratRecurrent; designation: string; unite: string; motif: string } | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const base = `/contrats-recurrents/${encodeURIComponent(contratId)}/lignes`;

  const ajouter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ajout) return;
    const motif = motifInterventionValide(motifAjout);
    if (!motif) { setErreur(REFUS_MOTIF); return; }
    setEnvoi(true);
    const refus = await envoyer(base, { ...corpsLigne(ajout, contexte), motif });
    setEnvoi(false);
    if (refus) { setErreur(refus); return; }
    setAjout(null); setMotifAjout(''); setErreur(''); onModifie();
  };

  const cloturer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloture) return;
    const motif = motifInterventionValide(cloture.motif);
    if (!motif) { setErreur(REFUS_MOTIF); return; }
    setEnvoi(true);
    const refus = await envoyer(`${base}/${encodeURIComponent(cloture.ligne.id)}/cloture`, { dateFin: cloture.dateFin, motif });
    setEnvoi(false);
    if (refus) { setErreur(refus); return; }
    setCloture(null); setErreur(''); onModifie();
  };

  const corriger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correction) return;
    const motif = motifInterventionValide(correction.motif);
    if (!motif) { setErreur(REFUS_MOTIF); return; }
    setEnvoi(true);
    const refus = await envoyer(`${base}/${encodeURIComponent(correction.ligne.id)}/texte`,
      { designation: correction.designation, unite: correction.unite.trim() === '' ? null : correction.unite, motif }, 'PATCH');
    setEnvoi(false);
    if (refus) { setErreur(refus); return; }
    setCorrection(null); setErreur(''); onModifie();
  };

  const abonnement = contexte?.type === 'ABONNEMENT';
  const actions = modifiable || texteCorrigeable;
  const periode = contexte ? libellePeriodicite(Number(contexte.periodiciteFacturationMois)).toLowerCase() : '';
  const montant = (v: number | null | undefined) => (v === null || v === undefined ? '—' : fmtEuroCentime(v));

  return <section className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
    <h2 className="font-semibold text-gray-900 m-0">Lignes de prix</h2>
    {lignes.length === 0 ? <p className="text-sm text-gray-500 m-0">Aucune ligne.</p> : <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-gray-600 border-b">
          <th className="py-2 pr-3">Désignation</th><th className="py-2 pr-3">Nature</th><th className="py-2 pr-3">Quantité</th>
          <th className="py-2 pr-3">Prix unitaire HT</th>{abonnement && <th className="py-2 pr-3">Prix de la ligne HT</th>}
          <th className="py-2 pr-3">TVA</th><th className="py-2 pr-3">Début</th><th className="py-2 pr-3">Fin</th>
          {actions && <th className="py-2"><span className="sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>{lignes.map((l) => (
          <tr key={l.id} className="border-b last:border-0 align-top">
            <td className="py-2 pr-3">{l.designation}{l.reference && <span className="block text-xs text-gray-500">Réf. {l.reference}</span>}</td>
            <td className="py-2 pr-3">{LIBELLES_NATURE[l.nature]}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{quantiteLisible(l)}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{prixUnitaireLisible(l)}</td>
            {abonnement && <td className="py-2 pr-3"><dl className="m-0 space-y-0.5">
              <div><dt className="inline text-gray-500">Prix mensuel de base : </dt><dd className="inline m-0 whitespace-nowrap">{montant(l.prixMensuelBase)}</dd></div>
              <div><dt className="inline text-gray-500">Prix de la période ({periode}) : </dt><dd className="inline m-0 whitespace-nowrap">{montant(l.prixPeriode)}{l.prixPeriodeHt !== null && <span className="text-gray-500"> (prix saisi : {fmtEuroCentime(l.prixPeriodeHt)} par unité)</span>}</dd></div>
              <div><dt className="inline text-gray-500">Équivalent par mois : </dt><dd className="inline m-0 whitespace-nowrap">{montant(l.equivalentMensuel)}</dd></div>
              <div><dt className="inline text-gray-500">Remise : </dt><dd className="inline m-0 whitespace-nowrap">{remiseLisible(l.remiseAffichee)}</dd></div>
            </dl></td>}
            <td className="py-2 pr-3 whitespace-nowrap">{tvaLisible(l.tauxTva)}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{jourDe(l.dateDebut)}</td>
            <td className="py-2 pr-3">{finDeLigne(l, { aujourdhui, contratAnnule })}</td>
            {actions && <td className="py-2"><div className="flex flex-wrap gap-2">
              {modifiable && !l.dateFin && <button type="button" className="btn btn-secondary" onClick={() => { setCloture({ ligne: l, dateFin: '', motif: '' }); setCorrection(null); setErreur(''); }}>Clôturer la ligne</button>}
              {texteCorrigeable && <button type="button" className="btn btn-secondary" onClick={() => { setCorrection({ ligne: l, designation: l.designation, unite: l.unite ?? '', motif: '' }); setCloture(null); setErreur(''); }}>Corriger le texte</button>}
            </div></td>}
          </tr>))}</tbody>
      </table>
    </div>}
    {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
    {modifiable && cloture && <form onSubmit={cloturer} className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2">
      <h3 className="font-medium m-0">Clôturer la ligne « {cloture.ligne.designation} »</h3>
      <p className="text-sm text-gray-600 m-0">La date de fin est le dernier jour couvert, inclus. La veille de la date de début ({jourDe(cloture.ligne.dateDebut)}) retire une ligne saisie par erreur, sans aucun jour couvert.</p>
      <label className="text-sm text-gray-700 block">Date de fin (JJ-MM-AAAA)
        <input required inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={cloture.dateFin} onChange={(e) => setCloture({ ...cloture, dateFin: e.target.value })} />
      </label>
      <label className="text-sm text-gray-700 block">Motif (obligatoire)
        <input className="form-input mt-1" value={cloture.motif} onChange={(e) => setCloture({ ...cloture, motif: e.target.value })} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Clôture…' : 'Clôturer la ligne'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={() => setCloture(null)}>Fermer</button>
      </div>
    </form>}
    {texteCorrigeable && correction && <form onSubmit={corriger} className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2">
      <h3 className="font-medium m-0">Corriger le texte de la ligne « {correction.ligne.designation} »</h3>
      <p className="text-sm text-gray-600 m-0">Seules la désignation et l’unité changent, pour les factures à venir. L’unité ne s’imprime que dans la désignation, quand la quantité n’est pas 1. Les factures émises gardent leur texte, et un brouillon déjà créé aussi : abandonnez-le depuis l’écran Factures, puis recréez-le (la facturation automatique ne reprend pas une période abandonnée).</p>
      <p className="text-sm text-gray-600 m-0">{REGLE_USAGE_CORRECTION}</p>
      <label className="text-sm text-gray-700 block">Désignation
        <input required maxLength={500} className="form-input mt-1" value={correction.designation} onChange={(e) => setCorrection({ ...correction, designation: e.target.value })} />
      </label>
      <label className="text-sm text-gray-700 block">Unité (facultative)
        <input maxLength={40} className="form-input mt-1" value={correction.unite} onChange={(e) => setCorrection({ ...correction, unite: e.target.value })} />
      </label>
      <label className="text-sm text-gray-700 block">Motif (obligatoire)
        <input className="form-input mt-1" value={correction.motif} onChange={(e) => setCorrection({ ...correction, motif: e.target.value })} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Correction…' : 'Corriger le texte'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={() => setCorrection(null)}>Fermer</button>
      </div>
    </form>}
    {modifiable && (ajout
      ? <form onSubmit={ajouter} className="space-y-2">
        <SaisieLigneContrat ligne={ajout} onChange={setAjout} contexte={contexte} />
        <label className="text-sm text-gray-700 block">Motif de l’ajout (obligatoire)
          <input className="form-input mt-1" value={motifAjout} onChange={(e) => setMotifAjout(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Ajout…' : 'Ajouter la ligne'}</button>
          <button type="button" disabled={envoi} className="btn btn-secondary" onClick={() => { setAjout(null); setErreur(''); }}>Fermer</button>
        </div>
      </form>
      : <button type="button" className="btn btn-secondary" onClick={() => { setAjout(ligneVide()); setCloture(null); setCorrection(null); setErreur(''); }}>Ajouter une ligne</button>)}
  </section>;
}
