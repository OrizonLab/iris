import { useEffect, useId, useState } from 'react';
import { apiFetch } from '../api';

// ---------------------------------------------------------------------------
// Dialogue « Renseigner le site » (lot QL-2, réponse de Nelson du 14-12-2026 à la carte QL-2, option « Lot pour renseigner
// le site après ») : choisit le site d'une intervention ou d'un contrat de maintenance qui n'en a pas, parmi les sites de
// son client (GET /api/clients/:id). Depuis le lot V-2 (réponse de Nelson du 15-12-2026, « Oui, avant toute facture
// émise »), le même dialogue corrige un site déjà renseigné (« Corriger le site ») : site actuel affiché, autres sites du
// client, motif obligatoire, refus du serveur dès qu'une facture émise et non annulée a copié le site (une facture annulée
// par son avoir total ne compte plus depuis le lot V-2/R, réponse de Nelson du 15-12-2026, « Oui, après annulation » ; une
// facture émise à 0,00 € non plus depuis le lot V-2/R0, réponse de Nelson du 15-12-2026, « Oui, l'ignorer (petit lot) »).
// Ouvert depuis la liste des interventions (encadrement du SAV) et celle des contrats de maintenance (gestion des
// contrats). Un refus du serveur s'affiche dans le dialogue, qui reste ouvert. Textes : choix d'affichage par défaut, à
// confirmer.
// ---------------------------------------------------------------------------
type Site = { id: string; nom: string; ville: string };

// `siteActuel` présent : correction (lot V-2).
type SiteActuel = { id: string; nom: string; ville?: string | null };
export type SiteARenseigner =
  | { type: 'intervention'; id: string; reference: string; clientId: string; siteActuel?: SiteActuel }
  | { type: 'contrat'; id: string; titre: string; clientId: string; siteActuel?: SiteActuel };

const SUITE_FACTURE = 'pour une facture de biens (catégorie B ou M), quel que soit le client, comme adresse de livraison s’il diffère de l’adresse de facturation. Le site se corrige ensuite, avec un motif, tant qu’aucune facture émise et non annulée ne l’a copié : une facture annulée par son avoir total ne compte plus, ni une facture émise à 0,00 €. Une facture déjà émise ne change pas.';
export const AIDE_SITE_INTERVENTION = `La facture émise ensuite depuis cette intervention portera ce site comme lieu des travaux pour un client particulier et, ${SUITE_FACTURE} Une suite déjà créée garde son site.`;
export const AIDE_SITE_CONTRAT = `Les visites générées ensuite porteront ce site ; les visites déjà créées gardent leur site, ou son absence (renseignez-le ou corrigez-le depuis la liste des interventions). La facture émise ensuite depuis ce contrat, ou pour l’échéance du contrat récurrent auquel il est rattaché, portera ce site comme lieu des travaux pour un client particulier et, ${SUITE_FACTURE}`;
export const AIDE_MOTIF_CORRECTION = 'La correction est journalisée avec ce motif (3 à 500 caractères) ; citez le numéro de chaque facture annulée ou émise à 0,00 € qui porte l’ancien site, s’il y en a.';

export const RenseignerSite = ({ cible, onClose, onRenseigne }: { cible: SiteARenseigner; onClose: () => void; onRenseigne: () => void }) => {
  const titreId = useId();
  const aideId = useId();
  const [sites, setSites] = useState<Site[] | null>(null);
  const [siteId, setSiteId] = useState('');
  const [motif, setMotif] = useState('');
  const correction = Boolean(cible.siteActuel);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const res = await apiFetch(`/clients/${cible.clientId}`);
        const data = await res.json().catch(() => ({}));
        if (!actif) return;
        if (!res.ok) {
          setSites([]);
          setErreur(res.status === 403 ? 'Vous n’avez pas accès aux sites de ce client.' : (data.error || 'Sites du client indisponibles.'));
          return;
        }
        setSites(Array.isArray(data.sites) ? data.sites.map((site: Site) => ({ id: site.id, nom: site.nom, ville: site.ville })) : []);
      } catch {
        if (actif) { setSites([]); setErreur('Impossible de joindre le serveur.'); }
      }
    })();
    return () => { actif = false; };
  }, [cible.clientId]);

  const fermer = () => { if (!envoi) onClose(); };
  const route = cible.type === 'intervention' ? `/interventions/${cible.id}/site` : `/contrats-maintenance/${cible.id}/site`;
  const action = correction ? 'Corriger' : 'Renseigner';
  const titre = cible.type === 'intervention' ? `${action} le site de ${cible.reference}` : `${action} le site du contrat ${cible.titre}`;
  const choix = sites?.filter((site) => site.id !== cible.siteActuel?.id) ?? null;

  const confirmer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteId) return setErreur('Choisissez un site.');
    if (correction && [...motif.trim()].length < 3) return setErreur('Indiquez le motif de la correction (3 caractères au moins).');
    setEnvoi(true);
    setErreur('');
    try {
      const res = await apiFetch(route, { method: 'POST', body: JSON.stringify(correction ? { siteId, motif: motif.trim() } : { siteId }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErreur(data.error || (correction ? 'Correction du site impossible.' : 'Saisie du site impossible.'));
        return;
      }
      onRenseigne();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={fermer} onKeyDown={(e) => { if (e.key === 'Escape') fermer(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titreId} aria-describedby={aideId} className="bg-white rounded-xl shadow-lg w-full max-w-md max-h-[90vh] overflow-y-auto p-6 break-words" onClick={(e) => e.stopPropagation()}>
        <h2 id={titreId} className="text-lg font-bold text-primary-dark m-0 mb-2">{titre}</h2>
        <p id={aideId} className="text-sm text-muted mb-4">{cible.type === 'intervention' ? AIDE_SITE_INTERVENTION : AIDE_SITE_CONTRAT}</p>
        {cible.siteActuel && <p className="text-sm text-gray-700 mb-3">Site actuel : {cible.siteActuel.nom}{cible.siteActuel.ville ? ` — ${cible.siteActuel.ville}` : ''}</p>}
        <form onSubmit={confirmer} noValidate className="flex flex-col gap-3">
          {choix === null ? <p className="text-sm text-gray-500 m-0">Chargement des sites…</p> : choix.length === 0 && !erreur
            ? <p className="text-sm text-gray-700 m-0">{correction ? 'Ce client n’a aucun autre site : ajoutez-le d’abord sur la fiche du client.' : 'Ce client n’a aucun site : ajoutez-le d’abord sur la fiche du client.'}</p>
            : choix.length > 0 && <label className="form-label mb-0">{correction ? 'Nouveau site' : 'Site'}
              <select autoFocus required className="form-input mt-1" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                <option value="">Choisir un site</option>
                {choix.map((site) => <option key={site.id} value={site.id}>{site.nom} — {site.ville}</option>)}
              </select>
            </label>}
          {correction && choix && choix.length > 0 && <label className="form-label mb-0">Motif de la correction
            <textarea required maxLength={500} rows={3} className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)} />
            <span className="block text-xs text-muted mt-1">{AIDE_MOTIF_CORRECTION}</span>
          </label>}
          {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={envoi || !choix || choix.length === 0} className="btn btn-primary">{envoi ? 'Enregistrement…' : correction ? 'Corriger le site' : 'Enregistrer le site'}</button>
            <button type="button" disabled={envoi} onClick={onClose} className="btn bg-white border">Annuler</button>
          </div>
        </form>
      </div>
    </div>
  );
};
