import { useState } from 'react';
import { apiFetch } from '../api';
import type { ReglagesPaiement } from '../lib/echeancePaiement';

// ---------------------------------------------------------------------------
// Échéance de paiement des factures (lot « paramètres de facturation » ; réponses de Nelson du 13-12-2026 : RC-17
// « 30jours par defaut mais reste parametrable », QN-4 « avertissement parametrable », seuil vide à l'installation) :
//  - le délai de paiement par défaut, en jours après la date de la facture, préremplit l'échéance de paiement d'une
//    nouvelle facture ; toujours renseigné, de 0 à 365 jours (30 à l'installation) ;
//  - le seuil d'avertissement : au-delà de ce nombre de jours entre la date de la facture et l'échéance, l'écran avertit
//    sans rien refuser ; vide, aucun avertissement.
// Leur propre formulaire, qui n'envoie que ces deux réglages (PUT /api/parametres) ; le serveur les contrôle et journalise
// chaque changement. Sans effet sur les factures existantes.
// ---------------------------------------------------------------------------
export function ReglageEcheancePaiement({ delaiPaiementJours, seuilEcheancePaiementJours, onEnregistre }: ReglagesPaiement & {
  onEnregistre: (reglages: ReglagesPaiement) => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');

  const enregistrer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formulaire = new FormData(event.currentTarget);
    const delai = String(formulaire.get('delaiPaiementJours') ?? '').trim();
    const seuil = String(formulaire.get('seuilEcheancePaiementJours') ?? '').trim();
    setEnCours(true); setErreur(''); setSucces('');
    try {
      const res = await apiFetch('/parametres', { method: 'PUT', body: JSON.stringify({ delaiPaiementJours: delai, seuilEcheancePaiementJours: seuil }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setErreur(data.error || 'Enregistrement des réglages de l’échéance de paiement impossible.');
      const reglages = { delaiPaiementJours: data.delaiPaiementJours, seuilEcheancePaiementJours: data.seuilEcheancePaiementJours ?? null };
      onEnregistre(reglages);
      setSucces(reglages.seuilEcheancePaiementJours === null
        ? `Délai de paiement par défaut : ${reglages.delaiPaiementJours} ${reglages.delaiPaiementJours <= 1 ? 'jour' : 'jours'}. Aucun seuil d’avertissement.`
        : `Délai de paiement par défaut : ${reglages.delaiPaiementJours} ${reglages.delaiPaiementJours <= 1 ? 'jour' : 'jours'}. Seuil d’avertissement : ${reglages.seuilEcheancePaiementJours} ${reglages.seuilEcheancePaiementJours <= 1 ? 'jour' : 'jours'}.`);
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnCours(false);
    }
  };

  return <section aria-labelledby="titre-echeance-paiement" className="card mb-4">
    <h2 id="titre-echeance-paiement" className="mb-2 text-primary-dark">Échéance de paiement des factures</h2>
    <div className="text-sm text-muted mb-4 space-y-1">
      <p className="m-0">Le délai de paiement par défaut préremplit l’échéance de paiement d’une nouvelle facture, à la date de la facture plus ce délai (jours comptés à partir de la date de la facture) ; il doit correspondre aux conditions de paiement de vos CGV (Mentions &amp; CGV), délai et point de départ compris. Sans effet sur les factures existantes.</p>
      <p className="m-0">Au-delà du seuil d’avertissement, l’écran le signale sans rien refuser ; vide, aucun avertissement. À régler après relecture des délais légaux (article L441-10 du Code de commerce) avec votre cabinet comptable.</p>
    </div>
    {erreur && <p role="alert" className="text-red-600 mb-2">{erreur}</p>}
    {succes && <p role="status" className="text-emerald-700 mb-2">{succes}</p>}
    <form key={`${delaiPaiementJours}-${seuilEcheancePaiementJours ?? ''}`} onSubmit={enregistrer} className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <label className="text-sm font-semibold text-gray-700">Délai de paiement par défaut (jours)
        <input name="delaiPaiementJours" type="text" inputMode="numeric" required pattern="\d{1,3}" title="Un nombre entier de jours, de 0 à 365." defaultValue={delaiPaiementJours} className="form-input mt-1 w-40" />
      </label>
      <label className="text-sm font-semibold text-gray-700">Seuil d’avertissement de l’échéance de paiement (jours)
        <input name="seuilEcheancePaiementJours" type="text" inputMode="numeric" pattern="\d{1,3}" title="Un nombre entier de jours, de 0 à 365, ou vide pour ne pas avertir." defaultValue={seuilEcheancePaiementJours ?? ''} className="form-input mt-1 w-40" placeholder="Vide : aucun" />
      </label>
      <button type="submit" className="btn btn-primary" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer les réglages'}</button>
    </form>
  </section>;
}
