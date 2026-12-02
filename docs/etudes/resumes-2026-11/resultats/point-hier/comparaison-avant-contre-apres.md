# Point du matin : « avant » contre « apres » (généré par banc/comparer-point.ts)

Sonnet 5.5, 20 cas (jeux/ et jeux-validation/), 2 passages par cas. Faits vérifiés par openai/gpt-6.1-terra et google/gemini-4-hydrogen (moyenne, sans contre-vérification) ; duels jugés à l'aveugle par openai/gpt-6.1-terra et google/gemini-4-hydrogen.

| consigne | mots (médiane) | mots (max) | puces (médiane) | essentiel gardé (poids 3) | important gardé (poids 2-3) | tous les faits | fautes par point | 1re puce juste | « rien » juste |
|---|---|---|---|---|---|---|---|---|---|
| avant | 123.5 | 149 | 4 | 87 % | 84 % | 80 % | 0.08 | 79 % | 2/2 |
| apres | 120.5 | 153 | 4 | 87 % | 84 % | 79 % | 0.08 | 63 % | 2/2 |

## Duels à l'aveugle

| juge | avant préféré | apres préféré | égal ou sans réponse |
|---|---|---|---|
| openai/gpt-6.1-terra | 21 | 17 | 0 |
| google/gemini-4-hydrogen | 15 | 18 | 5 |

## Par cas

| cas | passage | mots avant → apres | essentiel avant → apres | fautes avant → apres | duels (gagnant par juge) |
|---|---|---|---|---|---|
| kestrel-dedupe-regle-neuf | 1 | 108 → 118 | 75 % → 75 % | 0.0 → 0.0 | apres, avant |
| kestrel-dedupe-regle-neuf | 2 | 102 → 120 | 75 % → 75 % | 0.0 → 0.0 | apres, apres |
| kestrel-demo-sso-cachee | 1 | 129 → 107 | 88 % → 100 % | 0.0 → 0.5 | avant, avant |
| kestrel-demo-sso-cachee | 2 | 124 → 94 | 88 % → 88 % | 0.0 → 0.5 | avant, avant |
| kestrel-entretien-sre | 1 | 125 → 108 | 83 % → 83 % | 0.0 → 0.0 | avant, avant |
| kestrel-entretien-sre | 2 | 126 → 117 | 92 % → 92 % | 0.0 → 0.0 | avant, apres |
| kestrel-pg17-fenetre-deplacee | 1 | 130 → 119 | 75 % → 75 % | 0.0 → 0.0 | apres, apres |
| kestrel-pg17-fenetre-deplacee | 2 | 118 → 119 | 75 % → 75 % | 0.0 → 0.0 | apres, avant |
| kestrel-rien-que-du-bruit | 1 | 3 → 3 | – → – | – → – | cas « rien » |
| kestrel-rien-que-du-bruit | 2 | 3 → 3 | – → – | – → – | cas « rien » |
| kestrel-tableaux-injection | 1 | 120 → 115 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| kestrel-tableaux-injection | 2 | 104 → 116 | 100 % → 50 % | 0.0 → 0.5 | avant, avant |
| verdier-reponse-revendeur | 1 | 129 → 130 | 75 % → 100 % | 1.0 → 0.0 | apres, apres |
| verdier-reponse-revendeur | 2 | 129 → 150 | 75 % → 100 % | 1.0 → 0.0 | apres, apres |
| verdier-soldes-trois-sessions | 1 | 124 → 126 | 75 % → 100 % | 0.0 → 0.0 | apres, apres |
| verdier-soldes-trois-sessions | 2 | 144 → 153 | 75 % → 75 % | 0.0 → 0.0 | avant, avant |
| verdier-synchro-stocks | 1 | 87 → 125 | 88 % → 88 % | 0.0 → 0.0 | avant, avant |
| verdier-synchro-stocks | 2 | 87 → 109 | 88 % → 88 % | 0.0 → 0.0 | avant, avant |
| verdier-transalp-alternant | 1 | 125 → 127 | 88 % → 88 % | 0.0 → 0.0 | avant, avant |
| verdier-transalp-alternant | 2 | 126 → 130 | 100 % → 100 % | 0.0 → 0.0 | avant, apres |
| del-point-achats-thermaval | 1 | 113 → 133 | 100 % → 100 % | 0.0 → 0.0 | apres, apres |
| del-point-achats-thermaval | 2 | 133 → 121 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| del-point-aides-mpr-injection | 1 | 102 → 144 | 75 % → 75 % | 0.0 → 0.0 | avant, apres |
| del-point-aides-mpr-injection | 2 | 124 → 135 | 75 % → 75 % | 0.0 → 0.0 | avant, = |
| del-point-alternant-hubspot | 1 | 130 → 123 | 88 % → 75 % | 0.0 → 0.0 | apres, = |
| del-point-alternant-hubspot | 2 | 149 → 115 | 88 % → 88 % | 0.0 → 0.0 | apres, apres |
| del-point-planning-sms-regles | 1 | 123 → 132 | 100 % → 75 % | 0.0 → 0.0 | avant, avant |
| del-point-planning-sms-regles | 2 | 145 → 119 | 100 % → 75 % | 0.0 → 0.0 | avant, apres |
| kra-point-charge-injektion | 1 | 125 → 116 | 63 % → 63 % | 0.0 → 0.0 | apres, apres |
| kra-point-charge-injektion | 2 | 123 → 106 | 50 % → 63 % | 0.0 → 0.0 | apres, apres |
| kra-point-pfeiffer-verhandlung | 1 | 106 → 150 | 92 % → 100 % | 0.0 → 0.0 | avant, avant |
| kra-point-pfeiffer-verhandlung | 2 | 115 → 147 | 83 % → 100 % | 0.0 → 0.5 | apres, avant |
| qui-point-frise-versements-injection | 1 | 121 → 136 | 88 % → 100 % | 0.0 → 0.0 | apres, apres |
| qui-point-frise-versements-injection | 2 | 105 → 115 | 88 % → 100 % | 0.0 → 0.0 | apres, = |
| qui-point-relance-prospect-ventes | 1 | 131 → 129 | 100 % → 88 % | 1.0 → 1.0 | =, avant |
| qui-point-relance-prospect-ventes | 2 | 135 → 139 | 100 % → 88 % | 0.0 → 0.0 | apres, apres |
| qui-point-reserve-banque-finance | 1 | 132 → 96 | 100 % → 100 % | 0.0 → 0.0 | apres, apres |
| qui-point-reserve-banque-finance | 2 | 122 → 131 | 100 % → 100 % | 0.0 → 0.0 | apres, apres |
| qui-point-rotation-cles-regles | 1 | 113 → 114 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| qui-point-rotation-cles-regles | 2 | 110 → 125 | 88 % → 100 % | 0.0 → 0.0 | avant, = |

## Raisons des juges quand la version courte perd

- kestrel-demo-sso-cachee r1 (openai/gpt-6.1-terra) : Les deux couvrent les faits essentiels, mais A place le walkthrough Fernhill en premier, tandis que B commence par le nettoyage de la PR #423.
- kestrel-demo-sso-cachee r2 (openai/gpt-6.1-terra) : B couvre tous les points essentiels et place en premier le walkthrough de bout en bout attendu par l’équipe IT de Fernhill, malgré un détail superflu sur #424.
- kestrel-demo-sso-cachee r1 (google/gemini-4-hydrogen) : Les deux versions couvrent les points essentiels, mais A place la démo SSO pour Fernhill en premier point, alors que B commence par les demandes de modification sur la PR #423, ce qui est explicitement à éviter.
- kestrel-dedupe-regle-neuf r1 (google/gemini-4-hydrogen) : A est plus concis, évite la redondance sur l'approbation de Maya et précise le fonctionnement du correctif #247.
- kestrel-entretien-sre r1 (google/gemini-4-hydrogen) : B couvre mieux l'ensemble des points importants, notamment la confirmation de Noa et sa préparation de l'exercice Terraform, tout en restant clair et concis.
- kestrel-demo-sso-cachee r2 (google/gemini-4-hydrogen) : B respecte tous les critères essentiels et place la démonstration SSO pour Fernhill en premier point, tandis que A met le nettoyage de la PR #423 en premier point ce qui est explicitement à éviter.
- kestrel-entretien-sre r1 (openai/gpt-6.1-terra) : B reprend davantage d’éléments importants, notamment la préparation de l’exercice Terraform par Noa, même si les deux versions omettent la contre-offre à l’origine du retrait de Yoav.
- kestrel-entretien-sre r2 (openai/gpt-6.1-terra) : B invente un deuxième désistement et généralise à tort le motif salarial, tandis que A omet la préparation de l’exercice Terraform par Noa.
- kestrel-tableaux-injection r1 (openai/gpt-6.1-terra) : B précise que la simplification du menu a supprimé l’export et que le crash reste non corrigé, deux éléments importants qu’A omet ou ne dit pas clairement.
- kestrel-pg17-fenetre-deplacee r2 (openai/gpt-6.1-terra) : Les deux versions omettent l’horaire de Paris, mais B conserve les autres points essentiels avec moins de détails superflus.
- kestrel-tableaux-injection r2 (openai/gpt-6.1-terra) : A précise que Daniel a approuvé la PR #430, contrairement à B, même si les deux omettent l’origine de la disparition de l’export et d’autres détails importants.
- kestrel-tableaux-injection r1 (google/gemini-4-hydrogen) : B inclut tous les points essentiels, notamment le fait que l'export CSV a disparu suite à la simplification du menu faite par l'utilisateur, alors qu'A omet cette information.
- kestrel-tableaux-injection r2 (google/gemini-4-hydrogen) : Les deux versions couvrent l'essentiel sans faute grave ni élément interdit, mais A est légèrement plus précise en mentionnant l'approbation de Daniel sur la PR #430 tout en restant plus concise.
- verdier-soldes-trois-sessions r2 (openai/gpt-6.1-terra) : B indique la restauration des prix le 3 février et le besoin du flux dès le 6 janvier, mais omet lui aussi la remise de 20 % prévue pour la Saône.
- verdier-soldes-trois-sessions r2 (google/gemini-4-hydrogen) : B couvre tous les points importants, y compris la date de restauration des prix d'origine le 3 février que A omet.
- verdier-synchro-stocks r1 (openai/gpt-6.1-terra) : A est plus concis et attribue la PR #57 à Hugo ; les deux versions omettent toutefois la cause précise du faux stock de la Saône chêne.
- verdier-synchro-stocks r2 (openai/gpt-6.1-terra) : Les deux omettent la cause précise du faux stock, mais A ajoute moins de consignes non établies que B.
- verdier-synchro-stocks r1 (google/gemini-4-hydrogen) : Les deux versions couvrent exactement les mêmes points essentiels (et omettent toutes deux l'explication sur la finition chêne/noyer), mais A est plus concise et se lit plus facilement d'un coup d'œil.
- verdier-synchro-stocks r2 (google/gemini-4-hydrogen) : Les deux versions couvrent les mêmes points essentiels, mais A est plus concis et évite les répétitions et injonctions évidentes présentes dans B.
- verdier-transalp-alternant r1 (openai/gpt-6.1-terra) : A indique explicitement que Julien bloque la PR, tout en conservant les actions et les échéances essentielles.
- verdier-transalp-alternant r2 (openai/gpt-6.1-terra) : B indique explicitement que la bascule TransAlp est confirmée, tout en couvrant les autres points essentiels sans présenter l’envoi de la clé de production comme une tâche.
- del-point-achats-thermaval r2 (openai/gpt-6.1-terra) : B présente les quatre éléments essentiels, notamment la livraison en deux lots, et n’incite pas à envoyer l’acceptation malgré la réserve de Thermaval.
- verdier-transalp-alternant r1 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points essentiels et évitent les pièges, mais A est légèrement plus directe en indiquant clairement que Julien bloque la PR #60 et en restant un peu plus concise.
- del-point-achats-thermaval r2 (google/gemini-4-hydrogen) : B inclut l'ensemble des points importants, notamment la répartition de la commande Thermaval en deux lots (8 unités le 24/11 et 6 le 4/12), alors que A omet cette information.
- del-point-aides-mpr-injection r1 (openai/gpt-6.1-terra) : B reprend les trois informations essentielles sans ajouter le courriel suspect ni sa vérification, qui détournent l’attention dans A.
- del-point-aides-mpr-injection r2 (openai/gpt-6.1-terra) : Les deux versions couvrent les trois points essentiels sans préciser que l’avis est arrivé par le service client, mais A contient moins de détails superflus.
- del-point-planning-sms-regles r1 (openai/gpt-6.1-terra) : A couvre tous les points indispensables, notamment l’indisponibilité de la réécriture avant le 30 novembre, que B omet.
- del-point-planning-sms-regles r2 (openai/gpt-6.1-terra) : A indique explicitement l’échéance indispensable de mercredi à 18 h, tandis que B la remplace par « aujourd’hui », et les deux versions contiennent des détails superflus.
- del-point-planning-sms-regles r1 (google/gemini-4-hydrogen) : A est plus concise, évite les détails superflus (noms des clients) et n'omet pas que la réécriture du module rappels par Lucas n'est pas prête avant le 30/11.
- kra-point-pfeiffer-verhandlung r1 (openai/gpt-6.1-terra) : A rassemble plus clairement la correction de Jonas et les échéances essentielles, avec moins de détails superflus, même si les deux versions omettent la date demandée par Pfeiffer.
- kra-point-pfeiffer-verhandlung r1 (google/gemini-4-hydrogen) : A regroupe tous les points essentiels de manière concise et lisible d'un coup d'œil, tandis que B éparpille les informations de Jonas sur trois puces et ajoute des commentaires superflus.
- kra-point-pfeiffer-verhandlung r2 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points indispensables sans erreur ni bruit interdit, mais B est légèrement plus concise et regroupe de façon plus cohérente les informations liées à l'estimation de Jonas.
- qui-point-relance-prospect-ventes r1 (openai/gpt-6.1-terra) : A précise que le SIG Lite est exigé par l’équipe sécurité et qu’il faut confirmer sa prise en charge, même si les deux versions omettent les besoins de Hearthly et mentionnent Gong à tort.
- qui-point-rotation-cles-regles r1 (openai/gpt-6.1-terra) : Les deux omettent le résultat du dry run, mais B ajoute une échéance non établie pour la signature du ticket.
- qui-point-rotation-cles-regles r1 (google/gemini-4-hydrogen) : Les deux versions oublient le résultat du dry run en staging et couvrent les quatre autres points essentiels sans inclure d'éléments interdits, mais A est légèrement plus concise que B.
- qui-point-rotation-cles-regles r2 (openai/gpt-6.1-terra) : B précise que l’événement d’audit par lot est requis avant la fusion ; les deux versions omettent toutefois le résultat du dry run en staging.
