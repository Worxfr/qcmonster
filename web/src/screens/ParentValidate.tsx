import { useState } from 'react';
import { api } from '../api';
import { Rich } from '../components/Math';
import { ValidatePanel } from '../components/ValidatePanel';
import { Back, ErrorBox, Loading } from '../components/ui';
import { useLoad } from '../hooks';
import type { Doc } from '../types';
import { VALIDATION_ENABLED } from '../env';
import { validatedClaims } from '../validated';

/**
 * V1: vue parent d'une fiche pour valider ou annuler (docs/VALIDATED-design.md 4). Le parent voit le texte des affirmations (jamais les photos ni le cours),
 * peut valider, annuler la validation de l'élève, et lancer la création des questions.
 */
export function ParentValidate({ docId }: { docId: string }) {
  const d = useLoad(() => api.doc(docId), [docId]);
  const [fresh, setFresh] = useState<Doc | null>(null);
  if (!VALIDATION_ENABLED) return <ErrorBox message="Cette page n'est pas disponible." />;
  if (d.loading) return <Loading />;
  if (!d.data) return <ErrorBox message={d.error} />;
  const doc = fresh?.docId === docId ? fresh : d.data;
  const n = validatedClaims(doc.claims).length;
  return (
    <>
      <Back href="#/">Tableau de bord</Back>
      <h1><Rich text={doc.title} /></h1>
      <p className="muted">{n > 0 ? (n > 1 ? `${n} affirmations validées, non vérifiées dans des sources.` : '1 affirmation validée, non vérifiée dans des sources.') : 'Aucune affirmation validée pour le moment.'}</p>
      <ValidatePanel docId={docId} doc={doc} viewer="parent" onDoc={setFresh} />
      {doc.claims.every((c) => c.status !== 'non_verifiable') && <p className="muted">Rien à valider ici : les affirmations de cette fiche ont été vérifiées dans des sources.</p>}
    </>
  );
}
