import { Fragment, useEffect, useId, useState } from 'react';
import { Building2, Search, Save, Palette } from 'lucide-react';
import { apiFetch } from '../api';
import { useSociete } from '../companyTimezoneContext';
import LogoDocuments from '../components/LogoDocuments';
import IdentiteFiscaleSociete from '../components/IdentiteFiscaleSociete';
import ExerciceComptable from '../components/ExerciceComptable';
import CouleursInterfaceSociete from '../components/CouleursInterfaceSociete';
import { CHAMPS_COULEURS_INTERFACE, refusCouleursInterface, type CouleursInterface } from '../lib/couleursInterface';
import {
  avecCoordonneesBancaires, corpsIdentiteFiscale, saisieIdentiteFiscale, type IdentiteFiscaleLue, type SaisieIdentiteFiscale,
} from '../lib/identiteFiscale';
import { CODE_PAYS_PAR_DEFAUT, PAYS_PAR_LIBELLE, libellePays } from '../lib/pays';

/**
 * Identité de la société exploitant cette instance Iris.
 *
 * Une installation = une société (cf. docs/ARCHITECTURE-INSTANCE-DEDIEE.md) : ces valeurs
 * alimenteront l'en-tête des devis et factures, les mentions légales et le branding.
 * Lecture ouverte à tout compte connecté (l'application en a besoin pour s'afficher),
 * écriture réservée au super administrateur. L'identité fiscale (lot FE-1a) a sa section,
 * IdentiteFiscaleSociete, enregistrée avec le reste de la fiche. Les préfixes de numérotation
 * (lot FE-1b) sont bornés à 20 caractères ; le serveur contrôle le reste et l'écran affiche son refus.
 * Le pays (lot FE-2a-1) se choisit dans la liste des pays, la France présélectionnée ; l'écran envoie
 * son code seul (codePays) et n'affiche jamais le code, même en lecture seule. L'exercice comptable (lot « Date de clôture
 * de l'exercice ») a son bloc, ExerciceComptable, enregistré à part du reste de la fiche. Les couleurs (lot « couleurs
 * paramétrables », 18-12-2026) : celle des documents PDF (`couleurPrimaire`) et les trois de l'interface
 * (CouleursInterfaceSociete) ; la couleur secondaire, lue par aucun traitement, n'est plus affichée ni envoyée.
 */
type SocieteBase = {
  raisonSociale: string | null; nomCommercial: string | null; siret: string | null; tvaIntra: string | null;
  adresse: string | null; codePostal: string | null; ville: string | null; codePays: string;
  telephone: string | null; email: string | null; siteWeb: string | null; logoUrl: string | null; logoDocumentId: string | null;
  couleurPrimaire: string | null; couleurSecondaire: string | null;
  couleurInterfaceFoncee: string | null; couleurInterfacePrincipale: string | null; couleurInterfaceAccent: string | null;
  prefixeFacture: string | null; prefixeAvoir: string | null; piedFacture: string | null;
};
type Societe = SocieteBase & IdentiteFiscaleLue;

type ResultatRegistre = {
  siren: string | null; siret: string | null; raisonSociale: string | null; nomCommercial: string | null;
  adresse: string | null; codePostal: string | null; ville: string | null; etatAdministratif: string | null;
};

type ChampTexte = Exclude<keyof SocieteBase, 'codePays'>;
// Le champ « Pays », une liste, s'affiche après la ville (ChampPays).
const CHAMPS_TEXTE: Array<{ cle: ChampTexte; libelle: string; type?: string; placeholder?: string }> = [
  { cle: 'raisonSociale', libelle: 'Raison sociale' },
  { cle: 'nomCommercial', libelle: 'Nom commercial' },
  { cle: 'siret', libelle: 'SIRET' },
  { cle: 'tvaIntra', libelle: 'TVA intracommunautaire' },
  { cle: 'adresse', libelle: 'Adresse' },
  { cle: 'codePostal', libelle: 'Code postal' },
  { cle: 'ville', libelle: 'Ville' },
  { cle: 'telephone', libelle: 'Téléphone', type: 'tel' },
  { cle: 'email', libelle: 'E-mail', type: 'email' },
  { cle: 'siteWeb', libelle: 'Site web', placeholder: 'https://' },
];

// Préfixes de numérotation (lot FE-1b) : 20 caractères au plus (numéro de 35 caractères au plus, BR-FR-01). Le serveur
// refuse un caractère hors A-Z 0-9 -, deux préfixes effectifs identiques (vide vaut « F » ou « A ») et un changement après
// la première pièce numérotée de l'année.
const LONGUEUR_MAX_PREFIXE = 20;
const CHAMPS_PREFIXES: Array<{ cle: 'prefixeFacture' | 'prefixeAvoir'; libelle: string; placeholder: string }> = [
  { cle: 'prefixeFacture', libelle: 'Préfixe de facture', placeholder: 'F' },
  { cle: 'prefixeAvoir', libelle: 'Préfixe d’avoir', placeholder: 'A' },
];
const AIDE_PREFIXES = 'Lettres, chiffres et tirets ; 20 caractères au plus ; facture et avoir différents ; inchangeable dans l’année après le premier numéro.';

// Pays de la société (lot FE-2a-1) : liste des pays par leur libellé français, comme le formulaire d'un site ; en lecture
// seule, le libellé du pays. Un code absent de la liste (écrit hors de l'écran) se lit « Pays inconnu », sans code brut.
function ChampPays({ codePays, modifiable, onChange }: { codePays: string; modifiable: boolean; onChange: (code: string) => void }) {
  const id = useId();
  const connu = PAYS_PAR_LIBELLE.some((pays) => pays.code === codePays);
  return (
    <div className="form-group min-w-0">
      <label className="form-label" htmlFor={id}>Pays</label>
      {modifiable ? (
        <select id={id} value={codePays} onChange={(e) => onChange(e.target.value)} className="form-input bg-white min-w-0">
          {!connu && <option value={codePays} disabled>{libellePays(codePays)}</option>}
          {PAYS_PAR_LIBELLE.map((pays) => <option key={pays.code} value={pays.code}>{pays.libelle}</option>)}
        </select>
      ) : (
        <input id={id} type="text" value={libellePays(codePays)} disabled className="form-input" />
      )}
    </div>
  );
}

const Societe = ({ modifiable }: { modifiable: boolean }) => {
  // Le menu affiche le nom de la société : il est relu après chaque enregistrement.
  const { rafraichir: rafraichirSociete } = useSociete();
  const [societe, setSociete] = useState<Societe | null>(null);
  const [fiscal, setFiscal] = useState<SaisieIdentiteFiscale | null>(null);
  const [recherche, setRecherche] = useState('');
  const [resultats, setResultats] = useState<ResultatRegistre[]>([]);
  const [message, setMessage] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const idPrefixes = useId();

  const charger = async () => {
    const res = await apiFetch('/company');
    const data = await res.json();
    if (res.ok) { setSociete(data); setFiscal(saisieIdentiteFiscale(data)); }
    else setErreur(data.error || 'Chargement impossible.');
  };
  useEffect(() => { void charger(); }, []);

  const majChamp = (cle: keyof SocieteBase, valeur: string) =>
    setSociete((s) => (s ? { ...s, [cle]: valeur } : s));
  // Code pays affiché et envoyé : celui de la société, la France à défaut.
  const codePays = societe?.codePays || CODE_PAYS_PAR_DEFAUT;

  // Recherche au registre national des entreprises (API publique, appelée par le backend).
  // Elle ne fait que PRÉREMPLIR le formulaire : rien n'est enregistré sans validation.
  const chercherAuRegistre = async () => {
    setErreur(''); setResultats([]);
    if (recherche.trim().length < 3) { setErreur('Saisissez au moins trois caractères.'); return; }
    const res = await apiFetch(`/registry/companies?q=${encodeURIComponent(recherche.trim())}`);
    const data = await res.json();
    if (!res.ok) { setErreur(data.error || 'Registre indisponible.'); return; }
    setResultats(data.companies || []);
    if ((data.companies || []).length === 0) setMessage('Aucune entreprise trouvée pour cette recherche.');
  };

  const preremplir = (r: ResultatRegistre) => {
    setSociete((s) => (s ? {
      ...s,
      raisonSociale: r.raisonSociale ?? s.raisonSociale,
      nomCommercial: r.nomCommercial ?? s.nomCommercial,
      siret: r.siret ?? s.siret,
      adresse: r.adresse ?? s.adresse,
      codePostal: r.codePostal ?? s.codePostal,
      ville: r.ville ?? s.ville,
    } : s));
    // Le SIREN lu au registre rejoint l'identité fiscale (lot FE-1a).
    setFiscal((f) => (f ? { ...f, siren: r.siren ?? f.siren } : f));
    setResultats([]);
    setMessage('Fiche préremplie depuis le registre. Vérifiez puis enregistrez.');
  };

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!societe || !fiscal) return;
    setErreur(''); setMessage('');
    // Couleur de l'interface trop claire : le message est déjà sous son sélecteur ; rien n'est envoyé.
    const refusCouleur = refusCouleursInterface(societe);
    if (refusCouleur) { setErreur(refusCouleur); return; }
    setEnCours(true);
    try {
      // Le serveur refuse `null` sur ses champs texte d'avant FE-1a : on envoie des chaînes, qu'il
      // reconvertit en null quand elles sont vides. L'identité fiscale a son propre corps. Le pays part
      // par son code seul : le serveur refuse la clé `pays`, retirée (lot FE-2a-1).
      const corps: Record<string, string | boolean | null> = corpsIdentiteFiscale(fiscal, avecCoordonneesBancaires(societe));
      for (const { cle } of [...CHAMPS_TEXTE, ...CHAMPS_PREFIXES]) corps[cle] = societe[cle] ?? '';
      corps.codePays = codePays;
      corps.piedFacture = societe.piedFacture ?? '';
      corps.couleurPrimaire = societe.couleurPrimaire || '#1e3a8a';
      for (const champ of CHAMPS_COULEURS_INTERFACE) corps[champ] = societe[champ] ?? null;
      const res = await apiFetch('/company', { method: 'PUT', body: JSON.stringify(corps) });
      const data = await res.json();
      if (!res.ok) { setErreur(data.error || 'Enregistrement impossible.'); return; }
      setSociete(data);
      setFiscal(saisieIdentiteFiscale(data));
      rafraichirSociete();
      setMessage('Identité de la société enregistrée.');
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnCours(false);
    }
  };

  if (!societe || !fiscal) return <p className="text-muted">Chargement…</p>;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Building2 className="text-blue-700" size={26} />
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Société</h1>
          <p className="text-gray-500">Identité légale et visuelle de l'instance : en-têtes de documents, mentions légales et branding.</p>
        </div>
      </div>

      {erreur && <div className="p-3 bg-red-100 text-red-700 rounded-md text-sm">{erreur}</div>}
      {message && <div className="p-3 bg-emerald-50 text-emerald-800 rounded-md text-sm">{message}</div>}

      {modifiable && (
        <section className="bg-white border border-gray-100 rounded-xl p-5">
          <h2 className="font-semibold flex items-center gap-2 text-gray-800"><Search size={18} /> Préremplir depuis le registre des entreprises</h2>
          <p className="text-sm text-gray-500 mt-1">Recherchez par nom ou SIREN pour éviter la saisie manuelle.</p>
          <div className="flex gap-2 mt-3">
            <input
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void chercherAuRegistre(); } }}
              placeholder="Nom de la société ou SIREN"
              className="form-input flex-1"
            />
            <button type="button" className="btn btn-secondary" onClick={() => void chercherAuRegistre()}>Rechercher</button>
          </div>
          {resultats.length > 0 && (
            <ul className="mt-3 divide-y border border-gray-100 rounded-lg">
              {resultats.map((r, i) => (
                <li key={`${r.siren}-${i}`} className="p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{r.raisonSociale || 'Sans nom'}</p>
                    <p className="text-sm text-gray-500">
                      {r.siret ? `SIRET ${r.siret} · ` : ''}{[r.codePostal, r.ville].filter(Boolean).join(' ')}
                      {r.etatAdministratif === 'F' ? ' · établissement fermé' : ''}
                    </p>
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => preremplir(r)}>Utiliser</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="bg-white border border-gray-100 rounded-xl p-5">
        <LogoDocuments
          logoDocumentId={societe.logoDocumentId}
          modifiable={modifiable}
          apresChangement={(donnees) => setSociete((s) => (s ? { ...s, logoDocumentId: donnees.logoDocumentId } : s))}
        />
      </div>

      <form onSubmit={enregistrer} className="bg-white border border-gray-100 rounded-xl p-5 space-y-5">
        <p className="text-sm text-gray-600">
          Raison sociale, SIRET, adresse, code postal et ville sont exigés pour émettre une facture. À son émission, chaque pièce
          copie l’identité, le logo, la couleur principale et le pied de page : les modifier ensuite ne change pas les pièces déjà émises.
        </p>
        <div className="grid md:grid-cols-2 gap-4">
          {CHAMPS_TEXTE.map(({ cle, libelle, type, placeholder }) => (
            <Fragment key={cle}>
              <div className="form-group">
                <label className="form-label">{libelle}</label>
                <input
                  type={type || 'text'}
                  value={societe[cle] ?? ''}
                  placeholder={placeholder}
                  disabled={!modifiable}
                  onChange={(e) => majChamp(cle, e.target.value)}
                  className="form-input"
                />
              </div>
              {cle === 'ville' && <ChampPays codePays={codePays} modifiable={modifiable} onChange={(code) => majChamp('codePays', code)} />}
            </Fragment>
          ))}
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {CHAMPS_PREFIXES.map(({ cle, libelle, placeholder }) => (
            <div className="form-group min-w-0" key={cle}>
              <label className="form-label" htmlFor={`${idPrefixes}-${cle}`}>{libelle}</label>
              <input
                id={`${idPrefixes}-${cle}`}
                type="text"
                autoComplete="off"
                maxLength={LONGUEUR_MAX_PREFIXE}
                value={societe[cle] ?? ''}
                placeholder={placeholder}
                disabled={!modifiable}
                aria-describedby={`${idPrefixes}-aide`}
                onChange={(e) => majChamp(cle, e.target.value)}
                className="form-input"
              />
            </div>
          ))}
          <p id={`${idPrefixes}-aide`} className="md:col-span-2 -mt-2 text-xs text-gray-500">{AIDE_PREFIXES}</p>
        </div>

        <IdentiteFiscaleSociete
          valeurs={fiscal}
          onChange={setFiscal}
          modifiable={modifiable}
          coordonneesBancaires={avecCoordonneesBancaires(societe)}
        />

        <div className="form-group">
          <label className="form-label">Pied de page des documents (mentions légales, conditions de règlement)</label>
          <textarea
            value={societe.piedFacture ?? ''}
            disabled={!modifiable}
            onChange={(e) => majChamp('piedFacture', e.target.value)}
            className="form-input"
            rows={3}
          />
        </div>

        <div>
          <h2 className="font-semibold flex items-center gap-2 text-gray-800 mb-1"><Palette size={18} /> Couleurs des documents</h2>
          <p className="text-sm text-gray-500 mb-3">En-tête des devis, factures, avoirs, comptes rendus, contrats et rapports de chantier.</p>
          <label className="flex items-center gap-3 text-sm">
            <input
              type="color"
              aria-label="Couleur des documents PDF"
              value={societe.couleurPrimaire || '#1e3a8a'}
              disabled={!modifiable}
              onChange={(e) => majChamp('couleurPrimaire', e.target.value)}
              style={{ width: 44, height: 32, padding: 0, border: 'none', background: 'none' }}
            />
            Couleur des documents PDF
          </label>
        </div>

        <CouleursInterfaceSociete
          couleurs={societe}
          modifiable={modifiable}
          onChange={(champ: keyof CouleursInterface, valeur) => setSociete((s) => (s ? { ...s, [champ]: valeur } : s))}
        />

        {modifiable ? (
          <button type="submit" disabled={enCours} className="btn btn-primary flex items-center gap-2">
            <Save size={16} /> {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        ) : (
          <p className="text-sm text-gray-500">Seul un super administrateur peut modifier ces informations.</p>
        )}
      </form>

      <div className="bg-white border border-gray-100 rounded-xl p-5">
        <ExerciceComptable modifiable={modifiable} />
      </div>
    </div>
  );
};

export default Societe;
