import { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import { libelleCategorie } from '../lib/categoriesTva';
import { ABSENT, SANS_OBJET } from '../lib/lignesEtTva';
import {
  AIDE_CAS_AE, FORMULAIRE_CAS_VIDE, VIDE_CAS, codesVatexPour, corpsCas, etatCas, formulaireApresCategorie, formulaireDepuisCas,
  mentionContient, motifExige, type CasTvaZero as Cas, type FormulaireCas, type ListesOfficielles,
} from '../lib/reglagesTvaZero';

// Section « Cas de TVA à 0 % » de la page « TVA à 0 % et unités » (lot FE-2b-2 ; cadrage, § 2.1). Administration seule :
// liste complète (GET /api/cas-tva-zero, cas désactivés compris), création, modification, désactivation et réactivation
// (POST et PUT /api/cas-tva-zero…, PUT sous contrôle de version). Un cas ne se supprime pas (M-3). Les codes VATEX proposés
// et les champs affichés suivent les listes de l'API ; un refus de l'API s'affiche tel quel.
const message = (e: unknown, defaut: string) => (e instanceof Error && e.message ? e.message : defaut);

export default function CasTvaZero({ listes }: { listes: ListesOfficielles | null }) {
  const [cas, setCas] = useState<Cas[] | null>(null);
  const [erreurLecture, setErreurLecture] = useState('');
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');
  // Formulaire ouvert : null fermé ; `edition` nul pour un nouveau cas.
  const [form, setForm] = useState<FormulaireCas | null>(null);
  const [edition, setEdition] = useState<Cas | null>(null);
  const envoiEnCours = useRef(false);
  const [envoi, setEnvoi] = useState(false);
  const requete = useRef(0);

  const charger = async () => {
    const numero = ++requete.current;
    setErreurLecture('');
    try {
      const res = await apiFetch('/cas-tva-zero');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Lecture des cas de TVA à 0 % impossible.');
      if (numero === requete.current) setCas(Array.isArray(data) ? data : []);
    } catch (e) {
      if (numero === requete.current) setErreurLecture(message(e, 'Lecture des cas de TVA à 0 % impossible.'));
    }
  };
  useEffect(() => { void charger(); return () => { requete.current += 1; }; }, []);

  const ouvrir = (cible: Cas | null) => {
    setErreur('');
    setSucces('');
    setEdition(cible);
    setForm(cible ? formulaireDepuisCas(cible) : FORMULAIRE_CAS_VIDE);
  };
  const fermer = () => { setForm(null); setEdition(null); };

  // Envoi commun : création, modification, désactivation ou réactivation ; la liste est relue après un succès comme après un
  // refus de version (409), pour repartir du cas enregistré.
  const envoyer = async (chemin: string, methode: 'POST' | 'PUT', corps: object, reussite: string, defaut: string, apres?: () => void) => {
    if (envoiEnCours.current) return;
    envoiEnCours.current = true;
    setEnvoi(true);
    setErreur('');
    setSucces('');
    try {
      const res = await apiFetch(chemin, { method: methode, body: JSON.stringify(corps) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErreur(data?.error || defaut);
        if (res.status === 409 || res.status === 404) await charger();
        return;
      }
      apres?.();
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
    if (!form) return;
    const corps = corpsCas(form);
    if (edition) {
      void envoyer(`/cas-tva-zero/${encodeURIComponent(edition.id)}`, 'PUT', { ...corps, expectedUpdatedAt: edition.updatedAt },
        `Cas « ${corps.libelle} » enregistré.`, 'Modification du cas de TVA à 0 % impossible.', fermer);
    } else {
      void envoyer('/cas-tva-zero', 'POST', corps, `Cas « ${corps.libelle} » ajouté.`, 'Création du cas de TVA à 0 % impossible.', fermer);
    }
  };
  const basculer = (cible: Cas) => {
    const actif = !cible.actif;
    void envoyer(`/cas-tva-zero/${encodeURIComponent(cible.id)}`, 'PUT', { actif, expectedUpdatedAt: cible.updatedAt },
      `Cas « ${cible.libelle} » ${actif ? 'réactivé' : 'désactivé'}.`, actif ? 'Réactivation du cas impossible.' : 'Désactivation du cas impossible.',
      () => { if (edition?.id === cible.id) fermer(); });
  };

  const categorie = form?.tvaCategorie ?? '';
  const codes = listes && categorie ? codesVatexPour(listes, categorie) : [];
  const avecMotif = !!listes && !!categorie && motifExige(listes, categorie);
  const aide = listes && categorie && mentionContient(listes, categorie) !== null ? AIDE_CAS_AE : '';
  const codeVatex = (c: Cas) => (c.tvaCategorie === 'Z' ? SANS_OBJET : c.tvaMotifCode || ABSENT);
  const motif = (c: Cas) => (c.tvaCategorie === 'Z' ? SANS_OBJET : c.tvaMotifTexte || ABSENT);

  return (
    <section aria-label="Cas de TVA à 0 %" className="rounded-xl border bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Cas de TVA à 0 %</h2>
        <button type="button" className="btn btn-primary" disabled={!listes || envoi} onClick={() => ouvrir(null)}><Plus size={16} /> Ajouter un cas</button>
      </div>
      <p className="text-sm text-gray-600">Un cas décrit une ligne à 0 % : sa catégorie, son motif d’exonération et la mention imprimée sur la facture. Un cas ne se supprime pas : il se désactive.</p>
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      {succes && <p role="status" className="text-sm text-emerald-700">{succes}</p>}
      {erreurLecture && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-700">{erreurLecture}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void charger()}><RefreshCw size={16} /> Actualiser</button>
        </div>
      )}

      {form && listes && (
        <form aria-label={edition ? 'Modifier le cas de TVA à 0 %' : 'Nouveau cas de TVA à 0 %'} className="space-y-3 rounded-lg border p-4" onSubmit={enregistrer}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="block font-medium">Libellé</span>
              <input required maxLength={100} className="form-input w-full" value={form.libelle} onChange={(e) => setForm({ ...form, libelle: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-medium">Catégorie</span>
              <select required className="form-input w-full" value={form.tvaCategorie} onChange={(e) => setForm(formulaireApresCategorie(form, listes, e.target.value))}>
                <option value="">Catégorie…</option>
                {listes.categories.map((c) => <option key={c.code} value={c.code}>{libelleCategorie(c.code)}</option>)}
              </select>
            </label>
            {codes.length > 0 && (
              <label className="space-y-1 text-sm">
                <span className="block font-medium">Code VATEX</span>
                <select required className="form-input w-full" value={form.tvaMotifCode} onChange={(e) => setForm({ ...form, tvaMotifCode: e.target.value })}>
                  <option value="">Code VATEX…</option>
                  {codes.map((code) => <option key={code} value={code}>{code}</option>)}
                </select>
              </label>
            )}
            {avecMotif && (
              <label className="space-y-1 text-sm">
                <span className="block font-medium">Motif d’exonération</span>
                <input required maxLength={500} className="form-input w-full" value={form.tvaMotifTexte} onChange={(e) => setForm({ ...form, tvaMotifTexte: e.target.value })} />
              </label>
            )}
            <label className="space-y-1 text-sm sm:col-span-2">
              <span className="block font-medium">Mention imprimée</span>
              <textarea required maxLength={500} rows={2} className="form-input w-full" value={form.tvaMention} onChange={(e) => setForm({ ...form, tvaMention: e.target.value })} />
            </label>
          </div>
          {aide && <p className="text-sm text-gray-600">{aide}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={envoi}>Enregistrer le cas</button>
            <button type="button" className="btn btn-secondary" onClick={fermer}>Annuler</button>
          </div>
        </form>
      )}

      {cas && !cas.length && <p className="text-sm text-gray-600">{VIDE_CAS}</p>}
      {cas && cas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-gray-500">
              <tr><th className="p-2">Libellé</th><th className="p-2">Catégorie</th><th className="p-2">Code VATEX</th><th className="p-2">Motif d’exonération</th><th className="p-2">Mention imprimée</th><th className="p-2">État</th><th className="p-2">Actions</th></tr>
            </thead>
            <tbody>
              {cas.map((c) => (
                <tr key={c.id} className="border-t align-top">
                  <td className="p-2 break-words">{c.libelle}</td>
                  <td className="p-2">{libelleCategorie(c.tvaCategorie)}</td>
                  <td className="p-2">{codeVatex(c)}</td>
                  <td className="p-2 break-words">{motif(c)}</td>
                  <td className="p-2 break-words">{c.tvaMention}</td>
                  <td className="p-2">{etatCas(c.actif)}</td>
                  <td className="p-2"><div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-secondary" disabled={!listes || envoi} aria-label={`Modifier le cas ${c.libelle}`} onClick={() => ouvrir(c)}>Modifier</button>
                    <button type="button" className="btn btn-secondary" disabled={envoi} aria-label={`${c.actif ? 'Désactiver' : 'Réactiver'} le cas ${c.libelle}`} onClick={() => basculer(c)}>{c.actif ? 'Désactiver' : 'Réactiver'}</button>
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
