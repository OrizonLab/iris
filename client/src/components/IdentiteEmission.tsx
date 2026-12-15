import { IdCard } from 'lucide-react';
import { porteDesCopies, sectionsIdentiteEmission, titreIdentiteEmission, AUCUN_BLOC_PAIEMENT_AVOIR, type LigneIdentite, type PieceAvecCopies } from '../lib/identiteEmission';

// Identité à l'émission d'une pièce (lot FE-2a-2), sous la liste des factures, comme « Origine de la facture » et
// « Règlements » : copies du client et de son site de facturation, bloc paiement et option pour les débits, figés à
// l'émission et rendus par GET /api/factures (droits de la facture). Lecture seule ; rien ne s'imprime (Q12 A), sauf le SIREN et le numéro de TVA du client depuis le lot
// « PDF des factures et des avoirs » (exception décidée par Nelson le 15-12-2026, « Oui aux deux »). Composant à
// part de Factures.tsx (règle permanente 2) ; logique d'affichage : lib/identiteEmission.ts.

// Bouton de la ligne d'une pièce : rien pour un brouillon ni pour une pièce qui ne porte pas les copies du client.
export function BoutonIdentiteEmission({ piece, ouvert, onBasculer }: { piece: PieceAvecCopies; ouvert: boolean; onBasculer: () => void }) {
  if (!porteDesCopies(piece)) return null;
  return <button type="button" className="btn btn-secondary" aria-expanded={ouvert} aria-controls="identite-emission" onClick={onBasculer}><IdCard size={16} /> Identité à l’émission</button>;
}

function Lignes({ titre, lignes }: { titre: string; lignes: LigneIdentite[] }) {
  return (
    <div className="space-y-2">
      <h3 className="font-medium">{titre}</h3>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        {lignes.map((ligne) => (
          <div key={ligne.libelle} className="contents">
            <dt className="text-gray-500">{ligne.libelle}</dt>
            <dd className="break-words">{ligne.valeur}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function IdentiteEmission({ piece, onFermer }: { piece: PieceAvecCopies; onFermer: () => void }) {
  const { client, paiement, optionDebits } = sectionsIdentiteEmission(piece);
  return (
    <section id="identite-emission" role="region" aria-label="Identité à l’émission" className="rounded-xl border bg-white p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{titreIdentiteEmission(piece)}</h2>
        <button type="button" className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
      <p className="text-sm text-gray-600">Données copiées à l’émission : une modification ultérieure de la fiche du client ou de la société ne les change pas.</p>
      <Lignes titre="Client" lignes={client} />
      {paiement ? <Lignes titre="Paiement" lignes={paiement} /> : (
        <div className="space-y-2"><h3 className="font-medium">Paiement</h3><p className="text-sm text-gray-600">{AUCUN_BLOC_PAIEMENT_AVOIR}</p></div>
      )}
      <Lignes titre="TVA" lignes={[{ libelle: 'Option pour les débits', valeur: optionDebits }]} />
    </section>
  );
}
