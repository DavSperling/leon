import {
  $,
  $$,
  drawMark,
  dur,
  type Env,
  ease,
  flagPop,
  gsap,
  hideMark,
  later,
  rise,
  ScrollTrigger,
  seen,
} from './core';

// Les connecteurs, le point du matin, les développeurs, la sécurité, la fin et le pied (NOTES-motion-ambient.md et, pour
// les développeurs, l'arrivée et le terminal de NOTES-motion-dev.md : l'histoire en trois temps n'est pas dans la vraie
// page). Chaque bloc attend sa propre entrée à l'écran ; 70 ms d'écart dans une rangée (titre, texte, fragment).

const STEP = 0.07;

export function ambient(env: Env) {
  /* ---------- 3. Connecteurs : le titre (et son compte de 0 à 42), le chapeau, le trait ; les rangées qui roulent ---------- */
  const conn = $('[data-home="connectors"]');
  if (conn) {
    const h2 = $('h2[data-rv]', conn);
    const lead = $('p[data-rv]', conn);
    const count = h2 && $('[data-count]', h2);
    const total = Number(count?.dataset.count || 0);
    const markEl = h2 && $('.s-mark', h2);
    rise(env, h2, [h2], {
      start: 'top 88%',
      prepare: () => hideMark(markEl),
      after: (delay) => {
        drawMark(markEl, delay + 0.3);
        const node = count?.firstChild;
        if (!total || !count || !h2 || !node) return;
        // le nombre garde la largeur de « 42 » : les mots qui suivent ne bougent pas ; personne n'entend « 0 connecteurs »
        const em =
          count.getBoundingClientRect().width / parseFloat(getComputedStyle(count).fontSize);
        h2.setAttribute('aria-label', h2.textContent ?? '');
        Object.assign(count.style, {
          display: 'inline-block',
          width: `${em.toFixed(3)}em`,
          textAlign: 'right',
        });
        const done = () => {
          node.nodeValue = String(total);
          count.removeAttribute('style');
          h2.removeAttribute('aria-label');
        };
        env.undo(done);
        node.nodeValue = '0';
        const at = { n: 0 };
        gsap.to(at, {
          n: total,
          duration: dur.count,
          delay,
          ease: ease.out,
          onUpdate: () => {
            node.nodeValue = String(Math.round(at.n));
          },
          onComplete: done,
        });
      },
    });
    rise(env, lead, [lead], { start: 'top 88%', delay: STEP });

    const marquee = $('[data-marquee]', conn);
    // Les fiches sont distribuées sur la table : celles qui sont à l'écran se posent une à une, de gauche à droite,
    // un peu de travers puis droites ; ensuite seulement les rangées les donnent à la pile.
    const slips = marquee ? $$('.s-tool', marquee) : [];
    // La pile de Leon se pose la première (la feuille qui atterrit), puis les fiches lui arrivent des deux côtés
    const pile = marquee && $('[data-inflow-pile]', marquee);
    const intro = Boolean(marquee && slips.length && !(env.late && seen(marquee)));
    let dealtAll = () => {};
    if (marquee && intro) {
      gsap.set(pile ? [...slips, pile] : slips, { opacity: 0 });
      ScrollTrigger.create({
        trigger: marquee,
        start: 'top 90%',
        once: true,
        onEnter: later(env, () => {
          const left = new Map(slips.map((el) => [el, el.getBoundingClientRect().left]));
          const at = (el: HTMLElement) => left.get(el) ?? 0;
          const dealt = slips
            .filter((el) => at(el) > -200 && at(el) < window.innerWidth)
            .sort((x, y) => at(x) - at(y));
          gsap.set(slips, { clearProps: 'opacity' });
          if (pile)
            gsap.fromTo(
              pile,
              { opacity: 0, y: -34, rotate: 5 },
              {
                opacity: 1,
                y: 0,
                rotate: 0,
                duration: dur.slow,
                ease: ease.out,
                clearProps: 'transform,opacity',
              },
            );
          gsap.from(dealt, {
            opacity: 0,
            y: -22,
            rotate: (i) => (i % 2 ? 5 : -4),
            duration: dur.slow,
            ease: ease.out,
            stagger: 0.028,
            delay: 0.18,
            clearProps: 'transform,opacity',
            onComplete: () => dealtAll(),
          });
          if (!dealt.length) dealtAll();
        }),
      });
    }
    // Les fiches sont données à la pile, un battement à la fois : chaque rangée avance d'une fiche (celle de tête passe
    // entière sous la pile), puis tout se repose, longtemps. Au repos, aucun nom n'est coupé par la pile. Sous le
    // pointeur ou le focus, hors de l'écran et pendant l'arrivée, le battement en cours finit et le suivant attend.
    const rows = marquee ? $$('.s-marquee__row', marquee) : [];
    if (marquee && rows.length) {
      const REST = 3.4;
      const hold = { pointer: false, focus: false, away: true, intro };
      const held = () => hold.pointer || hold.focus || hold.away || hold.intro;
      // un côté puis l'autre, à 80 ms d'écart : gauche, droite, gauche, droite
      const lanes = [rows[0], rows[2], rows[1], rows[3]].flatMap((row) =>
        row ? [{ row, tools: $$('.s-tool', row), k: 0, x: 0 }] : [],
      );
      let timer: gsap.core.Tween | null = null;
      let parked = true;
      const beat = () => {
        timer = null;
        if (held()) {
          parked = true;
          return;
        }
        for (const [i, lane] of lanes.entries()) {
          const toRight = lane.row.hasAttribute('data-reverse');
          // la fiche de tête, côté pile : la dernière de la rangée de gauche, la première de celle de droite
          const head = lane.tools[toRight ? lane.tools.length - 1 - lane.k : lane.k];
          if (!head) continue;
          const by =
            head.getBoundingClientRect().width +
            (parseFloat(getComputedStyle(lane.row).columnGap) || 0);
          lane.x += toRight ? by : -by;
          gsap.to(lane.row, {
            x: lane.x,
            duration: 0.7,
            delay: i * 0.08,
            ease: ease.inOut,
            onComplete: () => {
              // les fiches sont écrites deux fois : au bout de la première copie, la rangée reprend à zéro, à l'identique
              if (++lane.k >= lane.tools.length / 2) {
                lane.k = 0;
                lane.x = 0;
                gsap.set(lane.row, { x: 0 });
              }
            },
          });
        }
        timer = gsap.delayedCall(REST + 1, beat);
      };
      const set = (key: keyof typeof hold, on: boolean) => {
        hold[key] = on;
        if (!held() && parked) {
          parked = false;
          timer = gsap.delayedCall(0.6, beat);
        }
      };
      dealtAll = () => set('intro', false);
      env.on(marquee, 'pointerenter', () => set('pointer', true));
      env.on(marquee, 'pointerleave', () => set('pointer', false));
      env.on(marquee, 'pointercancel', () => set('pointer', false));
      env.on(marquee, 'focusin', () => set('focus', true));
      env.on(marquee, 'focusout', () => set('focus', false));
      const io = new IntersectionObserver(
        (entries) => set('away', !entries[entries.length - 1]?.isIntersecting),
        { rootMargin: '120px 0px' },
      );
      io.observe(marquee);
      env.undo(() => {
        io.disconnect();
        timer?.kill();
        gsap.killTweensOf(rows);
        gsap.set(rows, { clearProps: 'transform' });
      });
    }
  }

  /* ---------- 4. Le point du matin : le mémo arrive, ses lignes s'écrivent de la gauche, chaque numéro sort après la sienne ---------- */
  const brief = $('[data-home="briefing"]');
  if (brief) {
    const memo = $('[data-memo]', brief);
    const textBlock = $('div[data-rv]', brief);
    const lines = memo ? $$('.s-memo > p, .s-memo h3, .s-memo li', memo) : [];
    const HIDDEN = 'inset(-20% 100% -20% -2%)';
    rise(env, memo, [memo], {
      start: 'top 74%',
      prepare: () => gsap.set(lines, { clipPath: HIDDEN }),
      after: (delay) => {
        const tl = gsap.timeline({ delay: delay + 0.24 });
        lines.forEach((line, i) => {
          tl.to(
            line,
            {
              clipPath: 'inset(-20% -2% -20% -2%)',
              duration: dur.base,
              ease: ease.inOut,
              clearProps: 'clipPath',
            },
            i * 0.09,
          );
          const pop = flagPop($('.num', line));
          if (pop) tl.add(pop, i * 0.09 + 0.3);
        });
      },
    });
    const markEl = textBlock && $('.s-mark', textBlock);
    rise(env, textBlock, [textBlock], {
      start: 'top 88%',
      delay: STEP,
      prepare: () => hideMark(markEl),
      after: (delay) => drawMark(markEl, delay + 0.3),
    });
  }

  /* ---------- 4 bis. Le graphe : toutes les 900 ms un outil donne une feuille, qui suit son trait jusqu'à la pile de
     Leon ; à la troisième, une action part : un trait d'encre court de Leon à sa feuille, qui se soulève. Hors de
     l'écran, tout attend. Les traits sont posés par React (home/flow-wires.tsx) : on les relit à chaque battement. ---------- */
  const flow = $('[data-flow]');
  if (flow) {
    const leon = $('[data-flow-leon] > .s-sheet', flow);
    const sources = $$('[data-flow-src]', flow);
    const acts = $$('[data-flow-act]', flow);
    // un ordre qui a l'air du hasard, et qui passe par tous les outils
    const ORDER = [0, 5, 3, 8, 1, 6, 4, 9, 2, 7];
    let beat = 0;
    let away = true;
    let timer: gsap.core.Tween | null = null;
    const emit = () => {
      timer = null;
      if (away) return;
      const i = (ORDER[beat % ORDER.length] ?? 0) % Math.max(sources.length, 1);
      const source = sources[i];
      const path = $$<SVGPathElement>('[data-flow-wire="in"] .s-flow__line', flow)[i];
      if (source && path) {
        const doc = document.createElement('span');
        doc.className = `s-flow__doc c${(beat % 4) + 1}`;
        doc.setAttribute('aria-hidden', 'true');
        flow.append(doc);
        gsap.to(source, { scale: 1.12, duration: 0.16, ease: ease.out, yoyo: true, repeat: 1 });
        gsap.fromTo(
          doc,
          { opacity: 0 },
          {
            opacity: 1,
            duration: 1.15,
            ease: 'power1.inOut',
            motionPath: { path, align: path, alignOrigin: [0.5, 0.5] },
            onComplete: () => {
              doc.remove();
              gsap.to(leon, { scale: 1.05, duration: 0.14, ease: ease.out, yoyo: true, repeat: 1 });
            },
          },
        );
      }
      if (beat % 3 === 2) {
        const k = Math.floor(beat / 3) % Math.max(acts.length, 1);
        const pulse = $$('[data-flow-wire="out"] .s-flow__pulse', flow)[k];
        const act = acts[k];
        if (pulse)
          gsap.fromTo(
            pulse,
            { strokeDashoffset: 0.2, opacity: 1 },
            {
              strokeDashoffset: -1,
              duration: 0.8,
              delay: 1.2,
              ease: 'power1.inOut',
              clearProps: 'all',
            },
          );
        if (act)
          gsap.to(act, {
            y: -5,
            duration: 0.24,
            delay: 1.9,
            ease: ease.out,
            yoyo: true,
            repeat: 1,
          });
      }
      beat++;
      timer = gsap.delayedCall(0.9, emit);
    };
    rise(env, flow, [flow], { start: 'top 80%' });
    const io = new IntersectionObserver((entries) => {
      away = !entries[entries.length - 1]?.isIntersecting;
      if (!away && !timer) timer = gsap.delayedCall(0.5, emit);
    });
    io.observe(flow);
    env.undo(() => {
      io.disconnect();
      timer?.kill();
      for (const doc of $$('.s-flow__doc', flow)) doc.remove();
      gsap.killTweensOf([leon, ...sources, ...acts]);
      gsap.set([leon, ...sources, ...acts], { clearProps: 'transform' });
    });
  }

  /* ---------- 5. L'assistant, sur l'encre : le titre (son trait se trace), puis la feuille au crayon et la feuille posée ---------- */
  const ai = $('[data-home="assistant"]');
  if (ai) {
    const head = $('[data-rv="1"]', ai);
    const duo = $('[data-rv="2"]', ai);
    const markEl = head && $('.s-mark', head);
    rise(env, head, [head], {
      prepare: () => hideMark(markEl),
      after: (delay) => drawMark(markEl, delay + 0.3),
    });
    rise(env, duo, duo ? [...$$('.s-duo > div', duo), $('figcaption', duo)] : [], {
      start: 'top 80%',
      delay: STEP,
    });
  }

  /* ---------- 6. La phrase : elle arrive, puis les trois traits se tracent de la gauche, l'un après l'autre ---------- */
  const say = $('[data-home="statement"]');
  if (say) {
    const strokes = $$('.s-say__strokes > i', say);
    rise(env, say, [$('.s-say__line', say), $('.s-say__foot', say)], {
      start: 'top 68%',
      prepare: () => gsap.set(strokes, { scaleX: 0 }),
      after: (delay) =>
        gsap.to(strokes, {
          scaleX: 1,
          duration: dur.slow,
          ease: ease.out,
          stagger: 0.12,
          delay: delay + 0.25,
          clearProps: 'transform',
        }),
    });
  }

  /* ---------- 7. La fin : la phrase, le texte, les pastilles ; puis les trois drapeaux sortent du bord de la feuille
     et les trois traits du haut passent sous les derniers mots ; le pied ---------- */
  const close = $('main .s-close');
  if (close) {
    const els = [
      $('.s-close__text > h2', close),
      $('.s-close__text > p', close),
      $('.s-close__cta', close),
    ];
    const flags = $$('.s-end__flags > .flag', close);
    const strokes = $$('.s-swp > i', close);
    rise(env, close, els, {
      start: 'top 88%',
      prepare: () => {
        gsap.set(flags, { opacity: 0 });
        gsap.set(strokes, { clipPath: 'inset(-20% 100% -20% 0)' });
      },
      after: (delay) => {
        const tl = gsap.timeline({ delay: delay + 0.28 });
        flags.forEach((flag, k) => {
          tl.fromTo(
            flag,
            { scale: 0.6, opacity: 0, transformOrigin: '100% 50%' },
            {
              scale: 1,
              opacity: 1,
              duration: dur.base,
              ease: ease.pop,
              clearProps: 'transform,transformOrigin,opacity',
            },
            k * 0.11,
          );
        });
        strokes.forEach((stroke, k) => {
          tl.to(
            stroke,
            {
              clipPath: 'inset(-20% 0% -20% 0)',
              duration: dur.fast,
              ease: 'power1.out',
              clearProps: 'clipPath',
            },
            0.3 + k * 0.16,
          );
        });
      },
    });
  }
  const foot = $('.s-foot__grid');
  if (foot) {
    const els = Array.from(foot.children).flatMap((el) =>
      el.matches('nav') ? Array.from(el.children) : [el],
    );
    rise(env, foot, els, { start: 'top 94%' });
  }
}
