// Elements DynamoDB partages entre lots (docs/data-model.md). UN ecrivain par type: voir le tableau du modele.
// Les schemas Zod valident ce qu'un lot lit d'un autre lot. Aucun contenu de cours dans les journaux (design 4.9).
import { z } from 'zod';
import { SUBJECTS } from './scans.js';

/** Identifiant de question: <docId>:<qcm|gap>:<nn>. Unique entre fiches (cle de tentative ATT#<questionId>#<date>). */
export const questionId = (docId: string, kind: 'qcm' | 'gap', nn: number): string => `${docId}:${kind}:${String(nn).padStart(2, '0')}`;
export const QuestionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}:(qcm|gap):[0-9]{2}$/);
export function parseQuestionId(id: string): { docId: string; kind: 'qcm' | 'gap'; nn: number } {
  const m = /^([A-Za-z0-9_-]{1,64}):(qcm|gap):([0-9]{2})$/.exec(id);
  if (!m) throw new RangeError('questionId invalide');
  return { docId: m[1], kind: m[2] as 'qcm' | 'gap', nn: Number(m[3]) };
}

export const JobStateSchema = z.enum(['en_attente_envoi', 'verification_fichier', 'transcription', 'a_confirmer', 'verification', 'generation', 'termine', 'rejete', 'echec', 'expire']);

/** Job (ecrit par L2a). TTL 7 jours. `coutCentimes` = somme mesuree des appels Bedrock (L2a + L2b). */
export const JobItemSchema = z.object({
  PK: z.string(),
  SK: z.string(),
  familyId: z.string(),
  state: JobStateSchema,
  pages: z.number().int().min(1).max(10),
  coutCentimes: z.number().int().min(0).default(0),
  createdAt: z.string(),
  /** M1 #90: `revision` = modification d'un cours confirme (jamais un scan). Absent: un scan. */
  kind: z.enum(['revision']).optional(),
  docId: z.string().optional(),
  ttl: z.number().int(),
  // Contrat 1.3 (FEAT-A), tous facultatifs: un job cree avant 1.3 reste valide.
  stage: z.enum(['fiche', 'verification']).optional(),
  readPages: z.array(z.number().int().min(1).max(10)).max(10).optional(), // ensemble des pages lues (idempotent)
  contentTypes: z.array(z.enum(['image/jpeg', 'image/png'])).min(1).max(10).optional(),
  folderId: z.string().optional(),
  suggestedSubject: z.enum(SUBJECTS).optional(),
  suggestedTopic: z.string().max(80).optional(),
  subjectChoice: z.enum(SUBJECTS).optional(),
  topicChoice: z.string().max(80).optional(),
  // Sections (decoupage en fiches): plan fixe a la confirmation, avec les identifiants de fiches deja attribues (reprise sans doublon).
  coursId: z.string().optional(),
  docIds: z.array(z.string()).max(6).optional(),
  sections: z.array(z.object({ fromSentenceId: z.string(), subject: z.enum(SUBJECTS), topic: z.string().max(80).optional(), title: z.string().max(200).optional(), folderId: z.string().optional(), ignore: z.boolean().default(false), docId: z.string().optional() })).max(6).optional(),
});

/** Fiche (ecrit par L2a). `empreinteMinHash` = 64 entiers (Jaccard sur groupes de 5 mots, seuil 0,85, meme famille). */
export const FicheItemSchema = z.object({
  PK: z.string(),
  SK: z.string(),
  titre: z.string(),
  matiere: z.enum(SUBJECTS),
  empreinteMinHash: z.array(z.number().int()).length(64),
  pagesConsommees: z.number().int().min(0),
  doublon: z.boolean().default(false),
  createdAt: z.string(),
  // Contrat 1.3 (FEAT-A), facultatifs: une fiche ancienne n'a ni sujet, ni dossier, ni nombre de pages.
  sujet: z.string().max(80).optional(),
  dossierId: z.string().optional(),
  pages: z.number().int().min(1).max(10).optional(),
  coursId: z.string().optional(),
  sectionIndex: z.number().int().min(0).max(5).optional(),
  sectionCount: z.number().int().min(1).max(6).optional(),
  /** Q1: taille de la banque de questions (QCM + trous). Absent sur une fiche ancienne. */
  nbQuestions: z.number().int().min(0).max(198).optional(),
  /** M1 #90: numeros d'affirmations retires par une modification du cours (200 au plus). Ecrit par `rev-commit` seul. */
  claimsRetired: z.array(z.number().int().min(1).max(99)).max(200).optional(),
  /** M1 #90: nombre de modifications faites (ecrit en DERNIER par `rev-commit`). */
  rev: z.number().int().min(0).optional(),
});

/** Dossier de l'eleve (contrat 1.3). `nomCle` = `labelKey(nom)`: unicite sans casse ni accents. Pas de liste de fiches: l'appartenance est portee par la fiche (`dossierId`). */
export const FolderItemSchema = z.object({
  PK: z.string(),
  SK: z.string().startsWith('FOLDER#'),
  nom: z.string().min(1).max(60),
  nomCle: z.string().min(1),
  createdAt: z.string(),
});

/** QCM (ecrit par L2a). `cle` n'est JAMAIS renvoyee au client avant la reponse. */
export const QcmItemSchema = z.object({
  PK: z.string(),
  SK: z.string(),
  questionId: QuestionIdSchema,
  enonce: z.string(),
  choix: z.array(z.string()).length(4),
  cle: z.number().int().min(0).max(3),
  claimId: z.string(),
  /** M1 #90: question sortie du tirage apres une modification du cours (jamais supprimee: l'historique et les points la citent). */
  retiree: z.boolean().optional(),
  /** #169: cause du retrait quand elle est connue (`fix:<reportId>`); une reactivation ne touche que ses propres retraits. Absent = cause M1 d'avant. */
  retireePar: z.string().max(80).optional(),
  /** V1: question nee d'une affirmation validee (non verifiee). Tirable seulement tant que `VALID#` existe; jamais partageable, hors classement. */
  viaValidation: z.boolean().optional(),
});

/** Trou (ecrit par L2a). La comparaison normalise casse, accents et espaces. */
export const GapItemSchema = z.object({
  PK: z.string(),
  SK: z.string(),
  questionId: QuestionIdSchema,
  phrase: z.string(),
  attendu: z.string(),
  claimId: z.string(),
  /** M1 #90: voir `QcmItemSchema.retiree`. */
  retiree: z.boolean().optional(),
  /** #169: voir `QcmItemSchema.retireePar`. */
  retireePar: z.string().max(80).optional(),
  /** V1: voir `QcmItemSchema.viaValidation`. */
  viaValidation: z.boolean().optional(),
});

/** Affirmation (ecrite par L2a aux etapes 5 et 6; jamais modifiee ensuite). */
export const ClaimItemSchema = z.object({
  PK: z.string(),
  SK: z.string(),
  texte: z.string(),
  origine: z.object({ page: z.number().int().min(1), phraseId: z.string().regex(/^p[0-9]+-s[0-9]+$/), extrait: z.string() }),
  type: z.string(),
  aRisque: z.boolean(),
});

/** Verdict (ecrit par L2b seul). Assemble avec CLAIM# par docs-read (L2a). */
export const VerdictItemSchema = z.object({
  PK: z.string(),
  SK: z.string(),
  statut: z.enum(['verifiee', 'erreur', 'non_verifiable', 'non_factuelle']),
  niveau: z.number().int().min(1).max(3).optional(),
  secondeLecture: z.boolean().default(false),
  sources: z.array(z.object({ passageId: z.string(), url: z.string(), site: z.string(), titre: z.string(), extrait: z.string(), niveau: z.number().int().min(1).max(3) })),
});

export const SignalementItemSchema = z.object({
  PK: z.string(),
  SK: z.string(),
  docId: z.string(),
  /** Eleve proprietaire de la fiche signalee: le signalement part avec lui (suppression). Absent sur les anciens signalements. */
  studentId: z.string().optional(),
  claimId: z.string().optional(),
  commentaire: z.string().max(500),
  statut: z.enum(['ouvert', 'valide', 'rejete']),
  createdAt: z.string(),
  /** #169: proposition du modele (calculee une fois, a l'ouverture par le parent). */
  proposition: z.object({ action: z.enum(['corriger', 'retirer', 'aucune']), texte: z.string().max(600).optional(), raison: z.string().max(240).optional(), erreur: z.string().max(40).optional() }).optional(),
  /** #169: correction appliquee ou en cours (revisionId du job M1, action). */
  fix: z.object({ revisionId: z.string(), action: z.enum(['corriger', 'retirer']), at: z.string() }).optional(),
  /** #169: l'XP de ce signalement est deja verse (une annulation puis une nouvelle validation ne le verse pas deux fois). */
  xpPaid: z.boolean().optional(),
});

/** #169: trace d'une correction ou d'un retrait (docs/REPORTFIX-design.md 6). `ancienTexte`: texte de cours, meme duree de vie que la fiche. */
export const FixItemSchema = z.object({
  PK: z.string(),
  SK: z.string().startsWith('FIX#'),
  docId: z.string(),
  studentId: z.string(),
  coursId: z.string(),
  phraseId: z.string(),
  action: z.enum(['corriger', 'retirer']),
  ancienTexte: z.string().max(2000),
  nouveauTexte: z.string().max(2000).optional(),
  /** Phrase qui precedait (retrait): pour la remettre a sa place. */
  apres: z.string().nullable().optional(),
  /** Bloc et page de la phrase retiree (restauration a sa place). */
  bloc: z.string().nullable().optional(),
  page: z.number().int().optional(),
  /** Annulation commencee (le texte est restaure; fiche et questions se rejouent). */
  undoing: z.boolean().optional(),
  revisionId: z.string(),
  parSub: z.string(),
  leIso: z.string(),
  annuleLe: z.string().optional(),
  annulePar: z.string().optional(),
  /** Etat de la fiche avant (resume, paragraphes, rappel): recopie a l'annulation, sans appel de modele. */
  fiche: z.object({ resume: z.string().optional(), body: z.array(z.unknown()).optional(), recall: z.array(z.unknown()).optional(), nbQuestions: z.number().optional() }).optional(),
});

/** Interface L2a -> L2b (une seule Lambda `verify-run`). Aucun texte dans l'etat Step Functions. */
export const VerifyInputSchema = z.object({ jobId: z.string(), docId: z.string(), budgetRestantCentimes: z.number().int().min(0) });
export const VerifyOutputSchema = z.object({ coutCentimes: z.number().int().min(0), nbVerifiees: z.number().int().min(0), nbErreurs: z.number().int().min(0), nbNonVerifiables: z.number().int().min(0) });
export type VerifyInput = z.infer<typeof VerifyInputSchema>;
export type VerifyOutput = z.infer<typeof VerifyOutputSchema>;

/** Cours complet corrige (contrat 1.3), en-tete: `STUDENT#<sid> / COURS#<coursId>`. Conserve jusqu'a suppression (eleve ou parent), sans TTL. */
export const CoursItemSchema = z.object({
  PK: z.string(),
  SK: z.string().regex(/^COURS#[A-Za-z0-9_-]{1,64}$/),
  jobId: z.string(),
  /** Jobs qui ont construit le cours (le scan d'origine et ses ajouts); absent: `[jobId]` (cours ancien). */
  jobIds: z.array(z.string()).max(30).optional(),
  pages: z.number().int().min(1).max(30),
  createdAt: z.string(),
  nbPhrases: z.number().int().min(1),
  sections: z.array(z.object({ fromSentenceId: z.string(), subject: z.enum(SUBJECTS), topic: z.string().max(80).optional(), title: z.string().max(200).optional(), folderId: z.string().optional(), ignore: z.boolean(), docId: z.string().optional(), statut: z.enum(['fiche', 'ignoree', 'sans_fiche']) })).min(1).max(20),
});
/** Texte d'une page du cours: `STUDENT#<sid> / COURS#<coursId>#T<nn>`. Memes phrases que `JOB#.../TEXT#`, mais durables et corrigees. */
export const CoursTextItemSchema = z.object({
  PK: z.string(),
  SK: z.string().regex(/^COURS#[A-Za-z0-9_-]{1,64}#T[0-9]{2}$/),
  page: z.number().int().min(1).max(30),
  sentences: z.array(z.object({ id: z.string().regex(/^p[0-9]+-s[0-9]+$/), text: z.string().max(2000), pages: z.array(z.number().int().min(1).max(30)).min(1).max(4).optional(), added: z.boolean().optional() })),
});

/** Bloc du cours (contrat 1.5). */
export const BlockSchema = z.object({
  id: z.string().regex(/^b[0-9]+$/),
  kind: z.enum(['titre', 'paragraphe', 'liste', 'formule', 'figure']),
  level: z.number().int().min(1).max(3).optional(),
  ordered: z.boolean().optional(),
  sentenceIds: z.array(z.string().regex(/^p[0-9]+-s[0-9]+$/)).max(200).optional(),
  figureId: z.string().regex(/^f[0-9]+$/).optional(),
});
/** Figure du cours SANS url (l'url est signee a la lecture). `boxInvalid` n'existe que dans le job, jamais dans le cours. */
export const FigureMetaSchema = z.object({
  figureId: z.string().regex(/^f[0-9]+$/),
  page: z.number().int().min(1).max(30),
  kind: z.enum(['schema', 'graphique', 'tableau', 'carte', 'photo', 'autre']),
  alt: z.string().min(1).max(300),
  caption: z.string().max(200).optional(),
  box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
});
/** `STUDENT#<sid> / COURS#<coursId>#B` (R1): blocs (400 au plus) et figures conservees (8 au plus). Pas de drapeau `doubt`: il n'a de sens qu'avant la confirmation. */
export const CoursBlocksItemSchema = z.object({
  PK: z.string(),
  SK: z.string().regex(/^COURS#[A-Za-z0-9_-]{1,64}#B$/),
  blocks: z.array(BlockSchema).max(1200),
  figures: z.array(FigureMetaSchema).max(24),
});

/** M1 #90: numeros des affirmations retirees d'une fiche par une modification du cours (la fiche reste lisible, ces affirmations n'en font plus partie). */
export function retiredClaims(fiche: Record<string, unknown> | undefined): Set<number> {
  const a = fiche?.claimsRetired;
  return new Set(Array.isArray(a) ? a.map(Number).filter(Number.isFinite) : []);
}

// --- S1 #34 (docs/S1-design.md 6): partage de QCM par lien. Aucune table ni index nouveau.
/** Drapeau du parent sur l'element eleve (`FAMILY#<fid>` / `STUDENT#<sid>`): partage de QCM actif. Absent = ferme. Ecrit par `students-update` seul. */
export const StudentSharingSchema = z.object({ sharing: z.boolean().optional() });

const ShareStateSchema = z.enum(['actif', 'suspendu']);
/** Question de la copie figee: AUCUN identifiant de fiche, de question ou d'affirmation. */
export const ShareQuestionSchema = z.object({
  kind: z.enum(['qcm', 'gap']),
  prompt: z.string().max(1000),
  choices: z.array(z.string().max(300)).length(4).optional(),
  answer: z.number().int().min(0).max(3).optional(),
  expected: z.string().max(300).optional(),
});
/** `SHARE#<hache>` / `META`: copie figee publique. Aucun champ d'identite (`sid`, `fid`, `docId` absents). `ttl` = `expiresAt` + 2 jours (nettoyage seulement). */
export const ShareItemSchema = z.object({
  PK: z.string().regex(/^SHARE#[0-9a-f]{64}$/),
  SK: z.literal('META'),
  shareId: z.string(),
  title: z.string().min(3).max(60),
  subject: z.enum(SUBJECTS).optional(),
  questions: z.array(ShareQuestionSchema).min(5).max(20),
  createdAt: z.string(),
  expiresAt: z.string(),
  state: ShareStateSchema,
  reports: z.number().int().min(0),
  docRev: z.number().int().min(0),
  ttl: z.number().int(),
});
/** `STUDENT#<sid>` / `SHAREREF#<k>` (k de 1 a 5): reference du proprietaire. Pas de jeton. Schema de reference des limites normales: avec limits=off (dev), `k` peut depasser 5 (et `famSlot` 10); aucun code d'execution ne valide ces elements avec ce schema. */
export const ShareRefItemSchema = z.object({
  PK: z.string(),
  SK: z.string().regex(/^SHAREREF#[1-5]$/),
  shareId: z.string(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  docId: z.string(),
  title: z.string().min(3).max(60),
  count: z.number().int().min(5).max(20),
  createdAt: z.string(),
  expiresAt: z.string(),
  famSlot: z.number().int().min(1).max(10),
  ttl: z.number().int(),
});
/** `FAMILY#<fid>` / `SHARESLOT#<k>` (k de 1 a 10): emplacement famille. */
export const ShareSlotItemSchema = z.object({
  PK: z.string(),
  SK: z.string().regex(/^SHARESLOT#([1-9]|10)$/),
  sid: z.string(),
  expiresAt: z.string(),
  ttl: z.number().int(),
});
