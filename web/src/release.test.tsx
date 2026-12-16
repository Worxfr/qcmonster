import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOTES, RELEASE_VERSION, cmpVersion, fetchLiveNotes, newerThan, parseNotes, takeNewVersionNotice } from './release';
import { Nouveautes, ReleaseList } from './screens/Nouveautes';

const entry = (version: string, release = false) => ({ version, date: '2026-12-20', eleves: ['a'], parents: ['b'], release });
afterEach(() => vi.unstubAllGlobals());

describe('versions', () => {
  it('compare numeriquement, pas en texte', () => {
    expect(cmpVersion('0.10.0', '0.9.0')).toBe(1);
    expect(cmpVersion('0.2.0', '0.2.0')).toBe(0);
    expect(cmpVersion('1.0.0', '0.99.99')).toBe(1);
    expect(cmpVersion('0.2.1', '0.3.0')).toBe(-1);
  });
  it('newerThan garde seulement les versions strictement plus recentes', () => {
    const n = { releases: [entry('0.10.0'), entry('0.9.0'), entry('0.2.0')] };
    expect(newerThan(n, '0.9.0').map((r) => r.version)).toEqual(['0.10.0']);
    expect(newerThan(n, '0.10.0')).toEqual([]);
  });
  it('le fichier livre est conforme et la version courante est sa premiere entree', () => {
    expect(NOTES.releases.length).toBeGreaterThan(0);
    expect(RELEASE_VERSION).toBe(NOTES.releases[0].version);
  });
});

describe('parseNotes', () => {
  it('refuse tout ce qui n\'est pas un fichier de notes conforme', () => {
    expect(parseNotes(null)).toBeNull();
    expect(parseNotes('<!doctype html>')).toBeNull();
    expect(parseNotes({ releases: [] })).toBeNull();
    expect(parseNotes({ releases: [{ ...entry('0.2'), }] })).toBeNull();
    expect(parseNotes({ releases: [{ ...entry('0.2.0'), eleves: ['x'.repeat(141)] }] })).toBeNull();
    expect(parseNotes({ releases: [{ ...entry('0.2.0'), parents: [] }, 1] })).toBeNull();
    expect(parseNotes({ releases: [entry('0.2.0')] })?.releases[0].version).toBe('0.2.0');
  });
});

describe('fetchLiveNotes', () => {
  const reply = (body: string, type: string, status = 200) => vi.stubGlobal('fetch', async () => new Response(body, { status, headers: { 'content-type': type } }));
  it('lit un JSON conforme', async () => {
    reply(JSON.stringify({ releases: [entry('0.3.0')] }), 'application/json');
    expect((await fetchLiveNotes())?.releases[0].version).toBe('0.3.0');
  });
  it('exige un type JSON meme si le corps est un JSON valide', async () => {
    reply(JSON.stringify({ releases: [entry('0.3.0')] }), 'text/plain');
    expect(await fetchLiveNotes()).toBeNull();
  });
  it('ignore le index.html du fallback SPA (200, text/html)', async () => {
    reply('<!doctype html><html></html>', 'text/html');
    expect(await fetchLiveNotes()).toBeNull();
  });
  it('ignore un HTML servi avec un faux type JSON, une erreur HTTP et une panne reseau', async () => {
    reply('<!doctype html>', 'application/json');
    expect(await fetchLiveNotes()).toBeNull();
    reply('{}', 'application/json', 500);
    expect(await fetchLiveNotes()).toBeNull();
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    expect(await fetchLiveNotes()).toBeNull();
  });
});

describe('message apres rechargement', () => {
  it('rien au premier lancement, puis une fois seulement quand la version monte', () => {
    expect(takeNewVersionNotice('0.2.0')).toBe(false); // premier lancement: la cle est posee en silence
    expect(takeNewVersionNotice('0.2.0')).toBe(false);
    expect(takeNewVersionNotice('0.3.0')).toBe(true);
    expect(takeNewVersionNotice('0.3.0')).toBe(false);
  });
  it('une version plus ancienne ou une valeur invalide ne declenche rien', () => {
    localStorage.setItem('qcm.release.seen', '0.5.0');
    expect(takeNewVersionNotice('0.4.0')).toBe(false);
    localStorage.setItem('qcm.release.seen', 'n importe quoi');
    expect(takeNewVersionNotice('0.4.0')).toBe(false);
  });
});

describe('page Nouveautes', () => {
  it('affiche les deux rubriques et la version en cours', () => {
    render(<Nouveautes />);
    expect(screen.getByRole('heading', { name: 'Nouveautés' })).toBeInTheDocument();
    expect(screen.getByText(`Tu utilises la version ${RELEASE_VERSION}.`)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Pour toi' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('heading', { name: 'Pour les parents' }).length).toBeGreaterThan(0);
  });
  it('montre les 5 dernieres versions seulement', () => {
    render(<ReleaseList releases={['0.7.0', '0.6.0', '0.5.0', '0.4.0', '0.3.0', '0.2.0'].map((v) => entry(v))} />);
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(5);
    expect(screen.queryByText(/0\.2\.0/)).toBeNull();
  });
  it('le lien technique n\'existe que si la release existe, et pointe vers son tag', () => {
    const { rerender } = render(<ReleaseList releases={[entry('0.2.0', false)]} />);
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<ReleaseList releases={[entry('0.2.0', true)]} />);
    const a = screen.getByRole('link', { name: /Détails techniques/ });
    expect(a).toHaveAttribute('href', 'https://github.com/Worxfr/qcmonster/releases/tag/v0.2.0');
    expect(a).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
