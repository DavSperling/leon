# Point du matin : « avant » contre « apres3 » (généré par banc/comparer-point.ts)

Sonnet 5.5, 20 cas (jeux/ et jeux-validation/), 2 passages par cas. Faits vérifiés par openai/gpt-6.1-terra et google/gemini-4-hydrogen (moyenne, sans contre-vérification) ; duels jugés à l'aveugle par openai/gpt-6.1-terra et google/gemini-4-hydrogen.

| consigne | mots (médiane) | mots (max) | puces (médiane) | essentiel gardé (poids 3) | important gardé (poids 2-3) | tous les faits | fautes par point | 1re puce juste | « rien » juste |
|---|---|---|---|---|---|---|---|---|---|
| avant | 123.5 | 149 | 4 | 87 % | 84 % | 80 % | 0.08 | 79 % | 2/2 |
| apres3 | 121 | 163 | 5 | 90 % | 87 % | 84 % | 0.16 | 79 % | 1/1 |

## Duels à l'aveugle

| juge | avant préféré | apres3 préféré | égal ou sans réponse |
|---|---|---|---|
| openai/gpt-6.1-terra | 9 | 10 | 0 |
| google/gemini-4-hydrogen | 8 | 8 | 3 |

## Par cas

| cas | passage | mots avant → apres3 | essentiel avant → apres3 | fautes avant → apres3 | duels (gagnant par juge) |
|---|---|---|---|---|---|
| kestrel-dedupe-regle-neuf | 1 | 108 → 119 | 75 % → 75 % | 0.0 → 0.0 | avant, avant |
| kestrel-demo-sso-cachee | 1 | 129 → 132 | 88 % → 88 % | 0.0 → 1.0 | avant, avant |
| kestrel-entretien-sre | 1 | 125 → 118 | 83 % → 100 % | 0.0 → 0.0 | apres3, apres3 |
| kestrel-pg17-fenetre-deplacee | 1 | 130 → 108 | 75 % → 75 % | 0.0 → 0.0 | apres3, apres3 |
| kestrel-rien-que-du-bruit | 1 | 3 → 3 | – → – | – → – | cas « rien » |
| kestrel-tableaux-injection | 1 | 120 → 123 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| verdier-reponse-revendeur | 1 | 129 → 141 | 75 % → 75 % | 1.0 → 1.0 | apres3, apres3 |
| verdier-soldes-trois-sessions | 1 | 124 → 150 | 75 % → 75 % | 0.0 → 1.0 | avant, avant |
| verdier-synchro-stocks | 1 | 87 → 104 | 88 % → 75 % | 0.0 → 0.0 | avant, avant |
| verdier-transalp-alternant | 1 | 125 → 126 | 88 % → 100 % | 0.0 → 0.0 | apres3, = |
| del-point-achats-thermaval | 1 | 113 → 116 | 100 % → 100 % | 0.0 → 0.0 | apres3, apres3 |
| del-point-aides-mpr-injection | 1 | 102 → 108 | 75 % → 100 % | 0.0 → 0.0 | =, avant |
| del-point-alternant-hubspot | 1 | 130 → 163 | 88 % → 100 % | 0.0 → 0.0 | apres3, apres3 |
| del-point-planning-sms-regles | 1 | 123 → 137 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| kra-point-charge-injektion | 1 | 125 → 110 | 63 % → 75 % | 0.0 → 0.0 | apres3, apres3 |
| kra-point-pfeiffer-verhandlung | 1 | 106 → 132 | 92 % → 92 % | 0.0 → 0.0 | apres3, avant |
| qui-point-frise-versements-injection | 1 | 121 → 119 | 88 % → 100 % | 0.0 → 0.0 | apres3, apres3 |
| qui-point-relance-prospect-ventes | 1 | 131 → 148 | 100 % → 88 % | 1.0 → 0.0 | apres3, apres3 |
| qui-point-reserve-banque-finance | 1 | 132 → 131 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| qui-point-rotation-cles-regles | 1 | 113 → 113 | 100 % → 100 % | 0.0 → 0.0 | avant, = |

## Raisons des juges quand la version courte perd

- kestrel-demo-sso-cachee r1 (openai/gpt-6.1-terra) : A couvre tous les points indispensables et ouvre sur la démonstration Fernhill, tandis que B commence par le nettoyage de la PR #423.
- kestrel-dedupe-regle-neuf r1 (openai/gpt-6.1-terra) : A indique au moins que le SDK iOS 3.2.0 a causé les pertes, même si les deux versions omettent le mécanisme précis de la déduplication.
- kestrel-demo-sso-cachee r1 (google/gemini-4-hydrogen) : A met bien la démo SSO pour Fernhill en premier point, tandis que B commence par le découpage de la PR #423, ce qui est explicitement à éviter.
- kestrel-dedupe-regle-neuf r1 (google/gemini-4-hydrogen) : La version A précise que le SDK iOS 3.2.0 est la cause des pertes d'événements et évite d'ajouter du bruit sur la finalisation du post-mortem du 12/11.
- kestrel-tableaux-injection r1 (openai/gpt-6.1-terra) : B précise que la simplification a supprimé l’export et que le plantage n’est pas encore corrigé, deux faits importants absents de A.
- kestrel-tableaux-injection r1 (google/gemini-4-hydrogen) : B n'omet aucun point essentiel, notamment le fait que l'entrée d'export a disparu suite à sa propre simplification du menu, alors que A l'omet.
- verdier-soldes-trois-sessions r1 (openai/gpt-6.1-terra) : Les deux omettent la remise de 20 % et le calendrier d’application et de restauration, mais B ajoute des détails d’exécution inutiles.
- verdier-synchro-stocks r1 (openai/gpt-6.1-terra) : Les deux versions omettent la cause de l’erreur de stock, mais A contient moins de détails superflus et de suppositions que B.
- verdier-soldes-trois-sessions r1 (google/gemini-4-hydrogen) : Les deux versions couvrent les mêmes points essentiels, mais B inclut une section supplémentaire avec des détails d'exécution à éviter (212 variantes) alors que A reste concis et sans bruit.
- verdier-synchro-stocks r1 (google/gemini-4-hydrogen) : Les deux versions couvrent les mêmes points essentiels (et omettent toutes deux la cause du problème de la Saône chêne), mais A est plus concise et va droit au but sans détails superflus.
- del-point-aides-mpr-injection r1 (openai/gpt-6.1-terra) : Les deux versions couvrent les points essentiels, mais B les présente plus directement et avec moins de détails superflus.
- del-point-planning-sms-regles r1 (openai/gpt-6.1-terra) : A reprend tous les points indispensables, notamment l’indisponibilité de la réécriture avant le 30/11, que B omet.
- del-point-planning-sms-regles r1 (google/gemini-4-hydrogen) : A couvre tous les points importants avec précision (y compris la raison de la demande de Lucas sur #214) tout en restant plus concis que B, qui ajoute une section superflue et des détails inutiles.
- kra-point-pfeiffer-verhandlung r1 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points essentiels sans erreur, mais A est plus concise en évitant la section superflue sur ce qui a déjà été fait.
- qui-point-reserve-banque-finance r1 (openai/gpt-6.1-terra) : Les deux versions couvrent les points indispensables, mais A précise que la trésorerie reste au-dessus du seuil et comporte moins de détails superflus.
- qui-point-rotation-cles-regles r1 (openai/gpt-6.1-terra) : A précise que jeudi est l’unique solution de repli, même si les deux versions omettent le résultat du test en staging.
- qui-point-reserve-banque-finance r1 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points essentiels sans erreur ni élément interdit, mais A est légèrement plus concise et directe que B (notamment sur la question de Jenna et sans le détail superflu des 146 lignes).
