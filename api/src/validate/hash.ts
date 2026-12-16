// Empreinte du texte d'une affirmation au moment de la validation (V1). L'affirmation est immuable aujourd'hui; l'empreinte protege d'une evolution future.
import { createHash } from 'node:crypto';

export const claimHash = (texte: string): string => createHash('sha256').update(texte).digest('hex');
