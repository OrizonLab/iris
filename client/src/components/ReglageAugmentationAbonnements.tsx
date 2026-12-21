import { useId, useState } from 'react';
import { apiFetch } from '../api';
import { valeurSaisie } from '../lib/mainOeuvre';
import { MOTIF_TAUX_REMISE } from '../lib/saisiesDecimales';
import { LIBELLE_AUGMENTATION, TITRE_TAUX_AUGMENTATION } from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Taux d'augmentation annuelle des abonnements (lot (k), K-4a ; NK-16, réponse de Nelson du 13-12-2026 : « un pourcentage a
// parametrer sera dans les parametre. Si 0 pas d'augmentation automatique » ; réponse du 21-12-2026, « Copié sur chaque
// contrat »). Rendu dans la section « Contrats récurrents » des réglages de l'administration, dans son propre formulaire, qui
// n'envoie que ce taux (PUT /api/parametres, comme les remises ; choix par défaut, à confirmer). Toujours renseigné (0 à
// l'installation : aucune augmentation) ; le serveur refuse le vide, un taux négatif ou d'au moins 100 %, et journalise le
// changement. Le taux est copié sur chaque abonnement à sa création : le changer ne touche aucun contrat existant (avis de
// l'expert-comptable du 21-12-2026, R-K4-1). Depuis K-4b, les prix sont augmentés chaque 1er janvier selon le taux de chaque
// contrat (réponse de Nelson du 21-12-2026, « Oui, les huit choix prudents »).
// ---------------------------------------------------------------------------
export default function ReglageAugmentationAbonnements({ valeur, onEnregistre }: {
  valeur: number | undefined; onEnregistre: (tauxAugmentationAbonnements: number) => void;
}) {
  const id = useId();
  const [taux, setTaux] = useState(valeurSaisie(valeur ?? null));
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');

  const enregistrer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setEnCours(true); setErreur(''); setSucces('');
    try {
      // Saisie envoyée telle que tapée (« 2,5 ») : le serveur lit la virgule et refuse le reste.
      const res = await apiFetch('/parametres', { method: 'PUT', body: JSON.stringify({ tauxAugmentationAbonnements: taux.trim() }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setErreur(data.error || 'Enregistrement de l’augmentation annuelle des abonnements impossible.');
      const enregistre = typeof data.tauxAugmentationAbonnements === 'number' ? data.tauxAugmentationAbonnements : Number(taux.replace(',', '.'));
      setTaux(valeurSaisie(enregistre));
      onEnregistre(enregistre);
      setSucces('Augmentation annuelle des abonnements enregistrée. Elle est copiée sur les prochains abonnements créés.');
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnCours(false);
    }
  };

  return <form aria-label={`${LIBELLE_AUGMENTATION} des abonnements`} onSubmit={enregistrer} className="mt-6 border-t pt-4 space-y-2">
    <h3 className="text-base font-semibold text-primary-dark m-0">{LIBELLE_AUGMENTATION} des abonnements</h3>
    {erreur && <p role="alert" className="text-red-600 m-0">{erreur}</p>}
    {succes && <p role="status" className="text-emerald-700 m-0">{succes}</p>}
    <label htmlFor={`${id}-taux`} className="block text-sm font-semibold text-gray-700">{LIBELLE_AUGMENTATION} des abonnements (%)</label>
    <input id={`${id}-taux`} type="text" inputMode="decimal" required pattern={MOTIF_TAUX_REMISE} title={TITRE_TAUX_AUGMENTATION}
      aria-describedby={`${id}-aide`} className="form-input w-40" value={taux} onChange={(e) => setTaux(e.target.value)} />
    <div id={`${id}-aide`} className="text-xs text-muted space-y-0.5">
      <p className="m-0">0 % : aucune augmentation. Ce taux est copié sur chaque abonnement à sa création, et chaque abonnement garde le sien, modifiable depuis sa fiche avec un motif.</p>
      <p className="m-0">Le changer ne touche aucun contrat existant. Les contrats de maintenance ne sont pas concernés.</p>
      <p className="m-0">Chaque 1er janvier, Iris augmente, du taux propre à chaque abonnement actif, le prix unitaire hors taxes des lignes sans date de fin commencées douze mois au moins avant cette date, au centime le plus proche ; aucune facture émise n’est modifiée. Un taux ne s’applique que si le contrat signé, ou les conditions générales acceptées par le client, prévoit l’augmentation. La liste « Augmentations à venir » des contrats récurrents les montre à l’avance.</p>
    </div>
    <button type="submit" className="btn btn-primary" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer le taux'}</button>
  </form>;
}
