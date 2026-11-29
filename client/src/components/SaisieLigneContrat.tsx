import { useEffect, useId, useRef, useState } from 'react';
import { apiFetch } from '../api';
import type { FicheCatalogueDevis } from '../lib/catalogueDevis';
import { LIBELLES_FAMILLES, MOTIF_PRIX_DEVIS, MOTIF_QUANTITE_DEVIS, MOTIF_TVA_DEVIS, TITRE_PRIX_DEVIS, TITRE_QUANTITE_DEVIS, TITRE_TVA_DEVIS } from '../lib/catalogueDevis';
import { fichesProposables, ligneDepuisFiche, LIBELLES_NATURE, LIBELLES_PERIODE_PRIX, type LigneSaisie } from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Saisie d'une ligne de prix d'un contrat récurrent (lot (k), écran K-1a-3), à la création du contrat comme à
// l'ajout d'une ligne. Aucun champ n'est prérempli (lecture retenue de « pas de valeurs par defaut ») : nature, quantité, prix unitaire
// HT, base du prix (par mois ou par an), taux de TVA et date de début se saisissent. La reprise d'une fiche du
// catalogue (par la recherche des devis) ne copie que la désignation, l'unité et la nature (déduite de la famille,
// verrouillée tant que la ligne y reste liée) ; la référence, recopiée par le serveur, est seulement affichée. Une
// main d'œuvre n'est pas proposée. Le prix de vente d'une fiche n'est pas repris : ce n'est pas un prix
// d'abonnement. Si la recherche est refusée (droit des devis), la saisie libre reste possible.
// ---------------------------------------------------------------------------
export function SaisieLigneContrat({ ligne, onChange, onRetirer }: {
  ligne: LigneSaisie; onChange: (ligne: LigneSaisie) => void; onRetirer?: () => void;
}) {
  const idBase = useId();
  const [recherche, setRecherche] = useState('');
  const [fiches, setFiches] = useState<FicheCatalogueDevis[] | null>(null);
  const [erreurCatalogue, setErreurCatalogue] = useState('');
  const [mainsOeuvreEcartees, setMainsOeuvreEcartees] = useState(false);
  const requete = useRef(0);
  const champ = (cle: keyof LigneSaisie, valeur: string) => onChange({ ...ligne, [cle]: valeur });

  useEffect(() => {
    const q = recherche.trim();
    const numero = ++requete.current;
    if (!q) { setFiches(null); setErreurCatalogue(''); return; }
    const minuteur = window.setTimeout(async () => {
      try {
        const reponse = await apiFetch(`/devis/catalogue?q=${encodeURIComponent(q)}`);
        const data = await reponse.json().catch(() => null);
        if (!reponse.ok) throw new Error(data?.error || 'Recherche dans le catalogue impossible.');
        if (numero === requete.current) {
          const proposables = fichesProposables(data as FicheCatalogueDevis[]);
          setFiches(proposables); setMainsOeuvreEcartees(proposables.length < (data as FicheCatalogueDevis[]).length); setErreurCatalogue('');
        }
      } catch (e) {
        if (numero === requete.current) setErreurCatalogue(e instanceof Error ? e.message : 'Recherche dans le catalogue impossible.');
      }
    }, 250);
    return () => window.clearTimeout(minuteur);
  }, [recherche]);

  const reprendre = (fiche: FicheCatalogueDevis) => { onChange(ligneDepuisFiche(ligne, fiche)); setRecherche(''); setFiches(null); };

  return (
    <fieldset className="rounded-lg border border-gray-200 bg-white p-3 space-y-2 min-w-0">
      <legend className="px-1 text-sm font-medium text-gray-700">Ligne de prix</legend>
      <div className="space-y-1">
        <label htmlFor={`${idBase}-catalogue`} className="text-sm text-gray-700">Reprendre une fiche du catalogue (facultatif)</label>
        <input id={`${idBase}-catalogue`} className="form-input" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Rechercher par nom ou référence" />
        {erreurCatalogue && <p role="alert" className="text-sm text-amber-700 m-0">{erreurCatalogue} La ligne peut être saisie librement.</p>}
        {fiches && (fiches.length === 0
          ? <p className="text-sm text-gray-500 m-0">{mainsOeuvreEcartees ? 'Aucune fiche proposée : une main d’œuvre ne se reprend pas sur une ligne de contrat.' : 'Aucune fiche trouvée.'}</p>
          : <ul className="divide-y rounded border text-sm">{fiches.map((f) => (
            <li key={`${f.famille}-${f.id}`}><button type="button" className="w-full text-left px-3 py-2 hover:bg-gray-50" onClick={() => reprendre(f)}>
              {f.nom} <span className="text-gray-500">· {LIBELLES_FAMILLES[f.famille]} · Réf. {f.reference}</span>
            </button></li>))}</ul>)}
        {ligne.catalogue && <p className="text-sm text-gray-600 m-0">Copiée du catalogue · Réf. {ligne.catalogue.reference}{' '}
          <button type="button" className="underline" onClick={() => onChange({ ...ligne, catalogue: null })}>Délier de la fiche</button></p>}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm text-gray-700 sm:col-span-2">Désignation
          <input required maxLength={500} className="form-input mt-1" value={ligne.designation} onChange={(e) => champ('designation', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Nature
          <select required className="form-input mt-1" value={ligne.nature} disabled={!!ligne.catalogue} onChange={(e) => champ('nature', e.target.value)}>
            <option value="">Choisir…</option>
            {Object.entries(LIBELLES_NATURE).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">Unité (facultative)
          <input maxLength={40} className="form-input mt-1" value={ligne.unite} onChange={(e) => champ('unite', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Quantité
          <input required inputMode="decimal" pattern={MOTIF_QUANTITE_DEVIS} title={TITRE_QUANTITE_DEVIS} className="form-input mt-1" value={ligne.quantite} onChange={(e) => champ('quantite', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Prix unitaire HT (€)
          <input required inputMode="decimal" pattern={MOTIF_PRIX_DEVIS} title={TITRE_PRIX_DEVIS} className="form-input mt-1" value={ligne.prixUnitaireHt} onChange={(e) => champ('prixUnitaireHt', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Base du prix
          <select required className="form-input mt-1" value={ligne.periodePrix} onChange={(e) => champ('periodePrix', e.target.value)}>
            <option value="">Choisir…</option>
            {Object.entries(LIBELLES_PERIODE_PRIX).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">Taux de TVA (%)
          <input required inputMode="decimal" pattern={MOTIF_TVA_DEVIS} title={TITRE_TVA_DEVIS} className="form-input mt-1" value={ligne.tauxTva} onChange={(e) => champ('tauxTva', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Date de début (JJ-MM-AAAA)
          <input required inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={ligne.dateDebut} onChange={(e) => champ('dateDebut', e.target.value)} />
        </label>
      </div>
      {onRetirer && <button type="button" className="btn btn-secondary" onClick={onRetirer}>Retirer cette ligne</button>}
    </fieldset>
  );
}
