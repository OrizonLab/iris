import { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import { AIDE_UNITES, VIDE_UNITES, type CodeUnite, type ListesOfficielles } from '../lib/reglagesTvaZero';

// Section « Codes d’unité » de la page « TVA à 0 % et unités » (lot FE-2b-2 ; cadrage, § 2.1 ; nom unique MB-3). Administration
// seule : unité de la société → code de la liste UN/ECE (GET, POST, PUT et DELETE /api/correspondances-unites…, noms
// techniques inchangés). Le code se cherche par son code dans la liste officielle (input et datalist, sans dépendance). La
// suppression demande une confirmation ; les pièces émises gardent leur copie du code (M-4).
const message = (e: unknown, defaut: string) => (e instanceof Error && e.message ? e.message : defaut);
type Saisie = { unite: string; uniteCode: string };

export default function CodesUnite({ listes }: { listes: ListesOfficielles | null }) {
  const [codes, setCodes] = useState<CodeUnite[] | null>(null);
  const [erreurLecture, setErreurLecture] = useState('');
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');
  const [saisie, setSaisie] = useState<Saisie | null>(null);
  const [edition, setEdition] = useState<CodeUnite | null>(null);
  const [suppression, setSuppression] = useState<CodeUnite | null>(null);
  const envoiEnCours = useRef(false);
  const [envoi, setEnvoi] = useState(false);
  const requete = useRef(0);

  const charger = async () => {
    const numero = ++requete.current;
    setErreurLecture('');
    try {
      const res = await apiFetch('/correspondances-unites');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Lecture des codes d’unité impossible.');
      if (numero === requete.current) setCodes(Array.isArray(data) ? data : []);
    } catch (e) {
      if (numero === requete.current) setErreurLecture(message(e, 'Lecture des codes d’unité impossible.'));
    }
  };
  useEffect(() => { void charger(); return () => { requete.current += 1; }; }, []);

  const ouvrir = (cible: CodeUnite | null) => {
    setErreur('');
    setSucces('');
    setSuppression(null);
    setEdition(cible);
    setSaisie(cible ? { unite: cible.unite, uniteCode: cible.uniteCode } : { unite: '', uniteCode: '' });
  };
  const fermer = () => { setSaisie(null); setEdition(null); };

  const envoyer = async (chemin: string, methode: 'POST' | 'PUT' | 'DELETE', corps: object | null, reussite: string, defaut: string, apres: () => void) => {
    if (envoiEnCours.current) return;
    envoiEnCours.current = true;
    setEnvoi(true);
    setErreur('');
    setSucces('');
    try {
      const res = await apiFetch(chemin, { method: methode, ...(corps ? { body: JSON.stringify(corps) } : {}) });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setErreur(data?.error || defaut);
        if (res.status === 404) await charger();
        return;
      }
      apres();
      setSucces(reussite);
      await charger();
    } catch (e) {
      setErreur(message(e, defaut));
    } finally {
      envoiEnCours.current = false;
      setEnvoi(false);
    }
  };

  const enregistrer = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!saisie) return;
    const corps = { unite: saisie.unite.trim(), uniteCode: saisie.uniteCode.trim() };
    if (edition) {
      void envoyer(`/correspondances-unites/${encodeURIComponent(edition.id)}`, 'PUT', corps, `Code d’unité « ${corps.unite} » enregistré.`, 'Modification du code d’unité impossible.', fermer);
    } else {
      void envoyer('/correspondances-unites', 'POST', corps, `Code d’unité « ${corps.unite} » ajouté.`, 'Création du code d’unité impossible.', fermer);
    }
  };
  const supprimer = (cible: CodeUnite) => {
    void envoyer(`/correspondances-unites/${encodeURIComponent(cible.id)}`, 'DELETE', null, `Code d’unité « ${cible.unite} » supprimé.`, 'Suppression du code d’unité impossible.',
      () => { setSuppression(null); if (edition?.id === cible.id) fermer(); });
  };

  return (
    <section aria-label="Codes d’unité" className="rounded-xl border bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Codes d’unité</h2>
        <button type="button" className="btn btn-primary" disabled={!listes || envoi} onClick={() => ouvrir(null)}><Plus size={16} /> Ajouter un code d’unité</button>
      </div>
      <p className="text-sm text-gray-600">Chaque unité saisie sur les lignes de facture reçoit le code de la liste officielle (UN/ECE), copié à l’émission. {AIDE_UNITES}</p>
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      {succes && <p role="status" className="text-sm text-emerald-700">{succes}</p>}
      {erreurLecture && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-700">{erreurLecture}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void charger()}><RefreshCw size={16} /> Actualiser</button>
        </div>
      )}

      {saisie && listes && (
        <form aria-label={edition ? 'Modifier le code d’unité' : 'Nouveau code d’unité'} className="space-y-3 rounded-lg border p-4" onSubmit={enregistrer}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="block font-medium">Unité</span>
              <input required maxLength={40} className="form-input w-full" value={saisie.unite} onChange={(e) => setSaisie({ ...saisie, unite: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-medium">Code d’unité</span>
              <input required list="codes-unite-officiels" autoComplete="off" spellCheck={false} className="form-input w-full" value={saisie.uniteCode} onChange={(e) => setSaisie({ ...saisie, uniteCode: e.target.value })} placeholder="Rechercher un code (C62, HUR…)" />
            </label>
          </div>
          <datalist id="codes-unite-officiels">
            {listes.codesUnite.map((code) => <option key={code} value={code} />)}
          </datalist>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={envoi}>Enregistrer le code d’unité</button>
            <button type="button" className="btn btn-secondary" onClick={fermer}>Annuler</button>
          </div>
        </form>
      )}

      {codes && !codes.length && <p className="text-sm text-gray-600">{VIDE_UNITES}</p>}
      {codes && codes.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-gray-500">
              <tr><th className="p-2">Unité</th><th className="p-2">Code d’unité</th><th className="p-2">Actions</th></tr>
            </thead>
            <tbody>
              {codes.map((c) => (
                <tr key={c.id} className="border-t align-top">
                  <td className="p-2 break-words">{c.unite}</td>
                  <td className="p-2">{c.uniteCode}</td>
                  <td className="p-2"><div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-secondary" disabled={!listes || envoi} aria-label={`Modifier le code d’unité ${c.unite}`} onClick={() => ouvrir(c)}>Modifier</button>
                    {suppression?.id === c.id ? <>
                      <button type="button" className="btn btn-secondary text-red-700" disabled={envoi} aria-label={`Confirmer la suppression du code d’unité ${c.unite}`} onClick={() => supprimer(c)}>Confirmer la suppression</button>
                      <button type="button" className="btn btn-secondary" onClick={() => setSuppression(null)}>Annuler</button>
                    </> : (
                      <button type="button" className="btn btn-secondary" disabled={envoi} aria-label={`Supprimer le code d’unité ${c.unite}`} onClick={() => { setErreur(''); setSucces(''); setSuppression(c); }}>Supprimer</button>
                    )}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
