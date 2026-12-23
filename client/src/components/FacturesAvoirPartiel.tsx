import { Plus, Send, Trash2 } from 'lucide-react';
import type { TotauxAvoir } from '../lib/apercuAvoir';
import { formatDate, nouvelleLigne, type Facture, type Ligne, type NatureLigne } from '../lib/ecranFactures';
import { phraseCasRepris } from '../lib/lignesEtTva';

export function FacturesAvoirPartiel({ creerAvoirPartiel, factureAvoir, setFactureAvoir, lignesAvoirFigees, setLignesAvoir, lignesAvoir, modifierLigneAvoir, supprimerLigneAvoir, montantApercu, totauxAvoir, relectureRequise, envoiAvoir }: {
  creerAvoirPartiel: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  factureAvoir: Facture;
  setFactureAvoir: React.Dispatch<React.SetStateAction<Facture | null>>;
  lignesAvoirFigees: boolean;
  setLignesAvoir: React.Dispatch<React.SetStateAction<Ligne[]>>;
  lignesAvoir: Ligne[];
  modifierLigneAvoir: <Champ extends keyof Ligne>(index: number, champ: Champ, valeur: Ligne[Champ]) => void;
  supprimerLigneAvoir: (index: number) => void;
  montantApercu: (montant: number) => string;
  totauxAvoir: TotauxAvoir;
  relectureRequise: boolean;
  envoiAvoir: boolean;
}) {
  // Cas de TVA à 0 % repris de la facture (lot FE-2b-2 ; cadrage, § 2.4, MB-8) : en lecture, calculé comme le serveur ;
  // aucune phrase si la facture n'a aucune ligne à 0 %. L'avoir ne choisit pas de cas (M-6).
  const casRepris = phraseCasRepris(factureAvoir.lignes ?? []);
  return (
        <form className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-4" onSubmit={creerAvoirPartiel}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Nouvel avoir partiel</h2>
              <p className="text-sm text-gray-600">Facture {factureAvoir.numero} du {formatDate(factureAvoir.dateEmission)} — {factureAvoir.client.raisonSociale}</p>
            </div>
            <button type="button" className="btn btn-secondary" onClick={() => setFactureAvoir(null)}>Annuler</button>
          </div>
          <p className="text-sm text-gray-600">Les plafonds cumulés et les taux autorisés sont contrôlés par le serveur lors de la création.</p>
          {casRepris && <p data-testid="cas-repris-avoir" className="text-sm text-gray-700">{casRepris}</p>}
          {factureAvoir.origine === 'CONTRAT_RECURRENT' && <p className="text-sm text-amber-800">Un avoir partiel ne libère pas {factureAvoir.engagementRestant ? 'l’engagement restant : il reste facturé' : 'l’échéance : elle reste facturée'} et ne pourra pas être refacturé{factureAvoir.engagementRestant ? '' : 'e'} ; la facture ne pourra plus être annulée en totalité, seuls d’autres avoirs partiels resteront possibles.</p>}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-medium">Lignes à créditer</h3>
              <button type="button" className="btn btn-secondary" disabled={lignesAvoirFigees} onClick={() => setLignesAvoir((lignesActuelles) => [...lignesActuelles, nouvelleLigne()])}>
                <Plus size={16} /> Ajouter une ligne d’avoir
              </button>
            </div>
            <fieldset disabled={lignesAvoirFigees} className="m-0 min-w-0 space-y-3 border-0 p-0">
            {lignesAvoir.map((ligne, index) => (
              <div key={index} className="grid gap-3 rounded-lg border bg-white p-3 sm:grid-cols-12">
                <input required className="form-input sm:col-span-4" value={ligne.designation} onChange={(e) => modifierLigneAvoir(index, 'designation', e.target.value)} placeholder="Désignation" aria-label={`Désignation ligne avoir ${index + 1}`} />
                <select className="form-input sm:col-span-2" value={ligne.nature} onChange={(e) => modifierLigneAvoir(index, 'nature', e.target.value as NatureLigne)} aria-label={`Nature ligne avoir ${index + 1}`}>
                  <option value="PRESTATION">Prestation</option>
                  <option value="ARTICLE">Article</option>
                </select>
                <input required inputMode="decimal" className="form-input sm:col-span-1" value={ligne.quantite} onChange={(e) => modifierLigneAvoir(index, 'quantite', e.target.value)} placeholder="Qté" aria-label={`Quantité ligne avoir ${index + 1}`} />
                <input required inputMode="decimal" className="form-input sm:col-span-2" value={ligne.prixUnitaireHt} onChange={(e) => modifierLigneAvoir(index, 'prixUnitaireHt', e.target.value)} placeholder="PU HT" aria-label={`Prix unitaire HT ligne avoir ${index + 1}`} />
                <input required inputMode="decimal" className="form-input sm:col-span-1" value={ligne.tauxTva} onChange={(e) => modifierLigneAvoir(index, 'tauxTva', e.target.value)} placeholder="TVA %" aria-label={`TVA ligne avoir ${index + 1}`} />
                <button type="button" className="btn btn-secondary sm:col-span-2" disabled={lignesAvoir.length === 1} onClick={() => supprimerLigneAvoir(index)} aria-label={`Supprimer la ligne d’avoir ${index + 1}`}>
                  <Trash2 size={16} /> Supprimer
                </button>
                <input maxLength={40} className="form-input sm:col-span-3" value={ligne.unite} onChange={(e) => modifierLigneAvoir(index, 'unite', e.target.value)} placeholder="Unité (facultative)" aria-label={`Unité ligne avoir ${index + 1}`} aria-describedby="aide-unite-avoir" />
              </div>
            ))}
            <p id="aide-unite-avoir" className="text-xs text-gray-500">L’unité est exigée, avec sa correspondance (« TVA à 0 % et unités »), pour un client « B2B France » une fois le contrôle de la facture électronique activé, sauf si la facture d’origine en manquait déjà.</p>
            </fieldset>
          </section>
          <div data-testid="aperçu-avoir" className="grid gap-3 rounded-lg border bg-white p-3 text-sm sm:grid-cols-3">
            <span><strong>Total HT</strong><br />{montantApercu(totauxAvoir.totalHt)}</span>
            <span><strong>TVA</strong><br />{montantApercu(totauxAvoir.totalTva)}</span>
            <span><strong>Total TTC</strong><br />{montantApercu(totauxAvoir.totalTtc)}</span>
          </div>
          {relectureRequise && !envoiAvoir && <p role="status" className="text-sm text-amber-700">La liste n’a pas pu être relue : actualisez-la pour vérifier les avoirs de la facture avant de réessayer.</p>}
          <button className="btn btn-primary" type="submit" disabled={envoiAvoir || relectureRequise}><Send size={16} /> Créer l’avoir partiel</button>
        </form>
  );
}
