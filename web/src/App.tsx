import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';
import { isActivationRoute } from './activation';
import { AppContext } from './app-context';
import { isSignedIn, mockRole, onSignedOut, signOut } from './auth';
import { Icon, type IconName } from './components/Icon';
import { Logo } from './components/Logo';
import { Back, ErrorBox, Loading } from './components/ui';
import { MOCK_AUTH, REPORTFIX_ENABLED, SHARE_ENABLED, SIGNUP_ENABLED } from './env';
import { errMsg, useLoad } from './hooks';
import { describedOf } from './errors';
import { ReportProblem } from './components/ReportProblem';
import { useRoute } from './router';
import { Admin, useIsAdmin } from './screens/Admin';
import { Activate } from './screens/Activate';
import { CreateFamily } from './screens/CreateFamily';
import { DocView as Doc } from './screens/Doc';
import { ForgotPassword } from './screens/ForgotPassword';
import { Game } from './screens/Game';
import { Profile } from './screens/Profile';
import { Home } from './screens/Home';
import { Login } from './screens/Login';
import { Parent } from './screens/Parent';
import { PolicyAgain } from './screens/PolicyAgain';
import { Suivi, SuiviTest } from './screens/Suivi';
import { Signalement, Signalements } from './screens/Signalements';
import { Tests, TestDetailView } from './screens/Tests';
import { Policy } from './screens/Policy';
import { Nouveautes } from './screens/Nouveautes';
import { Signup } from './screens/Signup';
import { JobView } from './screens/Job';
import { Scan } from './screens/Scan';
import { Docs } from './screens/Docs';
import { Folders } from './screens/Folders';
import { Cours } from './screens/Cours';
import { Modifier } from './screens/Modifier';
import { MyShares, ShareCreate } from './screens/Share';
import { Quiz } from './screens/Quiz';
import { Exercices } from './screens/Exercices';
import { Exercice } from './screens/Exercice';
import { Copie } from './screens/Copie';
import { Practice } from './screens/Practice';
import type { Me, Progress } from './types';

export function App() {
  const [signed, setSigned] = useState(isSignedIn);
  const [activating, setActivating] = useState(isActivationRoute);
  useEffect(() => onSignedOut(() => setSigned(false)), []);
  const route = useRoute();
  if (route === '/politique') return <Policy />; // lisible sans connexion
  if (route === '/nouveautes') return <Nouveautes />; // notes de version, lisibles sans connexion
  if (activating) return <Activate onDone={() => setActivating(false)} />;
  if (!signed && SIGNUP_ENABLED && route === '/inscription') return <Signup onDone={() => setSigned(true)} />;
  if (!signed && SIGNUP_ENABLED && route === '/mot-de-passe-oublie') return <ForgotPassword />;
  if (!signed) return <Login onDone={() => setSigned(true)} />;
  if (route === '/admin') return <Admin />; // hors Shell: un administrateur sans famille n'a pas de profil (/me 404)
  return <Shell />;
}

function Shell() {
  const [me, setMe] = useState<Me | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [badges, setBadges] = useState<string[]>([]);
  const [noFamily, setNoFamily] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const route = useRoute();
  const isAdmin = useIsAdmin();

  const refreshProgress = useCallback(async () => {
    try {
      setProgress(await api.progress());
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    let live = true;
    api.me().then(
      (m) => {
        if (!live) return;
        const role = MOCK_AUTH ? (mockRole() ?? m.role) : m.role; // en mock, l'API renvoie toujours le meme profil
        setMe({ ...m, role });
        if (role === 'eleve') void refreshProgress();
      },
      (e) => {
        if (!live) return;
        // Parent invité qui n'a pas encore de famille: le profil est absent (404). Un 403 reste une erreur affichée (compte suspendu ou sans droit).
        if (e instanceof ApiError && e.status === 404) setNoFamily(true);
        else setError(errMsg(e));
      },
    );
    return () => {
      live = false;
    };
  }, [refreshProgress, attempt]);

  const addBadges = useCallback((ids: string[]) => {
    setBadges((cur) => Array.from(new Set([...cur, ...ids])));
  }, []);

  if (!me && noFamily) return <CreateFamily onReady={() => { setNoFamily(false); setError(null); setAttempt((n) => n + 1); }} />;
  if (!me) {
    return (
      <main className="page">
        {error ? <ErrorBox message={error} /> : <Loading />}
        {error && <button className="btn" onClick={() => { setError(null); setAttempt((n) => n + 1); }}>Réessayer</button>}
        {error && <button className="btn btn-ghost" onClick={signOut}>Se déconnecter</button>}
        {error && describedOf(error)?.actions.includes('report') && <ReportProblem described={describedOf(error)} />}
      </main>
    );
  }

  const parent = me.role === 'parent';
  const [, seg, arg, arg2] = route.split('?')[0].split('/');
  const query = new URLSearchParams(route.split('?')[1] ?? '');
  const id = arg ? decodeURIComponent(arg) : '';
  const id2 = arg2 ? decodeURIComponent(arg2) : '';
  let body;
  // Le texte de la politique a changé: le parent la relit avant tout (re-acceptation, H1-W).
  if (parent && me.policyOutdated) return <PolicyAgain onDone={() => setMe({ ...me, policyOutdated: undefined })} />;
  if (parent && seg === 'eleve' && id) body = <ParentCourses sid={id} />;
  else if (parent && REPORTFIX_ENABLED && seg === 'signalements' && id) body = <Signalement key={id} id={id} />; // #169
  else if (parent && REPORTFIX_ENABLED && seg === 'signalements') body = <Signalements />;
  else if (parent && seg === 'suivi' && id && id2) body = <SuiviTest sid={id} testId={id2} />;
  else if (parent && seg === 'suivi' && id) body = <Suivi sid={id} />;
  else if (parent) body = <Parent />;
  else if (seg === 'scan' && id === 'ajout' && id2) body = <Scan key={id2} coursId={id2} />; // ajout de pages a un cours (F10)
  else if (seg === 'scan') body = <Scan />;
  else if (seg === 'job' && id) body = <JobView id={id} />;
  else if (seg === 'doc' && id) body = <Doc id={id} claimId={id2 || undefined} />;
  else if (seg === 'quiz' && id) body = <Quiz key={route} docId={id} size={Number(query.get('size')) || undefined} />;
  else if (seg === 'entrainement') body = <Practice key={route} docIds={query.get('docIds')?.split(',').filter(Boolean)} folderId={query.get('folderId') ?? undefined} />;
  else if (seg === 'exercices' && id) body = <Exercices key={id} docId={id} />;
  else if (seg === 'exercice' && id) body = <Exercice key={id} id={id} />;
  else if (seg === 'copie' && id) body = <Copie key={id} id={id} />;
  else if (SHARE_ENABLED && seg === 'partager' && id) body = <ShareCreate key={id} docId={id} />; // partage de QCM (S1 #34)
  else if (SHARE_ENABLED && seg === 'partages') body = <MyShares />;
  else if (seg === 'profil') body = <Profile />;
  else if (seg === 'jeu') body = <Game />;
  else if (seg === 'tests' && id) body = <TestDetailView id={id} />;
  else if (seg === 'tests') body = <Tests />;
  else if (seg === 'docs') body = <Docs />;
  else if (seg === 'folders') body = <Folders />;
  else if (seg === 'cours' && id && id2 === 'modifier') body = <Modifier key={id} id={id} />; // modifier un cours confirme (M1 #90)
  else if (seg === 'cours' && id) body = <Cours id={id} />;
  else body = <Home />;

  const tab = (path: string, label: string, icon: IconName, active: boolean) => (
    <a href={`#${path}`} aria-current={active ? 'page' : undefined}><Icon name={icon} size={26} />{label}</a>
  );

  return (
    <AppContext.Provider value={{ me, progress, setProgress, refreshProgress, earnedBadges: badges, addBadges }}>
      <a className="skip" href="#contenu">Aller au contenu</a>
      <header className="top">
        <Logo />
        {isAdmin && <a className="link" href="#/admin">Invitations</a>}
        <button className="link" onClick={signOut}>Déconnexion</button>
      </header>
      <main id="contenu" className="page" tabIndex={-1}>
        {error && <ErrorBox message={error} />}
        {body}
      </main>
      {!parent && (
        <nav className="tabs" aria-label="Navigation principale">
          {tab('/', 'Accueil', 'home', !seg)}
          {tab('/docs', 'Cours', 'courses', seg === 'docs' || seg === 'doc' || seg === 'quiz' || seg === 'entrainement' || seg === 'folders' || seg === 'cours' || seg === 'exercices' || seg === 'exercice' || seg === 'copie')}
          {tab('/scan', 'Scanner', 'scan', seg === 'scan' || seg === 'job')}
          {tab('/tests', 'Tests', 'tests', seg === 'tests')}
          {tab('/jeu', 'Jeu', 'game', seg === 'jeu')}
        </nav>
      )}
    </AppContext.Provider>
  );
}

/** Vue parent, lecture seule: les cours d'un eleve de la famille (jamais le texte ni les photos). */
function ParentCourses({ sid }: { sid: string }) {
  const d = useLoad(() => api.dashboard(), []);
  const pseudo = d.data?.students.find((s) => s.student.studentId === sid)?.student.displayName;
  return (
    <>
      <Back href="#/">Tableau de bord</Back>
      <Docs studentId={sid} pseudo={pseudo} />
    </>
  );
}
