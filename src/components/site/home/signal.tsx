import { useTranslations } from 'next-intl';
import type { CSSProperties, ReactNode } from 'react';
import type { ProviderId } from '@/capture/turn';
import { Logo } from '@/components/verre/shell/brand';
import { nb } from '@/lib/verre/nb';
import { ALL_TOOLS, TOOL_COUNT, toolLabel, useSiteContent } from '../content';
import { AnswerSheet, DemoScene } from '../demo-card';
import { HomeMotion } from '../motion/home-motion';
import { ArrowLink, CtaButtons, CtaLink, Marked, order, pick, ToolLogo, tone } from '../parts';
import { FlowWires } from './flow-wires';
import { HeroTabs } from './hero-demo';
import { RightsSwitch } from './rights-switch';

// L'accueil « Papier » : la promesse et la réponse marquée aux couleurs de ses sources ; les trois règles (citée, « je
// ne sais pas », les droits) ; les connecteurs qui défilent ; le point du matin ; la bande des développeurs (MCP) ; ce
// qui est en place et ce qui est en cours ; la fin. Tout est rendu par le serveur sauf les onglets et les bascules.
// Le mouvement (motion/) s'accroche aux attributs data-… ; sans lui, la page est dans son état final.

function Hero() {
  const t = useTranslations('site.home');
  const cta = useTranslations('site.cta');
  const { demos } = useSiteContent();
  return (
    <section aria-labelledby="titre" className="s-hero">
      <div className="s-wrap s-grid s-top__grid">
        <h1 id="titre" className="s-h1 s-top__h1">
          <span className="s-line">
            <span>{nb(t('title').trim())}</span>
          </span>{' '}
          <span className="s-line">
            <span>
              <span className="s-swp">
                <i aria-hidden="true" />
                <i aria-hidden="true" />
                <i aria-hidden="true" />
                {nb(t('titleAccent'))}
              </span>
            </span>
          </span>
        </h1>
        <p className="s-lead s-top__lead s-arrive" style={order(2)}>
          {nb(t('lead'))}
        </p>
        <div className="s-top__cta s-arrive" style={order(3)}>
          <CtaLink href="/sign-up">{cta('create')}</CtaLink>
          <p className="s-small">{t('betaNote')}</p>
        </div>
        <ArrowLink href="#votre-ia" className="s-top__more s-arrive">
          {t('heroAssistant')}
        </ArrowLink>
      </div>
      <div className="s-arrive mt-6" style={order(4)}>
        <HeroTabs demos={demos.filter((d) => d.id !== 'inconnu')} />
      </div>
    </section>
  );
}

function Rule({
  k,
  id,
  title,
  mark,
  toneN,
  lead,
  children,
}: {
  k: number;
  id: string;
  title: string;
  mark: string;
  toneN: number;
  lead: string;
  children: ReactNode;
}) {
  const common = useTranslations('site.common');
  return (
    <div className="s-grid s-rule3" data-rule={k}>
      <div className="s-rule3__text s-rv" data-rule-text>
        <h2 id={id} className="s-h2">
          <Marked text={title} mark={mark} tone={toneN} />
        </h2>
        <p className="s-lead mt-5">{nb(lead)}</p>
      </div>
      <figure aria-labelledby={id} className="s-rule3__frag s-rv" data-rule-frag>
        {children}
        <figcaption className="s-fict mt-4">{common('fictional')}</figcaption>
      </figure>
    </div>
  );
}

function Rules() {
  const t = useTranslations('site.home');
  const { demos, rights } = useSiteContent();
  const bug = pick(demos, 'bug');
  const unknown = pick(demos, 'inconnu');
  return (
    <section aria-label={t('rulesLabel')} className="s-sec" data-rules>
      <div className="s-wrap">
        {/* Les noms des trois règles et leur repère : affichés seulement quand la section est épinglée (motion/rules.ts) */}
        <ol className="s-rules__list" data-rules-list>
          {(['cited', 'silent', 'yours'] as const).map((name, i) => (
            <li key={name}>
              <a
                href={`#${['regle-citee', 'regle-silence', 'regle-droits'][i]}`}
                data-rule-link={i + 1}
              >
                {t(`ruleNames.${name}`)}
              </a>
            </li>
          ))}
          <li aria-hidden="true" className="s-rules__marker" data-rules-marker />
        </ol>
        <Rule
          k={1}
          id="regle-citee"
          title={t('rule1Title')}
          mark={t('rule1Mark')}
          toneN={1}
          lead={t('rule1Lead')}
        >
          <DemoScene demo={bug} pile={false} />
        </Rule>
        <Rule
          k={2}
          id="regle-silence"
          title={t('rule2Title')}
          mark={t('rule2Mark')}
          toneN={4}
          lead={t('rule2Lead')}
        >
          <AnswerSheet demo={unknown}>
            <p className="s-small -mt-2 flex items-center gap-2.5 px-7 pb-5 max-sm:px-[18px]">
              {/* le drapeau vide : sa forme en trait, un tiret à la place du numéro */}
              <svg
                aria-hidden="true"
                viewBox="0 0 34 24"
                width="34"
                height="24"
                className="s-empty-flag"
              >
                <polygon points="1,1 33,1 25,12 33,23 1,23" pathLength={1} />
                <path d="M9 12h9" />
              </svg>
              <span data-flag-label>{t('noSource')}</span>
            </p>
          </AnswerSheet>
        </Rule>
        <Rule
          k={3}
          id="regle-droits"
          title={t('rule3Title')}
          mark={t('rule3Mark')}
          toneN={3}
          lead={t('rule3Lead')}
        >
          <RightsSwitch views={rights} />
        </Rule>
      </div>
    </section>
  );
}

/** Une rangée de fiches : les outils deux fois de suite (la seconde copie ferme la boucle). `reverse` : la rangée va
 *  vers la droite (le côté gauche de la pile). Décoratif : la liste complète est sur la page Connecteurs. */
function MarqueeRow({ tools, reverse }: { tools: ProviderId[]; reverse?: boolean }) {
  return (
    <div className="s-marquee__row" data-reverse={reverse || undefined}>
      {[0, 1].map((copy) =>
        tools.map((id) => (
          <span key={`${copy}-${id}`} className="s-tool">
            <ToolLogo id={id} size={22} lazy={false} />
            <span>{toolLabel(id)}</span>
          </span>
        )),
      )}
    </div>
  );
}

function Connectors() {
  const t = useTranslations('site.home');
  // quatre rangées, deux par côté : les fiches glissent des deux bords vers la pile de Leon, au milieu
  const per = Math.ceil(ALL_TOOLS.length / 4);
  const rows = [0, 1, 2, 3].map((i) => ALL_TOOLS.slice(i * per, (i + 1) * per));
  // le nombre à part, pour qu'il puisse compter jusqu'à lui (motion/ambient.ts) ; le serveur l'écrit en entier
  const title = t('connTitle', { count: TOOL_COUNT });
  const count = String(TOOL_COUNT);
  const at = title.indexOf(count);
  return (
    <section aria-labelledby="connecteurs" className="s-sec pt-0" data-home="connectors">
      <div className="s-wrap s-grid s-head s-rv">
        <h2 id="connecteurs" className="s-h2" data-rv="1">
          {at < 0 ? (
            <Marked text={title} mark={t('connMark')} tone={2} />
          ) : (
            <>
              {nb(title.slice(0, at))}
              <span data-count={TOOL_COUNT}>{count}</span>
              <Marked text={title.slice(at + count.length)} mark={t('connMark')} tone={2} />
            </>
          )}
        </h2>
        <p className="s-lead" data-rv="2">
          {nb(t('connLead'))}
        </p>
      </div>
      {/* Le bureau : chaque outil est une fiche, et toutes vont à la même pile (la marque : trois traits, un point) */}
      <div aria-hidden="true" className="s-marquee s-inflow" data-marquee>
        <div className="s-inflow__side">
          <MarqueeRow tools={rows[0] ?? []} reverse />
          <MarqueeRow tools={rows[1] ?? []} reverse />
        </div>
        <div className="s-inflow__side">
          <MarqueeRow tools={rows[2] ?? []} />
          <MarqueeRow tools={rows[3] ?? []} />
        </div>
        <div className="s-inflow__pile" data-inflow-pile>
          <div className="s-sheet">
            <Logo className="size-11" />
          </div>
        </div>
      </div>
      <div className="s-wrap mt-10">
        <ArrowLink href="/connectors">{t('seeConnectors', { count: TOOL_COUNT })}</ArrowLink>
      </div>
    </section>
  );
}

/** L'assistant d'IA de la personne, seul puis branché à Leon, sur la bande d'encre : la même question que le haut de
 *  page. Seul, sa réponse reste au crayon (rien n'est consigné) ; avec Leon, c'est la feuille de la réponse. */
function Assistant() {
  const t = useTranslations('site.home');
  const common = useTranslations('site.common');
  const { demos } = useSiteContent();
  const demo = demos[0];
  if (!demo) return null;
  return (
    <section aria-labelledby="votre-ia" className="s-band s-ink" data-home="assistant">
      <div className="s-wrap">
        <div className="s-grid s-head" data-rv="1">
          <h2 id="votre-ia" className="s-h2">
            <Marked text={t('aiTitle')} mark={t('aiMark')} tone={3} />
          </h2>
          <p className="s-lead">{nb(t('aiLead'))}</p>
        </div>
        <figure className="mt-12" data-rv="2">
          <div className="s-duo s-duo--pair">
            <div>
              <h3>{t('aiAlone')}</h3>
              <div className="s-sheet--draft">
                <p className="s-answer__q">{nb(demo.query)}</p>
                <p className="s-answer__text">{nb(t('aiAloneAnswer'))}</p>
              </div>
            </div>
            <div>
              <h3>{t('aiWith')}</h3>
              <AnswerSheet demo={demo} />
            </div>
          </div>
          <figcaption className="s-fict mt-4">{common('fictional')}</figcaption>
        </figure>
        <ArrowLink href="/product#discute" className="mt-8">
          {t('aiLink')}
        </ArrowLink>
      </div>
    </section>
  );
}

// Ce que Leon fait de ce qu'il lit, dans l'ordre du graphe : uniquement ce qui est en service.
const FLOW_ACTS = ['answer', 'draft', 'followUp', 'briefing'] as const;
// Dix outils que tout le monde reconnaît, en constellation : leur place dans le nuage (en % de sa boîte).
const FLOW_TOOLS: { id: ProviderId; x: number; y: number }[] = [
  { id: 'gmail', x: 4, y: 6 },
  { id: 'slack', x: 34, y: 0 },
  { id: 'notion', x: 66, y: 10 },
  { id: 'hubspot', x: 18, y: 32 },
  { id: 'drive', x: 50, y: 30 },
  { id: 'linear', x: 82, y: 38 },
  { id: 'github', x: 2, y: 62 },
  { id: 'granola', x: 32, y: 60 },
  { id: 'outlook', x: 64, y: 64 },
  { id: 'jira', x: 46, y: 88 },
];

/** Leon agit : le graphe (ce qu'il lit, ce qu'il en fait), puis le point du matin et le brouillon de réponse à un
 *  mail, côte à côte. Le brouillon attend le clic de la personne. */
function Acts() {
  const t = useTranslations('site.home');
  const common = useTranslations('site.common');
  const { briefing, demos } = useSiteContent();
  const sources = (demos[0]?.sources ?? []).slice(0, 2);
  return (
    <section aria-labelledby="agit" className="s-band s-desk" data-home="briefing">
      <div className="s-wrap">
        <div className="s-grid s-head" data-rv="1">
          <h2 id="agit" className="s-h2">
            <Marked text={t('actTitle')} mark={t('actMark')} tone={2} />
          </h2>
          <p className="s-lead">{nb(t('actLead'))}</p>
        </div>
        {/* Le graphe : chaque outil a son trait jusqu'à Leon, et chaque action en repart. Les traits sont un décor,
            mesurés sur la page (flow-wires.tsx) ; les deux listes disent la même chose. Le mouvement
            (motion/ambient.ts) fait voyager une feuille d'un outil à Leon, puis une action se déclenche. */}
        <figure className="s-flow mt-12" data-flow>
          <FlowWires />
          <div className="s-flow__zone">
            {/* le lien à côté du titre : dessous, les traits passeraient sur lui */}
            <div className="s-flow__head">
              <h3 className="s-flow__h">{t('flow.reads')}</h3>
              <ArrowLink href="/connectors">{t('flow.more', { count: TOOL_COUNT })}</ArrowLink>
            </div>
            <ul className="s-flow__cloud">
              {FLOW_TOOLS.map((tool) => (
                <li
                  key={tool.id}
                  className="s-flow__chip"
                  data-flow-src
                  style={{ '--x': `${tool.x}%`, '--y': `${tool.y}%` } as CSSProperties}
                >
                  <ToolLogo id={tool.id} size={24} />
                  <span className="sr-only">{toolLabel(tool.id)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="s-flow__leon" data-flow-leon>
            <div className="s-sheet">
              <Logo className="size-12" />
            </div>
          </div>
          <div className="s-flow__zone">
            <h3 className="s-flow__h">{t('flow.does')}</h3>
            <ul className="s-flow__acts">
              {FLOW_ACTS.map((act, i) => (
                <li key={act} className="s-flow__card" data-flow-act>
                  <span aria-hidden="true" className={`s-flow__dot ${tone(i + 1)}`} />
                  <span className="min-w-0 flex-1">
                    <span className="s-note__t">{t(`flow.acts.${act}.name`)}</span>
                    <span className="s-note__m">{nb(t(`flow.acts.${act}.text`))}</span>
                  </span>
                  <span className="s-flow__state">{nb(t(`flow.acts.${act}.state`))}</span>
                </li>
              ))}
            </ul>
          </div>
        </figure>
        <div className="s-duo s-duo--pair mt-6">
          <figure aria-labelledby="agit-point" data-memo>
            <h3 id="agit-point">{t('actBriefing')}</h3>
            <div className="s-memo s-sheet">
              <p className="flex items-center gap-2.5 font-semibold">
                <span aria-hidden="true" className="strokes">
                  <i />
                  <i />
                  <i />
                </span>
                {common('briefing')}
              </p>
              {briefing.map((part) => (
                <div key={part.title} className="mt-5">
                  <h4 className="s-small mb-1 font-medium">{nb(part.title)}</h4>
                  <ul>
                    {part.items.map((it) => (
                      <li key={it.text}>
                        <span className="min-w-0 flex-1">{nb(it.text)}</span>
                        <span className={`num ${tone(it.n)}`}>
                          <span className="sr-only">source </span>
                          {it.n}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </figure>
          <figure aria-labelledby="agit-brouillon" data-mail>
            <h3 id="agit-brouillon">{t('actDraft')}</h3>
            <div className="s-sheet s-mail">
              <p className="s-mail__head">
                <span className="font-semibold">{t('draftSheet.label')}</span>
                <span className="s-small">{t('draftSheet.to')}</span>
              </p>
              <p className="s-answer__text">
                {t.rich('draftSheet.body', {
                  a: (chunks) => <mark className="hl c1 whitespace-nowrap">{chunks}</mark>,
                  b: (chunks) => <mark className="hl c2">{chunks}</mark>,
                })}
              </p>
              <p className="s-small px-7 pb-2 max-sm:px-[18px]">{t('draftSheet.from')}</p>
              <ol>
                {sources.map((src, i) => (
                  <li key={src.title} className="s-note">
                    <span className={`num ${tone(i + 1)}`}>{i + 1}</span>
                    <ToolLogo id={src.tool} size={20} />
                    <span className="min-w-0">
                      <span className="s-note__t truncate">{nb(src.title)}</span>
                      <span className="s-note__m">
                        {toolLabel(src.tool)} · {src.kind}
                      </span>
                    </span>
                    <span />
                  </li>
                ))}
              </ol>
              {/* le bouton de l'appli, en image : ici rien ne s'envoie */}
              <p aria-hidden="true" className="s-mail__foot">
                <span className="s-small">{t('draftSheet.waiting')}</span>
                <span className="s-btn s-btn--ink s-btn--sm">{t('draftSheet.send')}</span>
              </p>
            </div>
          </figure>
        </div>
        <p className="s-fict mt-4">{common('fictional')}</p>
      </div>
    </section>
  );
}

/** La phrase de Leon, en très grand sur la bande d'encre, soulignée des trois traits ; dessous, ce qui est en place
 *  et ce qui est en cours tient en un lien. */
function Statement() {
  const t = useTranslations('site.home');
  const { taglines } = useSiteContent();
  return (
    <section aria-labelledby="phrase" className="s-band s-ink s-say" data-home="statement">
      <div className="s-wrap">
        <h2 id="phrase" className="s-say__line">
          {nb(taglines.source)}
        </h2>
        <span aria-hidden="true" className="s-say__strokes">
          <i />
          <i />
          <i />
        </span>
        <div className="s-say__foot">
          <p className="s-lead">{nb(t('sayLead'))}</p>
          <ArrowLink href="/security">{t('secTitle')}</ArrowLink>
        </div>
      </div>
    </section>
  );
}

/** La fin : la dernière feuille de la pile, trois drapeaux qui dépassent, et les trois traits du haut sous les derniers
 *  mots (la page se ferme comme elle s'ouvre). */
function Closing() {
  const t = useTranslations('site.home');
  const { taglines } = useSiteContent();
  const mark = t('ctaMark');
  const at = taglines.dit.indexOf(mark);
  return (
    <section aria-labelledby="fin" className="s-band s-desk" data-home="closing">
      <div className="s-wrap">
        <div className="s-end">
          <div className="s-sheet s-grid s-close s-end__sheet">
            <span aria-hidden="true" className="s-end__flags">
              {[1, 2, 3].map((n) => (
                <span key={n} className={`flag flag--left ${tone(n)}`}>
                  {n}
                </span>
              ))}
            </span>
            <div className="s-close__text">
              <h2 id="fin" className="s-h2">
                {at < 0 ? (
                  nb(taglines.dit)
                ) : (
                  <>
                    {nb(taglines.dit.slice(0, at))}
                    <span className="s-swp">
                      <i aria-hidden="true" />
                      <i aria-hidden="true" />
                      <i aria-hidden="true" />
                      {nb(mark)}
                    </span>
                    {nb(taglines.dit.slice(at + mark.length))}
                  </>
                )}
              </h2>
              <p className="s-lead mt-5">{nb(t('ctaText'))}</p>
            </div>
            <CtaButtons className="s-close__cta" />
          </div>
        </div>
      </div>
    </section>
  );
}

export function HomeSignal() {
  return (
    <>
      <Hero />
      <Assistant />
      <Acts />
      <Rules />
      <Connectors />
      <Statement />
      <Closing />
      <HomeMotion />
    </>
  );
}
