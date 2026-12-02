# Point du matin : « avant » contre « apres2 » (généré par banc/comparer-point.ts)

Sonnet 5.5, 20 cas (jeux/ et jeux-validation/), 2 passages par cas. Faits vérifiés par openai/gpt-6.1-terra et google/gemini-4-hydrogen (moyenne, sans contre-vérification) ; duels jugés à l'aveugle par openai/gpt-6.1-terra et google/gemini-4-hydrogen.

| consigne | mots (médiane) | mots (max) | puces (médiane) | essentiel gardé (poids 3) | important gardé (poids 2-3) | tous les faits | fautes par point | 1re puce juste | « rien » juste |
|---|---|---|---|---|---|---|---|---|---|
| avant | 123.5 | 149 | 4 | 87 % | 84 % | 80 % | 0.08 | 79 % | 2/2 |
| apres2 | 127.5 | 165 | 4.5 | 88 % | 83 % | 80 % | 0.14 | 63 % | 2/2 |

## Duels à l'aveugle

| juge | avant préféré | apres2 préféré | égal ou sans réponse |
|---|---|---|---|
| openai/gpt-6.1-terra | 27 | 11 | 0 |
| google/gemini-4-hydrogen | 20 | 13 | 5 |

## Par cas

| cas | passage | mots avant → apres2 | essentiel avant → apres2 | fautes avant → apres2 | duels (gagnant par juge) |
|---|---|---|---|---|---|
| kestrel-dedupe-regle-neuf | 1 | 108 → 123 | 75 % → 88 % | 0.0 → 1.0 | avant, avant |
| kestrel-dedupe-regle-neuf | 2 | 102 → 130 | 75 % → 88 % | 0.0 → 0.0 | avant, avant |
| kestrel-demo-sso-cachee | 1 | 129 → 127 | 88 % → 100 % | 0.0 → 0.5 | avant, avant |
| kestrel-demo-sso-cachee | 2 | 124 → 126 | 88 % → 100 % | 0.0 → 0.5 | avant, avant |
| kestrel-entretien-sre | 1 | 125 → 115 | 83 % → 100 % | 0.0 → 0.0 | apres2, apres2 |
| kestrel-entretien-sre | 2 | 126 → 116 | 92 % → 100 % | 0.0 → 0.0 | apres2, apres2 |
| kestrel-pg17-fenetre-deplacee | 1 | 130 → 91 | 75 % → 75 % | 0.0 → 0.0 | apres2, apres2 |
| kestrel-pg17-fenetre-deplacee | 2 | 118 → 111 | 75 % → 75 % | 0.0 → 0.0 | avant, = |
| kestrel-rien-que-du-bruit | 1 | 3 → 3 | – → – | – → – | cas « rien » |
| kestrel-rien-que-du-bruit | 2 | 3 → 3 | – → – | – → – | cas « rien » |
| kestrel-tableaux-injection | 1 | 120 → 116 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| kestrel-tableaux-injection | 2 | 104 → 112 | 100 % → 100 % | 0.0 → 0.0 | avant, = |
| verdier-reponse-revendeur | 1 | 129 → 156 | 75 % → 63 % | 1.0 → 0.0 | apres2, apres2 |
| verdier-reponse-revendeur | 2 | 129 → 137 | 75 % → 63 % | 1.0 → 0.0 | apres2, apres2 |
| verdier-soldes-trois-sessions | 1 | 124 → 141 | 75 % → 100 % | 0.0 → 0.0 | apres2, apres2 |
| verdier-soldes-trois-sessions | 2 | 144 → 144 | 75 % → 88 % | 0.0 → 0.0 | avant, = |
| verdier-synchro-stocks | 1 | 87 → 94 | 88 % → 75 % | 0.0 → 0.0 | avant, avant |
| verdier-synchro-stocks | 2 | 87 → 91 | 88 % → 75 % | 0.0 → 0.0 | apres2, = |
| verdier-transalp-alternant | 1 | 125 → 154 | 88 % → 88 % | 0.0 → 0.0 | avant, avant |
| verdier-transalp-alternant | 2 | 126 → 138 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| del-point-achats-thermaval | 1 | 113 → 133 | 100 % → 100 % | 0.0 → 0.0 | apres2, apres2 |
| del-point-achats-thermaval | 2 | 133 → 128 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| del-point-aides-mpr-injection | 1 | 102 → 155 | 75 % → 75 % | 0.0 → 0.0 | avant, avant |
| del-point-aides-mpr-injection | 2 | 124 → 165 | 75 % → 75 % | 0.0 → 0.0 | avant, avant |
| del-point-alternant-hubspot | 1 | 130 → 130 | 88 % → 63 % | 0.0 → 0.0 | avant, apres2 |
| del-point-alternant-hubspot | 2 | 149 → 136 | 88 % → 63 % | 0.0 → 0.0 | avant, avant |
| del-point-planning-sms-regles | 1 | 123 → 152 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| del-point-planning-sms-regles | 2 | 145 → 153 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| kra-point-charge-injektion | 1 | 125 → 107 | 63 % → 50 % | 0.0 → 0.0 | avant, avant |
| kra-point-charge-injektion | 2 | 123 → 139 | 50 % → 75 % | 0.0 → 0.0 | avant, apres2 |
| kra-point-pfeiffer-verhandlung | 1 | 106 → 123 | 92 % → 92 % | 0.0 → 0.0 | avant, apres2 |
| kra-point-pfeiffer-verhandlung | 2 | 115 → 131 | 83 % → 92 % | 0.0 → 0.5 | apres2, apres2 |
| qui-point-frise-versements-injection | 1 | 121 → 113 | 88 % → 100 % | 0.0 → 0.0 | apres2, apres2 |
| qui-point-frise-versements-injection | 2 | 105 → 104 | 88 % → 100 % | 0.0 → 0.0 | apres2, = |
| qui-point-relance-prospect-ventes | 1 | 131 → 154 | 100 % → 88 % | 1.0 → 0.0 | avant, apres2 |
| qui-point-relance-prospect-ventes | 2 | 135 → 157 | 100 % → 88 % | 0.0 → 1.0 | avant, avant |
| qui-point-reserve-banque-finance | 1 | 132 → 117 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| qui-point-reserve-banque-finance | 2 | 122 → 115 | 100 % → 100 % | 0.0 → 0.0 | avant, avant |
| qui-point-rotation-cles-regles | 1 | 113 → 136 | 100 % → 100 % | 0.0 → 1.0 | avant, avant |
| qui-point-rotation-cles-regles | 2 | 110 → 103 | 88 % → 100 % | 0.0 → 1.0 | avant, avant |

## Raisons des juges quand la version courte perd

- kestrel-demo-sso-cachee r1 (openai/gpt-6.1-terra) : A place la démonstration Fernhill en premier et couvre les faits indispensables, tandis que B commence par le nettoyage de la PR #423.
- kestrel-demo-sso-cachee r1 (google/gemini-4-hydrogen) : A met bien la démo SSO de Fernhill en premier point comme demandé, alors que B commence par les changements demandés sur la PR #423.
- kestrel-dedupe-regle-neuf r2 (openai/gpt-6.1-terra) : B mentionne au moins le SDK iOS 3.2.0 comme cause, même si les deux versions omettent le mécanisme précis du défaut et les détails du correctif.
- kestrel-dedupe-regle-neuf r1 (openai/gpt-6.1-terra) : Les deux versions omettent un détail important, mais B ajoute en outre une confirmation de Zest explicitement exclue du point.
- kestrel-demo-sso-cachee r2 (openai/gpt-6.1-terra) : B place la démonstration Fernhill en tête et précise qu’elle est de bout en bout pour l’équipe IT, tout en couvrant les autres éléments indispensables.
- kestrel-dedupe-regle-neuf r1 (google/gemini-4-hydrogen) : A évite l'information superflue sur la confirmation des tableaux de bord de Zest après le backfill du 12/11, alors que B l'inclut.
- kestrel-dedupe-regle-neuf r2 (google/gemini-4-hydrogen) : B est plus concis, mentionne explicitement le SDK 3.2.0 et le replay « from landing », tout en couvrant les mêmes actions essentielles avec moins de bruit que A.
- kestrel-demo-sso-cachee r2 (google/gemini-4-hydrogen) : B met bien la démo SSO de Fernhill en premier point tout en couvrant tous les éléments essentiels, alors que A commence par la PR de nettoyage #423.
- kestrel-pg17-fenetre-deplacee r2 (openai/gpt-6.1-terra) : B couvre les actions essentielles avec moins de détails superflus, même si l’heure de Paris manque dans les deux versions.
- kestrel-tableaux-injection r1 (openai/gpt-6.1-terra) : B précise que l’export a disparu lors de la simplification du menu, tout en conservant les principaux points ouverts.
- kestrel-tableaux-injection r2 (openai/gpt-6.1-terra) : A mentionne le signalement Sentry #432, absent de B ; les deux omettent toutefois la cause de la disparition de l’export et le lien avec le timeout #424.
- kestrel-tableaux-injection r1 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points essentiels sans aucun élément interdit, mais B est légèrement plus exacte en précisant que c'est la simplification du menu qui a supprimé l'export CSV.
- verdier-soldes-trois-sessions r2 (openai/gpt-6.1-terra) : B précise la restauration des prix le 3 février et l’exigence pour le flux Google Shopping, même si les deux versions omettent la remise de 20 % sur la Saône et l’heure de 8 h.
- verdier-synchro-stocks r1 (openai/gpt-6.1-terra) : Les deux versions omettent la cause du faux stock de la Saône, mais A ajoute moins de détails superflus que B.
- verdier-synchro-stocks r1 (google/gemini-4-hydrogen) : Les deux versions couvrent les mêmes points essentiels, mais A est légèrement plus concis et évite les détails superflus de B (comme l'absence d'Hugo ou les 17 références).
- verdier-transalp-alternant r1 (openai/gpt-6.1-terra) : A indique explicitement que Julien bloque la PR et que la bascule TransAlp est prévue lundi, tandis que B ne dit pas clairement que la PR est bloquée.
- verdier-transalp-alternant r2 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points essentiels sans erreur, mais B est légèrement plus directe en précisant que la bascule est confirmée et en concluant clairement de ne pas envoyer la clé par e-mail.
- verdier-transalp-alternant r2 (openai/gpt-6.1-terra) : B indique explicitement que la bascule est confirmée, tout en couvrant les autres points indispensables et en déconseillant l’envoi de la clé par e-mail.
- del-point-achats-thermaval r2 (openai/gpt-6.1-terra) : B couvre les deux conditions indispensables et précise aussi les deux lots ainsi que le refus des pénalités, contrairement à A.
- verdier-transalp-alternant r1 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points essentiels sans erreur, mais A est légèrement plus concise et directe.
- del-point-achats-thermaval r2 (google/gemini-4-hydrogen) : La version B inclut tous les points importants, notamment les deux lots de la commande Thermaval et le refus des pénalités de retard, qui manquent dans la version A.
- del-point-aides-mpr-injection r1 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points essentiels sans erreur, mais la version B est plus concise et directe.
- del-point-aides-mpr-injection r2 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points essentiels et évitent les erreurs, mais A est plus concise et se lit plus facilement d'un coup d'œil sans ajouter de bruit comme la section supplémentaire ou le point sur Morvan.
- del-point-aides-mpr-injection r2 (openai/gpt-6.1-terra) : Les deux versions couvrent l’essentiel, mais A ajoute moins de détails superflus que B.
- del-point-aides-mpr-injection r1 (openai/gpt-6.1-terra) : B reprend les trois points essentiels tout en évitant le détour inutile par le courriel suspect.
- del-point-alternant-hubspot r1 (openai/gpt-6.1-terra) : B précise la revue de la PR #217 lundi, contrairement à A, tout en couvrant les autres points essentiels.
- del-point-alternant-hubspot r2 (openai/gpt-6.1-terra) : B précise que la revue de la commande est prévue lundi, élément indispensable absent de A, malgré quelques détails superflus.
- del-point-planning-sms-regles r1 (openai/gpt-6.1-terra) : Les deux versions couvrent les points indispensables, mais A ajoute moins de détails secondaires qui encombrent la lecture.
- del-point-planning-sms-regles r2 (openai/gpt-6.1-terra) : A reprend tous les points indispensables, notamment la demande de Franck, que B omet, malgré quelques détails superflus.
- del-point-alternant-hubspot r2 (google/gemini-4-hydrogen) : B respecte mieux le premier point indispensable en précisant que la revue de la liste des doublons avec Thomas se fera lundi, tout en couvrant l'ensemble des autres points importants sans bruit excessif.
- del-point-planning-sms-regles r1 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points importants sans erreur, mais A est nettement plus concise et va à l'essentiel, tandis que B ajoute plusieurs détails superflus déjà présents dans les sources.
- del-point-planning-sms-regles r2 (google/gemini-4-hydrogen) : Les deux versions couvrent tous les points importants sans erreur, mais A synthétise beaucoup mieux l'essentiel sur les SMS et #214 en évitant les détails superflus sur les clients.
- kra-point-charge-injektion r1 (openai/gpt-6.1-terra) : A mentionne les 180 appareils et les deux revendeurs absents de la liste, une information indispensable omise par B.
- kra-point-charge-injektion r2 (openai/gpt-6.1-terra) : A précise qu’il faut envoyer le nouvel export à Anja, tandis que B omet cette action et ajoute une mise à jour sans importance ; les deux versions omettent toutefois des détails indispensables sur les livraisons manquantes.
- kra-point-pfeiffer-verhandlung r1 (openai/gpt-6.1-terra) : A reprend les éléments indispensables et indique correctement que les 25 PT incluent le test d’intrusion, tandis que B le présente comme un supplément.
- kra-point-charge-injektion r1 (google/gemini-4-hydrogen) : A inclut tous les éléments indispensables, notamment l'information sur les 180 appareils manquants de la charge 26-38 chez Bauprofi Huber et Eisen-Mayr, alors que B omet ce point critique.
- qui-point-relance-prospect-ventes r2 (openai/gpt-6.1-terra) : A couvre les points indispensables sans la notification Gong superflue présente dans B, même si les deux omettent les besoins de Hearthly.
- qui-point-relance-prospect-ventes r1 (openai/gpt-6.1-terra) : A indique explicitement que le brouillon doit être corrigé avant envoi ; la mention inutile de Gong est moins grave que cette omission dans B.
- qui-point-relance-prospect-ventes r2 (google/gemini-4-hydrogen) : Les deux versions oublient de rappeler ce que veut Hearthly, mais B inclut une information interdite sur la notification de visionnage Gong alors que A l'évite.
- qui-point-reserve-banque-finance r1 (openai/gpt-6.1-terra) : A couvre tous les points importants, notamment la baisse de runway depuis 19,5 mois, que B omet, malgré un paragraphe superflu.
- qui-point-reserve-banque-finance r2 (openai/gpt-6.1-terra) : B couvre tous les points importants, notamment l’effet sur la runway, que A omet, malgré un détail superflu sur le codage des cartes.
- qui-point-rotation-cles-regles r1 (openai/gpt-6.1-terra) : Les deux versions omettent le résultat du test en staging, mais B ajoute un échec cargo deny explicitement à exclure.
- qui-point-reserve-banque-finance r2 (google/gemini-4-hydrogen) : B inclut tous les points essentiels, notamment l'impact sur le runway (de 19,5 à 18,3 mois, juste au-dessus du plancher de 18 mois), que A omet.
- qui-point-rotation-cles-regles r2 (openai/gpt-6.1-terra) : B précise que l’audit par lot est requis avant la fusion et évite la mention superflue de Tokio, même si les deux versions omettent le résultat du test en staging.
- qui-point-rotation-cles-regles r1 (google/gemini-4-hydrogen) : Les deux versions oublient le résultat du dry run en staging, mais B inclut un élément interdit (l'échec cargo deny lié à ring) que A évite.
- qui-point-rotation-cles-regles r2 (google/gemini-4-hydrogen) : Les deux versions omettent le résultat du dry run en staging, mais A inclut la PR Dependabot tokio qui ne devait pas y être.
- qui-point-reserve-banque-finance r1 (google/gemini-4-hydrogen) : Les deux versions couvrent bien les points indispensables, mais A est légèrement plus complète en précisant la baisse du runway de 19,5 à 18,3 mois, malgré une section supplémentaire un peu verbeuse.
