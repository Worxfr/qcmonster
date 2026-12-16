import { describe, expect, it } from 'vitest';
import { ErrorSchema } from '../../shared/contract/generated/schemas';
import { ApiError } from './api';
import { AuthFlowError } from './auth';
import { BY_CODE, describeError, shortRequestId } from './errors';

const api = (status: number, code: string, message = 'x', resetDate?: string, rid?: string) => new ApiError(status, code, message, resetDate, rid);

describe('catalogue', () => {
  it('chaque code du contrat a une entree, avec un code QCM-XXX-NN unique', () => {
    const codes = ErrorSchema.shape.code.options as string[];
    for (const c of codes) expect(BY_CODE[c], c).toBeDefined();
    const ids = Object.values(BY_CODE).map((e) => e.code);
    for (const id of ids) expect(id).toMatch(/^QCM-[A-Z]{3}-\d{2}$/);
    // plusieurs codes du contrat peuvent partager une entree (ex. erreur_interne et indisponible); jamais deux entrees differentes pour un meme identifiant
    const byId = new Map<string, string>();
    for (const e of Object.values(BY_CODE)) {
      const m = typeof e.message === 'function' ? e.message(api(409, 'quota_copies', 'x', '2027-01-01')) : e.message;
      expect(byId.get(e.code) ?? m).toBe(m);
      byId.set(e.code, m);
    }
  });
  it('un message ne contient ni anglais courant ni jargon', () => {
    for (const e of Object.values(BY_CODE)) {
      const m = typeof e.message === 'function' ? e.message(api(409, 'quota_copies')) : e.message;
      expect(m).not.toMatch(/fetch|server|serveur|requête|API|undefined|Error/);
    }
  });
});

describe('describeError', () => {
  it('Failed to fetch (Chrome), Load failed (Safari), NetworkError (Firefox) -> QCM-NET-01 sans texte brut', () => {
    for (const msg of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
      const d = describeError(new TypeError(msg));
      expect(d.code).toBe('QCM-NET-01');
      expect(d.message).not.toMatch(/fetch|Load|Network/);
      expect(d.actions).toContain('retry');
      expect(d.requestId).toBeUndefined();
    }
  });
  it('une erreur ordinaire inconnue ne montre jamais son texte', () => {
    const d = describeError(new Error('boom interne SECRET'));
    expect(d.code).toBe('QCM-APP-02');
    expect(d.message).not.toContain('SECRET');
    expect(describeError('chaine').code).toBe('QCM-APP-02');
  });
  it('statuts sans code du contrat (passerelle)', () => {
    expect(describeError(api(429, 'erreur', 'Too Many Requests')).code).toBe('QCM-LIM-01');
    expect(describeError(api(413, 'erreur', 'Erreur 413')).code).toBe('QCM-FIC-01');
    expect(describeError(api(502, 'erreur', 'Erreur 502')).code).toBe('QCM-SRV-02');
    expect(describeError(api(504, 'erreur', 'Erreur 504')).code).toBe('QCM-SRV-02');
    expect(describeError(api(500, 'erreur_interne', 'Erreur interne', undefined, 'abcDEF12=xyz')).code).toBe('QCM-SRV-01');
    expect(describeError(api(401, 'erreur')).code).toBe('QCM-SES-01');
    expect(describeError(api(404, 'introuvable', 'Introuvable')).code).toBe('QCM-INT-01');
    expect(describeError(api(403, 'interdit', 'Reserve a l\'eleve')).code).toBe('QCM-DRO-01');
    expect(describeError(api(0, 'reseau')).code).toBe('QCM-NET-01');
  });
  it('codes du contrat: 409, 429 trop_rapide, 503 etat_invalide', () => {
    expect(describeError(api(409, 'etat_invalide', 'Réessaie')).code).toBe('QCM-ETA-01');
    expect(describeError(api(429, 'trop_rapide', 'Trop rapide')).code).toBe('QCM-LIM-01');
    expect(describeError(api(503, 'etat_invalide', 'Je ne peux pas corriger')).code).toBe('QCM-SRV-01');
    expect(describeError(api(409, 'code_inconnu_futur')).code).toBe('QCM-ETA-01');
  });
  it('quota avec date de remise a zero', () => {
    expect(describeError(api(429, 'quota_epuise', 'x', '2027-01-01')).message).toContain('01/01/2027');
    expect(describeError(api(429, 'quota_epuise')).message).toContain('mois prochain');
  });
  it('requete_invalide: le message precis du serveur est repris, le message generique non', () => {
    expect(describeError(api(400, 'requete_invalide', 'Il manque une photo')).message).toBe('Il manque une photo');
    expect(describeError(api(400, 'requete_invalide', 'Requête invalide')).message).toMatch(/Vérifie/);
    expect(describeError(api(400, 'requete_invalide', 'Erreur 400')).message).toMatch(/Vérifie/);
  });
  it('identifiant de requete transmis; forme courte en minuscules sur 8 caracteres', () => {
    expect(describeError(api(500, 'erreur_interne', 'Erreur interne', undefined, 'AbCd1234EfGh=')).requestId).toBe('AbCd1234EfGh=');
    expect(shortRequestId('AbCd1234EfGh=')).toBe('abcd1234');
    expect(shortRequestId(undefined)).toBeUndefined();
  });
  it('Cognito: refus = mauvais mot de passe sur l ecran de connexion, session perdue ailleurs', () => {
    const e = Object.assign(new Error('Incorrect username or password.'), { name: 'NotAuthorizedException' });
    expect(describeError(e, { where: 'login' }).code).toBe('QCM-CON-01');
    expect(describeError(e).code).toBe('QCM-SES-01');
    expect(describeError(Object.assign(new Error('x'), { name: 'TooManyRequestsException' })).code).toBe('QCM-CON-02');
    expect(describeError(Object.assign(new Error('x'), { name: 'UserNotConfirmedException' })).code).toBe('QCM-CON-03');
    expect(describeError(new Error('session absente')).code).toBe('QCM-SES-01');
  });
  it('AuthFlowError: son message deja en francais est garde', () => {
    expect(describeError(new AuthFlowError('Ce code est refusé.'))).toMatchObject({ code: 'QCM-CON-04', message: 'Ce code est refusé.' });
  });
  it('jamais d ecran sans issue: toute description propose au moins une action, sauf lien de partage', () => {
    for (const [c, e] of Object.entries(BY_CODE)) if (c !== 'lien_indisponible') expect(e.actions.length, c).toBeGreaterThan(0);
  });
});

describe('TypeError du code', () => {
  it('une TypeError qui n est pas un echec reseau n est pas presentee comme une coupure', () => {
    expect(describeError(new TypeError("Cannot read properties of undefined (reading 'x')")).code).toBe('QCM-APP-02');
  });
});
