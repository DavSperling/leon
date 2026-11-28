'use server';

import { redirect } from 'next/navigation';
import { authorizePath, parseAuthorizeParams, returnUrl } from '@/server/auth/computer-authorize';
import { signComputerCode } from '@/server/auth/computer-code';
import { getUserContext } from '@/server/auth/session';

// « Autoriser » et « Annuler » de /computer/authorize (K3), pour un ordinateur ou une extension (X1 à X4 du plan de
// l'extension). Le formulaire ne vaut rien : les paramètres sont revalidés ici, et l'utilisateur comme l'espace viennent
// de la session, jamais des champs. Seul « allow » signe un code ; toute autre décision, y compris absente, est un
// refus. Rien n'est journalisé : ni l'empreinte, ni l'etat, ni le code.
export async function authorizeComputerAction(formData: FormData): Promise<void> {
  const params = parseAuthorizeParams({
    port: formData.get('port'),
    extension: formData.get('extension'),
    etat: formData.get('etat'),
    empreinte: formData.get('empreinte'),
    usages: formData.get('usages'),
  });
  // La page dit pourquoi le lien ne vaut rien ; on ne renvoie jamais vers un retour qu'on n'a pas validé. Un formulaire
  // d'extension revient sur le texte de l'extension (un `extension` vide n'est jamais dans la liste).
  if (!params)
    redirect(
      formData.get('extension') === null ? '/computer/authorize' : '/computer/authorize?extension=',
    );
  if (formData.get('decision') !== 'allow') redirect(returnUrl(params, 'refus'));

  const ctx = await getUserContext();
  // Session perdue entre l'affichage et le clic : la page choisit entre la connexion et l'accueil.
  if (!ctx) redirect(authorizePath(params));
  // Une extension : la sorte dans le code (X4), jamais de case. Un ordinateur : les cases (T64, C16), celles que la page
  // montrait (`usages`, revalidé) et les cochées parmi elles.
  const shown = params.usages ?? [];
  const ticked = formData.getAll('usage');
  const code = signComputerCode({
    e: params.empreinte,
    u: ctx.userId,
    t: ctx.tenantId,
    ...(params.extension
      ? { k: 'extension' as const }
      : { m: shown, g: shown.filter((usage) => ticked.includes(usage)) }),
  });
  redirect(returnUrl(params, { code }));
}
