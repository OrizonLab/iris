import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { roleDuCompte, useCurrentUser } from '../roles';
import { ROLE_SUPERADMIN, ROLE_TECHNICIEN } from '../lib/droits';
import { useModules } from '../modules';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { jourCivilEntrepriseIso, jourFrancais } from '../lib/dateFormatting';
import { type Intervenant, lundiDe, shiftDateStr } from '../planningUtils';
import { MAX_SEMAINES_PROPOSITION, astreinteFinie, dateHeureAstreinte, etatAstreinte } from '../lib/astreintes';
import { useAstreintes } from '../components/astreintes/useAstreintes';
import { ActionsAstreinte } from '../components/astreintes/ActionsAstreinte';
import { RoulementAstreintes } from '../components/astreintes/RoulementAstreintes';

// ---------------------------------------------------------------------------
// Tableau des astreintes (lot J-2b), atteint depuis le planning (bouton « Gérer les astreintes », ou « Voir mes astreintes » pour
// le technicien), sans entrée de menu (choix par défaut, à confirmer). Décisions de Nelson du 26-12-2026 (cadrage #1065) : un seul
// technicien d'astreinte à la fois, une semaine d'une relève à la suivante, Iris propose le roulement et l'encadrement valide
// (ajuste, échange, publie), remplacement en cours de période par une période coupée. Ni relevé ni montant. Le technicien ne voit
// que ses astreintes publiées, en lecture (filtre du serveur).
// ---------------------------------------------------------------------------

const SEMAINES_AFFICHEES = 13;

const Astreintes = () => {
  const user = useCurrentUser();
  const role = roleDuCompte(user);
  const lectureSeule = role === ROLE_TECHNICIEN;
  const { astreintesActivesGlobal } = useModules();
  const fuseau = useCompanyTimezone();
  const aujourdhui = jourCivilEntrepriseIso(fuseau);
  // Fenêtre de 13 semaines, depuis le lundi de la semaine précédente tant qu'on n'a pas navigué (lecture de 92 jours au plus).
  const [debutChoisi, setDebutChoisi] = useState<string | null>(null);
  const premier = debutChoisi ?? shiftDateStr(lundiDe(aujourdhui), -7);
  const dernier = shiftDateStr(premier, SEMAINES_AFFICHEES * 7 - 1);
  const [version, setVersion] = useState(0);
  const { astreintes, lues } = useAstreintes(premier, dernier, true, version);
  const [intervenants, setIntervenants] = useState<Intervenant[]>([]);
  const [semaines, setSemaines] = useState(4);
  const [succes, setSucces] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    if (lectureSeule) return;
    apiFetch('/intervenants')
      .then(async (res) => { const data = await res.json().catch(() => null); if (res.ok && Array.isArray(data)) setIntervenants([...data].sort((a: Intervenant, b: Intervenant) => a.nom.localeCompare(b.nom))); })
      .catch(() => undefined);
  }, [lectureSeule]);

  const fait = (message: string) => { setSucces(message); setErreur(''); setVersion((v) => v + 1); };
  const ecrire = async (chemin: string, corps: unknown, refus: string, message: (data: unknown) => string) => {
    if (enCours) return;
    setEnCours(true); setErreur(''); setSucces('');
    try {
      const res = await apiFetch(chemin, { method: 'POST', body: JSON.stringify(corps) });
      if (!res.ok) { setErreur(await messageRefus(res, refus)); return; }
      fait(message(await res.json().catch(() => null)));
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnCours(false);
    }
  };
  const proposer = () => void ecrire('/astreintes/propositions', { semaines }, 'Proposition du roulement impossible.',
    (data) => `${Array.isArray(data) ? data.length : 0} astreinte(s) proposée(s) : vérifiez-les, ajustez-les, puis publiez-les.`);
  const publier = () => void ecrire('/astreintes/publication', {}, 'Publication des astreintes impossible.',
    (data) => { const n = (data as { publiees?: number } | null)?.publiees ?? 0; return n ? `${n} astreinte(s) publiée(s) : les techniciens les voient.` : 'Aucune astreinte proposée à publier.'; });

  const nonFinies = astreintes.filter((a) => !astreinteFinie(a));
  const derniere = astreintes.length ? astreintes[astreintes.length - 1] : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
        <Link to="/planning" className="text-sm text-accent font-semibold hover:underline">← Planning d'intervention</Link>
        <h1 className="text-2xl font-bold text-primary-dark m-0 mt-1">{lectureSeule ? 'Mes astreintes' : 'Astreintes'}</h1>
        <p className="text-sm text-muted mt-1">
          {lectureSeule
            ? 'Vos astreintes publiées par l’encadrement du planning.'
            : 'Un seul technicien d’astreinte à la fois, d’une relève à la suivante. Iris propose le roulement ; vous ajustez, échangez, puis publiez : les techniciens ne voient que les astreintes publiées. Ni relevé ni montant.'}
        </p>
      </div>

      {role === ROLE_SUPERADMIN && !astreintesActivesGlobal && (
        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex items-start gap-3 text-sm">
          <AlertTriangle size={20} className="shrink-0 mt-0.5" />
          <div><strong className="block">Module Astreintes désactivé pour tous les utilisateurs.</strong>
            En tant que super administrateur, vous pouvez préparer le tableau ; personne d’autre ne le voit. L’activation se fait dans Administration → Modules.</div>
        </div>
      )}

      {succes && <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{succes}</p>}
      {erreur && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erreur}</p>}

      {!lectureSeule && (
        <section aria-label="Proposer et publier" className="bg-white rounded-xl border p-4 flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1"><span>Semaines à proposer</span>
            <input type="number" min={1} max={MAX_SEMAINES_PROPOSITION} className="form-input w-24" value={semaines} onChange={(e) => setSemaines(Number(e.target.value))} />
          </label>
          <button type="button" className="btn btn-primary" disabled={enCours} onClick={proposer}>Proposer le roulement</button>
          <button type="button" className="btn btn-secondary" disabled={enCours} onClick={publier}>Publier toutes les propositions</button>
          <p className="basis-full text-gray-500">Iris propose à la suite de la dernière astreinte du tableau. La publication porte sur toutes les astreintes proposées non finies, y compris hors des semaines affichées.</p>
        </section>
      )}

      <section aria-label="Tableau des astreintes" className="bg-white rounded-xl border p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="font-bold text-base m-0">Du {jourFrancais(premier)} au {jourFrancais(dernier)}</h2>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary flex items-center gap-1" onClick={() => setDebutChoisi(shiftDateStr(premier, -SEMAINES_AFFICHEES * 7))}><ChevronLeft size={16} /> Plus tôt</button>
            <button type="button" className="btn btn-secondary" onClick={() => setDebutChoisi(null)}>Aujourd’hui</button>
            <button type="button" className="btn btn-secondary flex items-center gap-1" onClick={() => setDebutChoisi(shiftDateStr(premier, SEMAINES_AFFICHEES * 7))}>Plus tard <ChevronRight size={16} /></button>
          </div>
        </div>
        {!lues ? <p className="text-muted">Chargement du tableau…</p>
          : astreintes.length === 0 ? <p className="text-muted">{lectureSeule ? 'Aucune astreinte publiée pour vous sur ces semaines.' : 'Aucune astreinte sur ces semaines.'}</p>
          : <div className="overflow-x-auto"><table className="w-full">
            <thead><tr className="text-left text-gray-500"><th>Du</th><th>Au</th><th>Technicien</th><th>État</th>{!lectureSeule && <th></th>}</tr></thead>
            <tbody>{astreintes.map((a) => (
              <tr key={a.id} className="border-t align-top">
                <td className="py-2 pr-2 whitespace-nowrap">{dateHeureAstreinte(a.debut, fuseau)}</td>
                <td className="py-2 pr-2 whitespace-nowrap">{dateHeureAstreinte(a.fin, fuseau)}</td>
                <td className="py-2 pr-2 font-medium">{a.intervenant.nom}{a.remplacement && <span className="ml-1 text-xs font-normal text-gray-600">(remplacement)</span>}</td>
                <td className="py-2 pr-2">{etatAstreinte(a)}</td>
                {!lectureSeule && <td className="py-2">{!astreinteFinie(a) && (
                  <ActionsAstreinte astreinte={a} autres={nonFinies.filter((x) => x.id !== a.id)} intervenants={intervenants} fuseau={fuseau} aujourdhui={aujourdhui}
                    supprimable={!a.publiee && derniere?.id === a.id} onFait={fait} />
                )}</td>}
              </tr>
            ))}</tbody>
          </table></div>}
      </section>

      {!lectureSeule && <RoulementAstreintes intervenants={intervenants} />}
    </div>
  );
};

export default Astreintes;
