import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { CODE_SESSION_KINDS, repoOf } from '@/capture/turn';
import { askSuggestions } from '@/components/discussion/ask-suggestions';
import { runSearch } from '@/components/search/run-search';
import { SearchFilters } from '@/components/search/search-filters';
import { fromSearchParams } from '@/components/search/url-state';
import {
  countLabel,
  pageCount,
  queryTerms,
  toResultViews,
  unknownPeopleMessage,
} from '@/components/search/view-model';
import { AboutWidget } from '@/components/verre/recherche/about-widget';
import { AskChips, Greeting, HomeAsk, PointWidget } from '@/components/verre/recherche/home';
import { AgentsWidget, DocsWidget, ToolsWidget } from '@/components/verre/recherche/more-widgets';
import { ReplyDrafts } from '@/components/verre/recherche/reply-drafts';
import { SearchBar } from '@/components/verre/recherche/search-bar';
import { SearchResults } from '@/components/verre/recherche/search-results';
import { WeekCalendar } from '@/components/verre/recherche/week-calendar';
import { HomeGrid } from '@/components/verre/recherche/widgets';
import { parisTime } from '@/lib/agenda';
import { briefKey } from '@/lib/brief';
import { dayLabel, dayPart } from '@/lib/day-part';
import { linesOf } from '@/lib/fiche-view';
import { toolStates } from '@/lib/home-tools';
import { agendaIsStale, readWeek } from '@/server/agenda/agenda';
import { readBriefMarks } from '@/server/agenda/briefs';
import { readOnboardingMember } from '@/server/auth/onboarding';
import { requireUserContext } from '@/server/auth/session';
import type { TenantContext } from '@/server/auth/tenant-context';
import { getViewerProfile } from '@/server/auth/viewer';
import { ABOUT_MAX_CHARS } from '@/server/briefing/about';
import { readAboutSuggestion } from '@/server/briefing/about-suggestion';
import { refreshShownBriefing } from '@/server/briefing/briefings';
import { enqueueAgendaRefresh } from '@/server/briefing/queue';
import { listConnections } from '@/server/connectors/connections';
import { type HomeBriefing, homeBriefings } from '@/server/discussion/citation-sources';
import { listDocuments } from '@/server/documents/documents';
import { env } from '@/server/env';
import { getLlm } from '@/server/llm/get-llm';
import { logError } from '@/server/log';
import { REPONSE_MAX_CHARS } from '@/server/portrait/brouillon-prompt';
import { readFiche } from '@/server/portrait/fiche';
import { readHomeBrouillons, readHomeSansReponse } from '@/server/portrait/screen';
import { parseQuery } from '@/server/search/parse-query';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { q } = fromSearchParams(await searchParams);
  if (q.trim() !== '') return { title: await (await getTranslations('search'))('title') };
  return { title: await (await getTranslations('welcome'))('title') };
}

// `/` : l'Accueil ; `/?q=` : les résultats d'une recherche (avec ses filtres, ses pages, et la réponse de Leon quand un
// modèle est branché ; sans modèle, la recherche marche quand même).
export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireUserContext();
  const { q, page } = fromSearchParams(await searchParams);
  if (q.trim() === '') return <Home ctx={ctx} />;

  const t = await getTranslations('search');
  const locale = await getLocale();
  const now = new Date();
  const found = await runSearch(ctx, q, page);
  const pages = found ? pageCount(found.totalSources) : 1;
  const unknownPeople = found ? unknownPeopleMessage(found.unknownPeople, locale) : null;
  // La réponse en tête porte sur la première page, et seulement quand un modèle est branché.
  const answer = found !== null && found.hits.length > 0 && page === 1 && getLlm(env) !== null;

  return (
    <div className="w-full">
      <h1 className="sr-only">{t('title')}</h1>
      {/* La barre où l'on demande, en haut à gauche de la page, et ses filtres dessous. */}
      <SearchBar query={q} />
      <div className="mt-4">
        <SearchFilters q={q} now={now} />
      </div>
      <div className="mt-8">
        <SearchResults
          // Une autre recherche, une autre page : le panneau et la réponse repartent de zéro.
          key={`${q}\u0000${page}`}
          q={q}
          page={page}
          pages={pages}
          results={found ? toResultViews(found.hits, locale) : []}
          terms={queryTerms(parseQuery(q, now).text)}
          count={found ? countLabel(found.totalSources, locale) : ''}
          unknownPeople={unknownPeople}
          failed={found === null}
          answer={answer}
        />
      </div>
    </div>
  );
}

// Le nom du dossier d'un point : son dépôt, ou le titre de sa session de code la plus récente (un dossier sans dépôt
// n'a qu'une clé chiffrée). Les sources d'un point viennent dans l'ordre de ses numéros, les sessions d'abord.
function pointLabel(point: HomeBriefing): string | null {
  const repo = repoOf(point.project);
  if (repo) return repo.split('/')[1] ?? repo;
  const kinds: readonly string[] = CODE_SESSION_KINDS;
  return point.sources.find((source) => kinds.includes(source.kind))?.title ?? null;
}

// Une partie facultative de l'Accueil : sa panne ne prive pas du reste (elle est notée).
const optional = <T,>(what: string, read: Promise<T>) =>
  read.catch((error) => {
    logError(what, error);
    return null;
  });

/**
 * L'Accueil (la maquette du 02/12) : le bonjour et sa date, « Personnaliser », le champ où l'on demande et ses questions
 * à essayer, puis la grille des widgets : ses mails (les agents « Brouillons de réponse » et « Relances »), sa semaine,
 * le point du matin (un dossier par carte) et la proposition « À propos de vous » quand Leon en a une ; et, à ajouter,
 * ses documents récents, ce que ses agents ont préparé et ses outils.
 */
async function Home({ ctx }: { ctx: TenantContext }) {
  const locale = await getLocale();
  const modelAvailable = getLlm(env) !== null;
  const [
    profile,
    member,
    suggestion,
    points,
    week,
    brouillons,
    sansReponse,
    documents,
    connections,
    fiche,
  ] = await Promise.all([
    optional('accueil.profil', getViewerProfile(ctx)),
    readOnboardingMember(ctx),
    optional('apropos.lecture', readAboutSuggestion(ctx)),
    optional('accueil.point', homeBriefings(ctx)),
    optional('accueil.semaine', readWeek(ctx)),
    optional('accueil.brouillons', readHomeBrouillons(ctx)),
    // ses mails jugés sans réponse à donner, à part : leur lecture en panne n'emporte pas la pile
    optional('accueil.sans-reponse', readHomeSansReponse(ctx)),
    // les widgets à ajouter : ce que lisent déjà Documents et Connexions, et sa fiche (ce que Leon sait d'elle)
    // shortcut: tous ses documents sont lus pour en montrer quatre ; une borne dans listDocuments s'il y en a des milliers
    optional('accueil.documents', listDocuments(ctx)),
    optional('accueil.outils', listConnections(ctx)),
    optional('accueil.fiche', readFiche(ctx)),
  ]);
  const { demandes, prets } = brouillons ?? { demandes: [], prets: [] };
  // « Ce que Leon sait déjà » : ses préférences d'écriture acceptées, celles dont ses brouillons tiennent compte
  const known = linesOf(fiche ?? [], 'preference')
    .filter((line) => line.valeur.etat === 'acceptee')
    .map((line) => line.valeur.texte);
  const [questions, marks] = await Promise.all([
    modelAvailable ? askSuggestions(member) : [],
    // l'état du brief de chacun de ses rendez-vous de la semaine (agenda/briefs.ts) : la marque du calendrier
    week ? optional('accueil.briefs', readBriefMarks(ctx, week.rendezVous.map(briefKey))) : null,
    // un point montré a vieilli : il sera à jour à la prochaine visite (le plafond du jour borne la dépense)
    ...(modelAvailable ? (points ?? []) : [])
      .filter((point) => point.stale)
      .map((point) => refreshShownBriefing(ctx, point.project, point.preparedAt)),
    // les rendez-vous des e-mails ont vieilli : relus en arrière-plan, sans appel au modèle s'il n'y a rien de neuf
    week && modelAvailable && agendaIsStale(week.preparedAt)
      ? optional(
          'accueil.semaine_file',
          enqueueAgendaRefresh({ tenantId: ctx.tenantId, userId: ctx.userId }),
        )
      : null,
  ]);
  const name = profile?.userName?.trim().split(/\s+/)[0] || null;
  const now = new Date();
  // toutes ses lignes retirées (ou « Supprimer ») : le point n'est pas montré, mais son recalcul suit son projet
  const shown = (points ?? [])
    .filter((point) => point.sections.length > 0)
    .map((point) => ({
      project: point.project,
      label: pointLabel(point),
      preparedAt: point.preparedAt,
      sections: point.sections,
      sources: point.sources.map(({ sourceId: _id, ...source }) => source),
    }));

  return (
    <HomeGrid
      title={
        <Greeting
          name={name}
          serverPart={dayPart(now.getHours())}
          today={dayLabel(now, locale, 'Europe/Paris')}
        />
      }
      head={
        <>
          <HomeAsk canAsk={modelAvailable} />
          <AskChips questions={questions} />
        </>
      }
      widgets={{
        mails: (
          <ReplyDrafts
            demandes={demandes}
            prets={prets}
            sansReponse={sansReponse ?? []}
            max={REPONSE_MAX_CHARS}
            known={known}
          />
        ),
        agenda: (
          <WeekCalendar
            days={week?.days ?? []}
            rendezVous={week?.rendezVous ?? []}
            now={parisTime(now)}
            briefs={marks ?? {}}
          />
        ),
        point: <PointWidget points={shown} canRedo={modelAvailable} />,
        apropos: suggestion && (
          <AboutWidget text={suggestion.text} kinds={suggestion.kinds} max={ABOUT_MAX_CHARS} />
        ),
        docs: (
          <DocsWidget
            docs={(documents ?? []).slice(0, 4).map(({ id, title }) => ({ id, title }))}
          />
        ),
        // ce que ses agents ont préparé : les brouillons et relances prêts du widget « Vos mails »
        agents: (
          <AgentsWidget
            done={prets.slice(0, 3).map((pret) => ({
              id: pret.id,
              from: pret.from,
              relance: pret.relance,
              kind: pret.source.kind,
            }))}
          />
        ),
        outils: <ToolsWidget tools={toolStates(connections ?? [])} />,
      }}
    />
  );
}
