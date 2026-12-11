// Chargé uniquement par instrumentation.ts dans le runtime Node : webpack ne
// l'embarque donc pas dans le bundle edge (pg, fs).
export async function startNodeInstrumentation() {
  // Valide l'environnement au démarrage plutôt qu'à la première requête.
  const { env } = await import('@/server/env');
  // Next exécute register() pendant `next build` : le worker ne doit jamais y démarrer.
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  // Avant tout worker et toute requête : un rôle qui passe outre la RLS arrête le démarrage (db/client.ts).
  const { assertRlsRole } = await import('@/server/db/client');
  await assertRlsRole();
  // L'indexation de la recherche ne dépend d'aucun modèle : ni de la clé Anthropic, ni d'aucun appel au modèle.
  // Le plein texte tourne seul ; les vecteurs s'ajoutent dès qu'un fournisseur est réglé (LEON_EMBEDDINGS).
  // Elle démarre avant la relève des connecteurs, qui met des jobs dans sa file dès son premier passage.
  const { getEmbedder } = await import('@/server/embeddings/registry');
  // Échec franc, comme pour une variable d'environnement invalide, si le fournisseur réglé n'existe pas encore
  // (Voyage, Mistral et bge-m3 arrivent avec T30) : un fournisseur nul après un simple avertissement laisserait
  // la recherche en plein texte seul sans que personne le voie.
  const embedder = getEmbedder(env);
  if (!embedder) {
    console.info('[leon] LEON_EMBEDDINGS absente : la recherche se fait par le texte seul.');
  }
  const { startSearchWorker } = await import('@/server/search/worker');
  await startSearchWorker({ embedder });
  // Le point du matin (T13) : un appel au modèle par recalcul. Sans modèle, son worker démarre quand même et termine
  // chaque job sans rien faire (aucune reprise en boucle) : la route et l'outil MCP disent alors qu'aucun modèle
  // n'est réglé, et ne mettent rien en file. Avant la relève, comme l'indexation : l'indexation y signale les projets
  // touchés.
  const { getLlm } = await import('@/server/llm/get-llm');
  const llm = getLlm(env);
  if (!llm) {
    console.info('[leon] ANTHROPIC_API_KEY absente : les points du matin ne sont pas préparés.');
  }
  const { startBriefingWorker } = await import('@/server/briefing/worker');
  await startBriefingWorker({ llm });
  // La fiche d'une personne (portrait/) : construite quand elle le demande dans ses réglages, jamais d'office. Sans
  // modèle, ses lignes calculées s'écrivent quand même.
  const { startFicheWorker } = await import('@/server/portrait/worker');
  await startFicheWorker({ llm });
  // L'agent « Brouillons de réponse » (portrait/brouillons.ts) : un passage quand la personne lui dit oui, puis à la
  // fin de chaque relève de sa boîte. Sans modèle, chaque passage finit sans rien faire. Avant la relève, qui en demande.
  const { startBrouillonsWorker } = await import('@/server/portrait/brouillons-worker');
  await startBrouillonsWorker({ llm });
  // Le résumé des sessions (T23) : comme le point du matin, sans modèle chaque job finit sans rien faire.
  const { startResumeWorker } = await import('@/server/sessions/resume-worker');
  await startResumeWorker({ llm });
  // Le rangement des sessions en fils (T40, T41) : par les clés de leurs faits, sinon par le vecteur de leur résumé avec
  // le fournisseur de l'indexation ; sans modèle.
  const { startThreadsWorker } = await import('@/server/sessions/threads');
  await startThreadsWorker({ embedder });
  // La liaison des sources aux fils (T42) : par leurs clés exactes, sinon par la proximité de leurs vecteurs.
  const { startThreadLinksWorker } = await import('@/server/sessions/thread-links');
  await startThreadLinksWorker({ embedder });
  // L'état des fils (T43) : par le modèle après un résumé nouveau ; sans modèle, la liste déterministe.
  const { startFilStateWorker } = await import('@/server/sessions/thread-state-worker');
  await startFilStateWorker({ llm });
  // Le rêve (T60) : chaque nuit, des propositions tirées de la mémoire de chacun, par des règles ; ni modèle ni vecteur.
  const { startDreamWorker } = await import('@/server/memory/dream-worker');
  await startDreamWorker();
  // La lecture du site d'une entreprise, donné à l'onboarding : rangé en documents, indexé comme eux ; sans modèle.
  const { startWebsiteWorker } = await import('@/server/website/worker');
  await startWebsiteWorker();
  // La relève des connecteurs a besoin de sa propre clé, celle qui déchiffre les clés des outils.
  if (env.LEON_CONNECTORS_KEY) {
    const { startConnectorWorker } = await import('@/server/connectors/worker');
    await startConnectorWorker();
  } else {
    console.warn('[leon] LEON_CONNECTORS_KEY absente : les connecteurs ne tournent pas.');
  }
  // Une mise en ligne arrête ce serveur (SIGTERM) : ce qu'il était en train de faire est rendu, et le serveur suivant le
  // reprend aussitôt au lieu d'attendre 15 à 30 minutes qu'il soit tenu pour perdu. D'abord, car Next, qui écoute déjà
  // ce signal, quitte dès ses requêtes finies.
  const { getBoss } = await import('@/server/pipeline/queue');
  const { releaseRunningSyncs } = await import('@/server/connectors/sync');
  const others = process.listeners('SIGTERM');
  process.removeAllListeners('SIGTERM');
  process.once('SIGTERM', async (signal) => {
    await Promise.allSettled([
      releaseRunningSyncs(),
      getBoss().then((boss) => boss.stop({ graceful: false })),
    ]);
    for (const listener of others) listener(signal);
  });
  // Une paire d'appli OAuth à moitié remplie désactive le bouton sans rien dire : on le dit.
  const { warnIncompleteOAuthPairs } = await import('@/server/connectors/oauth-env');
  warnIncompleteOAuthPairs();
}
