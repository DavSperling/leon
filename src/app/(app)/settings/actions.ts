'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { LOCALE_COOKIE, localeOf, locales } from '@/i18n/request';
import { isProfileAvatar } from '@/lib/profile-avatars';
import {
  applyImport,
  type DirectoryError,
  directoryLinkUrl,
  directoryProviders,
  readDirectory,
} from '@/server/auth/annuaire';
import { createApiToken, revokeApiToken } from '@/server/auth/api-tokens';
import { auth } from '@/server/auth/auth';
import {
  DeletionRefused,
  type DeletionResult,
  deleteAccount,
  deleteOrganization,
} from '@/server/auth/delete-account';
import { deleteGroup, saveGroup, setGroupMembers } from '@/server/auth/groupes';
import {
  createInvitationLink,
  removeMember,
  setDreamOff,
  setMemberPlacement,
  setMemberRole,
  setNotesRefused,
} from '@/server/auth/members';
import { PlacementSchema } from '@/server/auth/onboarding';
import { setManager, setManagersSeeAll } from '@/server/auth/organisation';
import { authAttemptAllowed } from '@/server/auth/rate-limit';
import {
  getSession,
  getUserContext,
  hasPassword,
  requestHeaders,
  requireUserContext,
  signedInRecently,
  signOutCurrentUser,
} from '@/server/auth/session';
import { registerSso, removeSso, SsoInputSchema, verifySsoDomain } from '@/server/auth/sso';
import type { TenantContext } from '@/server/auth/tenant-context';
import { ABOUT_MAX_CHARS, saveAbout, saveLocale } from '@/server/briefing/about';
import { setDepotEquipe } from '@/server/connectors/github/depots-equipe';
import { forgetPipedreamUser } from '@/server/connectors/pipedream';
import { RESEND_BATCH_MAX, sendDeletionEmails } from '@/server/email/account-deleted';
import { env } from '@/server/env';
import { logError } from '@/server/log';
import { correctLesson, retireLesson, writeLesson } from '@/server/memory/lessons';
import {
  type MemoryTarget,
  type MemoryVersion,
  readMemoryVersion,
  restoreMemoryVersion,
} from '@/server/memory/memory-section';
import { ouvrirPartage, refermerPartage } from '@/server/memory/partages';
import { acceptProposal, rejectProposal } from '@/server/memory/proposals';
import { AGENTS, type AgentId } from '@/server/portrait/agents';
import { sendBrouillon, trashMail, withdrawBrouillon } from '@/server/portrait/brouillon-depot';
import { QUESTIONS_MAX, REPONSE_MAX_CHARS } from '@/server/portrait/brouillon-prompt';
import { answerQuestions, answerRelance, discardBrouillon } from '@/server/portrait/brouillons';
import { requestBrouillons } from '@/server/portrait/brouillons-queue';
import { correctFields, retireLine } from '@/server/portrait/fiche';
import { answerPreference } from '@/server/portrait/preferences';
import { answerProposal } from '@/server/portrait/propositions';
import { prepareReply } from '@/server/portrait/sans-reponse';
import { requestFicheBuild } from '@/server/portrait/screen';
import { clean } from '@/server/portrait/synthese-prompt';

// La langue choisie : dans le cookie de ce navigateur (le site et la connexion le lisent, sans session), et, pour une
// personne connectée, avec son compte (0094). Sans cela elle repassait en anglais sur un autre navigateur ou une fois
// ses cookies effacés. Une panne de la base ne refuse pas le choix : le cookie le tient ici, et elle est notée.
export async function setLocaleAction(formData: FormData): Promise<void> {
  const locale = z.enum(locales).safeParse(formData.get('locale'));
  if (!locale.success) return;
  (await cookies()).set(LOCALE_COOKIE, locale.data, {
    maxAge: 60 * 60 * 24 * 365,
    path: '/',
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  });
  const ctx = await getUserContext();
  if (ctx)
    await saveLocale(ctx, locale.data).catch((error) =>
      logError('langue.enregistrer', error, { userId: ctx.userId }),
    );
  revalidatePath('/', 'layout');
}

const TokenNameSchema = z.string().trim().min(1).max(80);

// Le jeton en clair n'existe que dans cette réponse : il n'est ni journalisé ni relisible ensuite.
export async function createTokenAction(
  name: string,
): Promise<{ token: string; hint: string } | { error: string }> {
  const ctx = await requireUserContext();
  const t = await getTranslations('settings');
  const parsed = TokenNameSchema.safeParse(name);
  if (!parsed.success) return { error: t('invalidTokenName') };
  const { token, hint } = await createApiToken(ctx, parsed.data);
  revalidatePath('/settings');
  return { token, hint };
}

// Les valeurs telles que les listes de `@/lib/onboarding` les donnent : c'est le schéma, côté serveur, qui les valide.
export type PlacementInput = { department: string; job: string; seniority: string };
// Un code par champ fautif (`form` pour ce qui ne vise aucun champ, `permission` quand le lecteur n'est ni propriétaire
// ni administrateur) : une clé de `onboarding.inviteErrors`, que le composant traduit à l'affichage.
export type InviteErrorCode = 'name' | 'department' | 'job' | 'seniority' | 'permission' | 'form';
export type InviteErrors = Partial<
  Record<'name' | 'department' | 'job' | 'seniority' | 'form', InviteErrorCode>
>;

const InvitationInputSchema = PlacementSchema.safeExtend({
  name: z.string().trim().max(100),
  // Écran Équipe : « Ajouter quelqu'un sous … » ; l'onboarding n'en donne pas.
  managerId: z.uuid().nullish(),
});
const INVITE_FIELDS = ['name', 'department', 'job', 'seniority'] as const;
const isInviteField = (field: string): field is (typeof INVITE_FIELDS)[number] =>
  (INVITE_FIELDS as readonly string[]).includes(field);

// Les schémas ne portent aucun message : le code de chaque champ est son nom. Un argument qui n'est pas un objet
// (`null` forgé) n'a pas de champ fautif : `form`.
function inviteErrors(error: z.ZodError): InviteErrors {
  const errors: InviteErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0]);
    const key = isInviteField(field) ? field : 'form';
    errors[key] ??= key;
  }
  return errors;
}

// Comme le jeton : le lien en clair n'existe que dans cette réponse. Tout l'argument est analysé avant d'être lu.
export async function createInvitationAction(
  input: PlacementInput & { name: string; managerId?: string | null },
): Promise<{ url: string; expiresAt: Date } | { errors: InviteErrors }> {
  const ctx = await requireUserContext();
  const parsed = InvitationInputSchema.safeParse(input);
  if (!parsed.success) return { errors: inviteErrors(parsed.error) };
  const { name, managerId, ...placement } = parsed.data;
  const link = await createInvitationLink(ctx, {
    name,
    placement,
    ...(managerId ? { managerId } : {}),
  });
  if (!link) return { errors: { form: 'permission' } };
  // L'invité paraît tout de suite dans l'organigramme (« Invité »).
  revalidatePath('/team');
  const url = new URL(`/invitation/${link.token}`, env.BETTER_AUTH_URL).toString();
  return { url, expiresAt: link.expiresAt };
}

export async function setMemberPlacementAction(
  memberId: string,
  input: PlacementInput,
): Promise<{ ok: true } | { errors: InviteErrors }> {
  const ctx = await requireUserContext();
  if (!z.uuid().safeParse(memberId).success) return { errors: { form: 'form' } };
  const parsed = PlacementSchema.safeParse(input);
  if (!parsed.success) return { errors: inviteErrors(parsed.error) };
  if (!(await setMemberPlacement(ctx, memberId, parsed.data))) {
    return { errors: { form: 'permission' } };
  }
  revalidatePath('/settings');
  revalidatePath('/', 'layout');
  return { ok: true };
}

const DepotEquipeInputSchema = z.object({ depot: z.string(), coche: z.boolean() });
const DEPOT_ERRORS = {
  invalide: 'depotInvalid',
  refuse: 'depotRefused',
  illisible: 'depotUnreadable',
  echec: 'depotFailed',
} as const;

// Cocher ou décocher un dépôt d'équipe, ou en saisir un (décision D) : le module valide le dépôt, refuse qui n'est ni
// propriétaire ni administrateur, et un dépôt qu'aucune de ses connexions GitHub ne lit.
export async function setDepotEquipeAction(
  depot: string,
  coche: boolean,
): Promise<{ ok: true } | { error: string }> {
  const ctx = await requireUserContext();
  const t = await getTranslations('settings');
  const parsed = DepotEquipeInputSchema.safeParse({ depot, coche });
  if (!parsed.success) return { error: t('depotInvalid') };
  const result = await setDepotEquipe(ctx, parsed.data.depot, parsed.data.coche).catch((error) => {
    // Le message d'une erreur de requête porte ses paramètres, dont le dépôt : logError le masque.
    logError('settings.depot_failed', error);
    return 'echec' as const;
  });
  if (result !== 'ok') return { error: t(DEPOT_ERRORS[result]) };
  revalidatePath('/settings');
  return { ok: true };
}

const GroupInputSchema = z.object({
  id: z.uuid().nullable(),
  nom: z.string(),
  membres: z.array(z.uuid()).max(500),
});

// Crée ou modifie un groupe libre : son nom, puis ses membres. Le nom d'abord : un nom déjà pris n'écrit rien.
export async function saveGroupAction(
  id: string | null,
  nom: string,
  membres: string[],
): Promise<{ ok: true } | { error: string }> {
  const ctx = await requireUserContext();
  const t = await getTranslations('settings');
  const parsed = GroupInputSchema.safeParse({ id, nom, membres });
  if (!parsed.success) return { error: t('groupInvalid') };
  const saved = await saveGroup(ctx, parsed.data.id, parsed.data.nom);
  if (saved === 'nom_pris') return { error: t('groupNameTaken') };
  if (saved === 'refuse') return { error: t('groupRefused') };
  const ok = await setGroupMembers(ctx, saved.id, parsed.data.membres);
  revalidatePath('/settings');
  revalidatePath('/documents');
  revalidatePath('/team');
  return ok ? { ok: true } : { error: t('groupRefused') };
}

export async function deleteGroupAction(id: string): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = await deleteGroup(ctx, id);
  revalidatePath('/settings');
  revalidatePath('/documents');
  revalidatePath('/team');
  return { ok };
}

const SHARING_ERRORS = { invalide: 'sharingInvalid', refuse: 'sharingRefused' } as const;

// Ouvrir une famille de sa mémoire (un dépôt GitHub pour le code) à un membre ou à un groupe (0109) : le module valide
// l'entrée, la base le destinataire ; l'action dit le refus. Une panne se journalise sans recopier l'entrée.
export async function openShareAction(input: {
  famille: string;
  projet: string | null;
  destinataire: string;
}): Promise<{ ok: true } | { error: string }> {
  const ctx = await requireUserContext();
  const t = await getTranslations('settings');
  const result = await ouvrirPartage(ctx, input).catch((error) => {
    logError('settings.sharing_failed', error);
    return 'echec' as const;
  });
  if (result === 'echec') return { error: t('sharingFailed') };
  if (result !== 'ok') return { error: t(SHARING_ERRORS[result]) };
  revalidatePath('/settings');
  return { ok: true };
}

// Refermer : la règle `refermer` borne à ce que la personne a ouvert. Faux si rien n'a été refermé (déjà refermé,
// dans un autre onglet) : la page est relue aussi, et la ligne périmée disparaît.
export async function closeShareAction(input: {
  cleId: string;
  destinataire: string;
}): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = await refermerPartage(ctx, input);
  revalidatePath('/settings');
  return { ok };
}

export async function revokeTokenAction(tokenId: string): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  if (!z.uuid().safeParse(tokenId).success) return { ok: false };
  const ok = await revokeApiToken(ctx, tokenId);
  revalidatePath('/settings');
  return { ok };
}

// Organigramme et membres (0054) : réservés aux propriétaires et administrateurs, ce que members.ts et organisation.ts
// vérifient, avec les identifiants reçus du navigateur.
export async function setManagerAction(
  memberId: string,
  managerId: string | null,
): Promise<{ result: 'ok' | 'refuse' | 'boucle' | 'proprietaire' }> {
  const ctx = await requireUserContext();
  const result = await setManager(ctx, memberId, managerId);
  if (result === 'ok') {
    revalidatePath('/settings');
    revalidatePath('/', 'layout');
  }
  return { result };
}

// « Importer l'organigramme » (annuaire.ts) : la personne part chez Google ou Microsoft ouvrir l'annuaire à Leon, et
// revient sur /team?annuaire=…, où la page montre l'aperçu. Un refus revient sur /team?annuaire=refus.
export async function startDirectoryImportAction(formData: FormData): Promise<void> {
  const ctx = await requireUserContext();
  const url = await directoryLinkUrl(ctx, String(formData.get('provider') ?? '')).catch((error) => {
    logError('settings.directory_start', error);
    return null;
  });
  redirect(url ?? '/team?annuaire=refus');
}

// « Appliquer » : l'annuaire relu, l'aperçu refait et écrit (réservé aux propriétaires et administrateurs).
export async function applyDirectoryImportAction(
  provider: string,
): Promise<{ count: number } | { error: DirectoryError | 'refus' }> {
  const ctx = await requireUserContext();
  const chosen = directoryProviders().find((one) => one === provider);
  if (!chosen) return { error: 'refus' };
  const people = await readDirectory(chosen);
  if (typeof people === 'string') return { error: people };
  const count = await applyImport(ctx, people);
  if (count === null) return { error: 'refus' };
  revalidatePath('/settings');
  revalidatePath('/', 'layout');
  return { count };
}

// Les managers lisent-ils le privé des gens sous eux (0057) : un propriétaire ou un administrateur en décide.
export async function setManagersSeeAllAction(on: boolean): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = z.boolean().safeParse(on).success && (await setManagersSeeAll(ctx, on));
  if (ok) {
    revalidatePath('/settings');
    revalidatePath('/team');
  }
  return { ok };
}

export async function setMemberRoleAction(
  memberId: string,
  role: string,
): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const parsed = z.enum(['admin', 'member']).safeParse(role);
  const ok = parsed.success && (await setMemberRole(ctx, memberId, parsed.data));
  if (ok) {
    revalidatePath('/settings');
    revalidatePath('/', 'layout');
  }
  return { ok };
}

export async function removeMemberAction(memberId: string): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = await removeMember(ctx, memberId);
  if (ok) {
    revalidatePath('/settings');
    // la barre latérale compte et nomme les gens de l'espace
    revalidatePath('/', 'layout');
  }
  return { ok };
}

export async function updateProfileAction(name: string): Promise<{ ok: true } | { error: string }> {
  await requireUserContext();
  const t = await getTranslations('security');
  const parsed = z.string().trim().min(1).max(100).safeParse(name);
  if (!parsed.success) return { error: t('nameInvalid') };
  try {
    await auth.api.updateUser({ body: { name: parsed.data }, headers: await requestHeaders() });
  } catch {
    return { error: t('profileFailed') };
  }
  // le nom paraît aussi dans la barre latérale et le menu de la personne : toute la mise en page se relit
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function updateProfileImageAction(
  image: string | null,
): Promise<{ ok: true } | { error: string }> {
  await requireUserContext();
  const t = await getTranslations('security');
  const photo = image?.match(/^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/);
  const encoded = photo?.[1];
  const bytes = encoded ? Buffer.from(encoded, 'base64') : null;
  const isPhoto = Boolean(
    encoded &&
      encoded.length <= 32_000 &&
      bytes &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP',
  );
  if (image !== null && !isProfileAvatar(image) && !isPhoto) return { error: t('photoInvalid') };
  try {
    await auth.api.updateUser({ body: { image }, headers: await requestHeaders() });
  } catch {
    return { error: t('photoFailed') };
  }
  revalidatePath('/settings');
  revalidatePath('/', 'layout');
  return { ok: true };
}

// Un texte vide efface ce que l'utilisateur disait de lui.
export async function updateAboutAction(about: string): Promise<{ ok: true } | { error: string }> {
  const ctx = await requireUserContext();
  const t = await getTranslations('about');
  const parsed = z.string().trim().max(ABOUT_MAX_CHARS).safeParse(about);
  if (!parsed.success) return { error: t('tooLong', { max: ABOUT_MAX_CHARS }) };
  try {
    await saveAbout(ctx, parsed.data || null);
  } catch {
    return { error: t('failed') };
  }
  revalidatePath('/settings');
  return { ok: true };
}

// Les actions qui vérifient le mot de passe comptent dans la limite de la connexion (rate-limit.ts), par e-mail :
// une session volée ne permet pas d'essayer des mots de passe sans fin.
async function passwordCheckAllowed(): Promise<boolean> {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  return authAttemptAllowed('connexion', session.user.email, await requestHeaders());
}

// Les autres sessions, peut-être volées, sont fermées ; Better Auth en ouvre une nouvelle pour celle-ci.
export async function changePasswordAction(
  current: string,
  password: string,
  confirmation: string,
): Promise<{ ok: true } | { error: string }> {
  const t = await getTranslations('security');
  const form = await getTranslations('auth');
  if (password.length < 8 || password.length > 128) return { error: form('passwordLength') };
  if (password !== confirmation) return { error: form('passwordsMismatch') };
  if (!(await passwordCheckAllowed())) return { error: t('tooManyAttempts') };
  try {
    await auth.api.changePassword({
      body: { currentPassword: current, newPassword: password, revokeOtherSessions: true },
      headers: await requestHeaders(),
    });
  } catch {
    return { error: t('wrongPassword') };
  }
  return { ok: true };
}

export async function enableTotpAction(
  password: string,
): Promise<{ uri: string; backupCodes: string[] } | { error: string }> {
  const t = await getTranslations('security');
  if (!(await passwordCheckAllowed())) return { error: t('tooManyAttempts') };
  try {
    const result = await auth.api.enableTwoFactor({
      body: { password, method: 'totp' },
      headers: await requestHeaders(),
    });
    if (result.method !== 'totp') return { error: t('enableFailed') };
    return { uri: result.totpURI, backupCodes: result.backupCodes };
  } catch {
    return { error: t('wrongPassword') };
  }
}

export async function verifyTotpSetupAction(
  code: string,
): Promise<{ ok: true } | { error: string }> {
  await requireUserContext();
  const t = await getTranslations('security');
  if (!/^\d{6}$/.test(code)) return { error: t('codeInvalid') };
  try {
    // Better Auth remplace la session (la nouvelle porte la 2FA) : requestHeaders() suit le nouveau cookie.
    await auth.api.verifyTOTP({ body: { code }, headers: await requestHeaders() });
  } catch {
    return { error: t('codeWrong') };
  }
  // Les sessions ouvertes ailleurs, peut-être volées, se sont passées du code : elles sont fermées.
  await auth.api.revokeOtherSessions({ headers: await requestHeaders() });
  revalidatePath('/settings');
  return { ok: true };
}

export async function disableTotpAction(
  password: string,
): Promise<{ ok: true } | { error: string }> {
  const t = await getTranslations('security');
  if (!(await passwordCheckAllowed())) return { error: t('tooManyAttempts') };
  try {
    await auth.api.disableTwoFactor({ body: { password }, headers: await requestHeaders() });
  } catch {
    return { error: t('wrongPassword') };
  }
  revalidatePath('/settings');
  return { ok: true };
}

// Les anciens codes de secours cessent de marcher ; les nouveaux ne sont montrés qu'une fois.
export async function regenerateBackupCodesAction(
  password: string,
): Promise<{ backupCodes: string[] } | { error: string }> {
  const t = await getTranslations('security');
  if (!(await passwordCheckAllowed())) return { error: t('tooManyAttempts') };
  try {
    const { backupCodes } = await auth.api.generateBackupCodes({
      body: { password },
      headers: await requestHeaders(),
    });
    return { backupCodes };
  } catch {
    return { error: t('wrongPassword') };
  }
}

const DeletionInputSchema = z.object({ password: z.string(), code: z.string(), word: z.string() });
type DeletionInput = z.infer<typeof DeletionInputSchema>;
// `organizationToo` : ce que le dialogue a annoncé, que le module relit avant de rien effacer (`situation`).
const AccountDeletionInputSchema = DeletionInputSchema.extend({
  successorId: z.uuid().nullable(),
  organizationToo: z.boolean(),
});
// 2 requêtes par seconde chez Resend, avec une marge.
const RESEND_SPACING_MS = 600;

// Ce qui part ne revient pas : le mot tapé, le mot de passe et, avec la 2FA, le code de l'application. Rend le
// message du premier qui ne passe pas, ou null. Un compte sans mot de passe (Google, Microsoft, One Tap, SSO) ne
// peut pas en donner : à la place, une connexion de moins d'une heure (signedInRecently), comme pour la mémoire.
async function confirmIdentity({ password, code, word }: DeletionInput): Promise<string | null> {
  const t = await getTranslations('deleteAccount');
  const security = await getTranslations('security');
  if (!(await passwordCheckAllowed())) return security('tooManyAttempts');
  if (word.trim() !== t('word')) return t('wrongWord', { word: t('word') });
  const headers = await requestHeaders();
  const session = await getSession();
  if (session && !(await hasPassword(session.user.id))) {
    if (!(await signedInRecently())) return t('reconnect');
  } else {
    try {
      await auth.api.verifyPassword({ body: { password }, headers });
    } catch {
      return security('wrongPassword');
    }
  }
  // Avec une session ouverte, Better Auth ne compte pas les échecs du code : seule la limite d'essais protège.
  // Une session qui vient de disparaître ne dispense pas du code.
  if (!session || session.user.twoFactorEnabled) {
    try {
      await auth.api.verifyTOTP({ body: { code }, headers });
    } catch {
      return t('wrongCode');
    }
  }
  return null;
}

async function runDeletion<Input extends DeletionInput>(
  schema: z.ZodType<Input>,
  rawInput: unknown,
  deletion: (ctx: TenantContext, input: Input) => Promise<DeletionResult>,
  redirectTo: '/sign-in?supprime=compte' | '/sign-in?supprime=organisation',
): Promise<{ error: string }> {
  const ctx = await requireUserContext();
  const t = await getTranslations('deleteAccount');
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) return { error: t('failed') };
  const input = parsed.data;
  const refusal = await confirmIdentity(input);
  if (refusal) return { error: refusal };

  let result: DeletionResult;
  try {
    result = await deletion(ctx, input);
  } catch (error) {
    if (error instanceof DeletionRefused) return { error: t(`refused.${error.reason}`) };
    // Y compris un second envoi du formulaire : la première suppression a déjà retiré la personne.
    logError('account.deletion_failed', error);
    return { error: t('failed') };
  }

  // Tout est fait en base : ni Pipedream ni Resend ne peuvent plus faire échouer la suppression.
  const locale = localeOf(await getLocale());
  await Promise.all(
    result.pipedreamUsers.map((id) =>
      forgetPipedreamUser(id).catch((error) => logError('account.deletion_pipedream', error)),
    ),
  );
  // Par lots de 100, une requête par lot : 100 membres ne retiennent plus la page une minute. Resend limite à 2
  // requêtes par seconde : un lot après l'autre, espacés, et un échec n'arrête pas les suivants.
  for (let start = 0; start < result.notify.length; start += RESEND_BATCH_MAX) {
    if (start > 0) await new Promise((resolve) => setTimeout(resolve, RESEND_SPACING_MS));
    await sendDeletionEmails({
      recipients: result.notify.slice(start, start + RESEND_BATCH_MAX),
      locale,
      organizationName: result.organizationName,
    }).catch((error) => logError('account.deletion_email', error));
  }
  // La session est déjà effacée en base : il ne reste que les cookies à retirer.
  await signOutCurrentUser().catch(() => undefined);
  redirect(redirectTo);
}

// `successorId` ne sert qu'au seul propriétaire qui laisse d'autres membres. En cas de succès, ne rend pas : la page
// part vers la connexion.
export async function deleteAccountAction(
  input: z.input<typeof AccountDeletionInputSchema>,
): Promise<{ error: string }> {
  return runDeletion(
    AccountDeletionInputSchema,
    input,
    (ctx, { successorId, organizationToo }) => deleteAccount(ctx, successorId, organizationToo),
    '/sign-in?supprime=compte',
  );
}

export async function deleteOrganizationAction(
  input: z.input<typeof DeletionInputSchema>,
): Promise<{ error: string }> {
  return runDeletion(
    DeletionInputSchema,
    input,
    (ctx) => deleteOrganization(ctx),
    '/sign-in?supprime=organisation',
  );
}

export type SsoFormState = { error?: string; values?: Record<string, string> };
const SSO_ERRORS = {
  refuse: 'ssoRefused',
  deja: 'ssoAlready',
  decouverte: 'ssoDiscoveryFailed',
  invalide: 'ssoInvalid',
} as const;

// Régler le SSO d'entreprise de l'espace (sso.ts) ; le secret OIDC n'est jamais renvoyé au formulaire.
export async function registerSsoAction(
  _previous: SsoFormState,
  formData: FormData,
): Promise<SsoFormState> {
  const ctx = await requireUserContext();
  const t = await getTranslations('settings');
  const fields = Object.fromEntries(
    ['protocol', 'domain', 'issuer', 'clientId', 'clientSecret', 'entryPoint', 'metadata'].map(
      (name) => [name, String(formData.get(name) ?? '')],
    ),
  );
  const { clientSecret: _secret, ...values } = fields;
  const parsed = SsoInputSchema.safeParse(fields);
  if (!parsed.success) return { error: t('ssoInvalid'), values };
  const result = await registerSso(ctx, parsed.data);
  if (!result.ok) return { error: t(SSO_ERRORS[result.error]), values };
  revalidatePath('/settings');
  return {};
}

export async function verifySsoDomainAction(): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = await verifySsoDomain(ctx);
  revalidatePath('/settings');
  return { ok };
}

export async function removeSsoAction(): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = await removeSso(ctx).catch((error) => {
    logError('settings.sso_remove', error);
    return false;
  });
  revalidatePath('/settings');
  return { ok };
}

// La section Mémoire (T55, T57 ; D33, D34, D37, C12, C13 du plan de la mémoire à disposition) : les seuls gestes qui
// écrivent, corrigent, retirent une leçon ou remettent une version, sous la session du navigateur (requireUserContext ;
// sans le plugin bearer, aucun jeton n'y arrive). Écrire, corriger et remettre exigent une connexion de moins d'une
// heure (signedInRecently) : sinon « reconnexion », rien n'est écrit, et la section mène à /sign-in?retour=memoire.
// Retirer ne l'exige pas (D37). Chaque erreur est un code, que la section traduit ; aucune ne recopie une valeur reçue.
export type MemoryError = 'reconnexion' | 'modifiee' | 'introuvable' | 'invalide';

// Le numéro d'une version : un int4, comme versions_memoire.n.
const VersionNumberSchema = z.int().min(1).max(2_147_483_647);
const MemoryTargetSchema = z.object({ cible: z.enum(['fil', 'note', 'lecon']), id: z.uuid() });
const WriteLessonSchema = z.object({ texte: z.string(), projet: z.string().nullable() });
const CorrectLessonSchema = z.object({
  id: z.string(),
  texte: z.string(),
  depuis: VersionNumberSchema,
});
const RestoreSchema = MemoryTargetSchema.extend({
  n: VersionNumberSchema,
  depuis: VersionNumberSchema,
});
const ReadVersionSchema = MemoryTargetSchema.extend({ n: VersionNumberSchema });

// `projet` : un des dépôts des fils de l'auteur, ou null pour tous ses dépôts. Le texte et le dépôt sont validés par
// lessons.ts (300 caractères, ProjectSchema), qui passe le texte par maskSecrets.
export async function writeLessonAction(input: {
  texte: string;
  projet: string | null;
}): Promise<{ ok: true; id: string; n: number } | { error: MemoryError }> {
  const ctx = await requireUserContext();
  const parsed = WriteLessonSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await signedInRecently())) return { error: 'reconnexion' };
  const written = await writeLesson(ctx, {
    texte: parsed.data.texte,
    projet: parsed.data.projet ?? undefined,
  });
  if (written === 'invalide') return { error: 'invalide' };
  revalidatePath('/settings');
  return { ok: true, ...written };
}

// `depuis` : le numéro de la version que la section montrait (compare-and-set, D34).
export async function correctLessonAction(input: {
  id: string;
  texte: string;
  depuis: number;
}): Promise<{ ok: true; n: number } | { error: MemoryError }> {
  const ctx = await requireUserContext();
  const parsed = CorrectLessonSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await signedInRecently())) return { error: 'reconnexion' };
  const corrected = await correctLesson(ctx, parsed.data);
  if (typeof corrected !== 'object')
    return { error: corrected === 'depassee' ? 'modifiee' : corrected };
  revalidatePath('/settings');
  return { ok: true, n: corrected.n };
}

// Elle sort des listes et du bloc ; ses versions restent (D33).
export async function retireLessonAction(
  id: string,
): Promise<{ ok: true } | { error: 'introuvable' | 'invalide' }> {
  const ctx = await requireUserContext();
  const parsed = z.string().safeParse(id);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await retireLesson(ctx, parsed.data))) return { error: 'introuvable' };
  revalidatePath('/settings');
  return { ok: true };
}

// « Remettre cette version » d'un fil, d'une note (par writeNote, T57) ou d'une leçon : v(depuis+1), écrite par l'humain, rien n'est effacé (D33).
export async function restoreMemoryVersionAction(input: {
  cible: MemoryTarget['cible'];
  id: string;
  n: number;
  depuis: number;
}): Promise<{ ok: true; n: number } | { error: MemoryError }> {
  const ctx = await requireUserContext();
  const parsed = RestoreSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await signedInRecently())) return { error: 'reconnexion' };
  const restored = await restoreMemoryVersion(ctx, parsed.data);
  if (typeof restored !== 'object')
    return { error: restored === 'depassee' ? 'modifiee' : restored };
  revalidatePath('/settings');
  return { ok: true, n: restored.n };
}

// L'interrupteur des notes de la section Mémoire (T65, C16) : le réglage `noter` du compte, dans les deux sens, sous la
// session du navigateur. Coupé, `remember` refuse d'écrire pour les assistants branchés à cet espace. Il n'écrit aucun
// texte poussé : pas de connexion récente (D37). Le seul chemin qui rouvre : la route à jeton n'accepte qu'un refus.
export async function setNotesOpenAction(open: boolean): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = z.boolean().safeParse(open).success && (await setNotesRefused(ctx, !open));
  if (ok) revalidatePath('/settings');
  return { ok };
}

// Les propositions du rêve (T61 ; D37, D39, C15) : accepter, rejeter, couper ou rallumer le rêve, sous la session du
// navigateur seulement. Accepter une proposition qui écrit une leçon exige une connexion de moins d'une heure : sans
// elle, « reconnexion », la proposition reste ouverte et rien n'est écrit. Retirer une leçon, clore un fil et rejeter
// ne l'exigent pas. Une proposition dépassée est dite « modifiée entre-temps », comme une leçon corrigée par ailleurs.
const AcceptProposalSchema = z.object({ id: z.string(), texte: z.string().optional() });

export async function acceptProposalAction(input: {
  id: string;
  texte?: string;
}): Promise<{ ok: true } | { error: MemoryError }> {
  const ctx = await requireUserContext();
  const parsed = AcceptProposalSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  const result = await acceptProposal(ctx, { ...parsed.data, recent: await signedInRecently() });
  if (result !== 'acceptee') return { error: result === 'depassee' ? 'modifiee' : result };
  revalidatePath('/settings');
  return { ok: true };
}

export async function rejectProposalAction(
  id: string,
): Promise<{ ok: true } | { error: 'introuvable' | 'invalide' }> {
  const ctx = await requireUserContext();
  const parsed = z.string().safeParse(id);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await rejectProposal(ctx, parsed.data))) return { error: 'introuvable' };
  revalidatePath('/settings');
  return { ok: true };
}

// L'interrupteur du rêve, comme celui des notes : couper n'efface rien, les propositions ouvertes se décident encore.
export async function setDreamOnAction(on: boolean): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = z.boolean().safeParse(on).success && (await setDreamOff(ctx, !on));
  if (ok) revalidatePath('/settings');
  return { ok };
}

// Le texte d'une version de l'historique, si elle est lisible (D33). Lire n'exige pas de connexion récente.
export async function readMemoryVersionAction(input: {
  cible: MemoryTarget['cible'];
  id: string;
  n: number;
}): Promise<
  { ok: true; version: MemoryVersion & { texte: string } } | { error: 'introuvable' | 'invalide' }
> {
  const ctx = await requireUserContext();
  const parsed = ReadVersionSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  const version = await readMemoryVersion(ctx, parsed.data);
  return version ? { ok: true, version } : { error: 'introuvable' };
}

// L'onglet « Ma fiche » (portrait/) : la personne connectée construit sa fiche, en corrige et en retire les lignes, et
// répond aux agents qui lui sont proposés, sous la session du navigateur. Et, depuis l'accueil, elle répond aux
// questions de Leon, écarte sa demande, écarte un brouillon de réponse, dit oui ou non à une relance, répond à une
// préférence d'écriture proposée, ou demande une réponse à un mail que Leon avait jugé sans réponse à donner. Les siens
// seulement : chaque fonction
// appelée filtre sur elle, sous ses droits, et la ligne d'un autre est « introuvable ». Aucune erreur ne recopie une
// valeur reçue.
type FicheError = 'introuvable' | 'invalide';

const FicheCorrectionSchema = z.object({ id: z.uuid(), champs: z.record(z.string(), z.unknown()) });
const AgentAnswerSchema = z.object({ agent: z.enum(AGENTS), oui: z.boolean() });
const PreferenceAnswerSchema = z.object({ id: z.uuid(), oui: z.boolean() });
// Une réponse par question, nettoyée de ce que la base refuserait ; une réponse peut rester vide.
const QuestionAnswersSchema = z.object({
  id: z.uuid(),
  reponses: z
    .array(z.string().transform(clean).pipe(z.string().max(REPONSE_MAX_CHARS)))
    .min(1)
    .max(QUESTIONS_MAX),
});
// Ses indications : ce qu'elle veut répondre, ou ajouter à une relance.
const IndicationsSchema = z.string().transform(clean).pipe(z.string().max(REPONSE_MAX_CHARS));
const PrepareReplySchema = z.object({ id: z.uuid(), indications: IndicationsSchema });
// Sa réponse à une relance.
const RelanceAnswerSchema = z.object({
  sourceId: z.uuid(),
  message: z.string().min(1).max(200),
  oui: z.boolean(),
  indications: IndicationsSchema,
});

// « Construire ma fiche » : la construction part en file si l'écran la propose à la personne (screen.ts), et rien
// d'autre ne la lance. `ok` faux : rien à construire, ou sa fiche est déjà faite.
export async function buildFicheAction(): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = await requestFicheBuild(ctx);
  if (ok) revalidatePath('/settings');
  return { ok };
}

// `champs` : les seuls champs modifiables de la ligne, validés d'après son genre (fiche.ts) ; la valeur entière se
// refait côté serveur.
export async function correctFicheLineAction(input: {
  id: string;
  champs: Record<string, unknown>;
}): Promise<{ ok: true } | { error: FicheError }> {
  const ctx = await requireUserContext();
  const parsed = FicheCorrectionSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  const result = await correctFields(ctx, parsed.data.id, parsed.data.champs);
  if (result !== 'ok') return { error: result };
  revalidatePath('/settings');
  return { ok: true };
}

// Elle sort de la fiche, et une reconstruction ne la fait pas revenir.
export async function retireFicheLineAction(
  id: string,
): Promise<{ ok: true } | { error: FicheError }> {
  const ctx = await requireUserContext();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await retireLine(ctx, parsed.data))) return { error: 'introuvable' };
  revalidatePath('/settings');
  return { ok: true };
}

// L'interrupteur d'un agent, sur l'écran Agents : son oui ou son non s'enregistre, et remplace le précédent. Un agent
// qui ne lui est pas proposé à ce moment-là est « introuvable ». Son oui à un agent en service (« Brouillons de
// réponse », « Relances ») lui demande un premier passage (propositions.ts) ; les autres ne tournent pas encore.
export async function answerAgentAction(input: {
  agent: AgentId;
  oui: boolean;
}): Promise<{ ok: true } | { error: FicheError }> {
  const ctx = await requireUserContext();
  const parsed = AgentAnswerSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await answerProposal(ctx, parsed.data.agent, parsed.data.oui)))
    return { error: 'introuvable' };
  revalidatePath('/agents');
  return { ok: true };
}

// « Écarter », depuis le panneau de l'accueil, un brouillon de réponse prêt ou une demande de Leon : la ligne ne se montre
// plus, et le brouillon que Leon avait déposé dans ses brouillons Gmail en est retiré (portrait/brouillon-depot.ts).
// « Retirer de l'accueil », sur un mail que Leon a jugé sans réponse à donner, écarte sa ligne de même : il sort de la
// liste.
// Celle d'un autre, ou déjà écartée, est « introuvable ». Rien n'est envoyé. `resteDansGmail` : Leon n'a pas pu le
// retirer de sa boîte, et l'écran le lui dit.
export async function discardBrouillonAction(
  id: string,
): Promise<{ ok: true; resteDansGmail: boolean } | { error: FicheError }> {
  const ctx = await requireUserContext();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await discardBrouillon(ctx, parsed.data))) return { error: 'introuvable' };
  const withdrawn = await withdrawBrouillon(ctx, parsed.data);
  revalidatePath('/');
  return { ok: true, resteDansGmail: !withdrawn };
}

// « Envoyer » un brouillon prêt et déposé dans Gmail, depuis le panneau de l'accueil, une fois passées les trois
// secondes où elle peut l'annuler (rien n'arrive ici avant) : il part de sa boîte (portrait/brouillon-depot.ts, sendBrouillon). « introuvable » : rien à envoyer d'ici (écarté, jamais
// déposé, déjà envoyé) ; « bouge » : quelqu'un a écrit dans le fil depuis, rien n'est parti ; « echec » : Gmail n'a
// rien envoyé (dans ces deux cas, le brouillon reste dans ses brouillons Gmail) ; « incertain » : Gmail n'a pas
// répondu, le mail est peut-être parti.
export async function sendBrouillonAction(
  id: string,
): Promise<{ ok: true } | { error: FicheError | 'bouge' | 'incertain' | 'echec' }> {
  const ctx = await requireUserContext();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return { error: 'invalide' };
  const sent = await sendBrouillon(ctx, parsed.data);
  if (sent !== 'envoye') return { error: sent };
  revalidatePath('/');
  return { ok: true };
}

// « Supprimer » le mail reçu, depuis le panneau de l'accueil, après sa confirmation : il part à la corbeille de sa
// boîte Gmail, où il reste trente jours, ou dans les Éléments supprimés de sa boîte Outlook (portrait/brouillon-depot.ts,
// trashMail). Puis sa ligne s'écarte, comme par « Écarter » : elle ne se montre plus, et le brouillon que Leon avait
// déposé quitte ses brouillons Gmail.
// « introuvable » : rien à supprimer d'ici (la ligne d'une autre, déjà écartée, une relance) ;
// « echec » : sa boîte n'a rien supprimé. Dans ces deux cas rien ne change.
export async function trashMailAction(
  id: string,
): Promise<{ ok: true; resteDansGmail: boolean } | { error: FicheError | 'echec' }> {
  const ctx = await requireUserContext();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return { error: 'invalide' };
  const trashed = await trashMail(ctx, parsed.data);
  if (trashed !== 'supprime') return { error: trashed };
  await discardBrouillon(ctx, parsed.data);
  const withdrawn = await withdrawBrouillon(ctx, parsed.data);
  revalidatePath('/');
  return { ok: true, resteDansGmail: !withdrawn };
}

// Ses réponses aux questions de Leon, depuis le panneau de l'accueil : une par question, dans le même ordre, de
// REPONSE_MAX_CHARS caractères au plus, vide quand elle ne sait pas ou ne veut pas en parler. Hors de ces bornes :
// « invalide ». Une demande qui n'est pas à elle, déjà répondue, écartée, ou un autre nombre de réponses que de
// questions : « introuvable ». Rien n'est écrit dans les deux cas. Ses réponses gardées, un passage est demandé à la
// file : il écrira le brouillon (portrait/brouillons.ts). Rien n'est envoyé. Une panne de la base est « echec » : son
// erreur citerait ses réponses (une erreur de base cite ses paramètres), elle ne remonte donc pas telle quelle.
export async function answerQuestionsAction(input: {
  id: string;
  reponses: string[];
}): Promise<{ ok: true } | { error: FicheError | 'echec' }> {
  const ctx = await requireUserContext();
  const parsed = QuestionAnswersSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  try {
    if (!(await answerQuestions(ctx, parsed.data.id, parsed.data.reponses)))
      return { error: 'introuvable' };
  } catch (error) {
    logError('brouillons.reponses', error, { userId: ctx.userId });
    return { error: 'echec' };
  }
  await requestBrouillons(ctx);
  revalidatePath('/');
  return { ok: true };
}

// Sa réponse à une relance, depuis le panneau de l'accueil : « Oui », avec ses indications
// (REPONSE_MAX_CHARS caractères au plus, vides quand elle n'en donne pas), ou « Non », qui ne garde pas d'indications.
// Hors de ces bornes : « invalide ». Un mail qui n'attend plus de relance (à une autre, déjà traité, d'un fil qui a
// bougé, hors de la fenêtre) : « introuvable » (portrait/brouillons.ts, answerRelance). Rien n'est écrit dans les deux
// cas. Son oui gardé, un passage est demandé à la file : il écrira la relance ; `id`, sa ligne, sert à l'écarter
// ensuite. Son non ne demande rien. Rien n'est envoyé. Une panne de la base est « echec » : son erreur citerait ses
// indications.
export async function answerRelanceAction(input: {
  sourceId: string;
  message: string;
  oui: boolean;
  indications: string;
}): Promise<{ ok: true; id: string } | { error: FicheError | 'echec' }> {
  const ctx = await requireUserContext();
  const parsed = RelanceAnswerSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  const { sourceId, message, oui, indications } = parsed.data;
  let id: string | null;
  try {
    id = await answerRelance(ctx, { sourceId, message }, oui ? indications : null);
  } catch (error) {
    logError('brouillons.relance', error, { userId: ctx.userId });
    return { error: 'echec' };
  }
  if (!id) return { error: 'introuvable' };
  if (oui) await requestBrouillons(ctx);
  // Pas de revalidatePath : le panneau tient le mail (Leon écrit, avec `id`), qu'un accueil relu remplacerait par un
  // autre, sous une autre clé, rangé à la fin du panneau.
  return { ok: true, id };
}

// « Préparer une réponse » à un mail que Leon avait jugé sans réponse à donner, depuis l'accueil, avec ses indications
// (REPONSE_MAX_CHARS caractères au plus, vides quand elle n'en donne pas) : sa ligne devient son oui
// (portrait/sans-reponse.ts), et un passage est demandé à la file, qui fera le premier appel, sous le plafond du jour.
// `id` : la ligne de son oui, qui remplace l'autre. Hors de ces bornes : « invalide ». Un mail qui n'est plus sans
// réponse (à une autre, déjà demandé, écarté, d'un fil qui a bougé) : « introuvable ». Rien n'est écrit dans les deux
// cas, et rien n'est envoyé. Une panne de la base est « echec » : son erreur citerait ses indications.
export async function prepareReplyAction(input: {
  id: string;
  indications: string;
}): Promise<{ ok: true; id: string } | { error: FicheError | 'echec' }> {
  const ctx = await requireUserContext();
  const parsed = PrepareReplySchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  let id: string | null;
  try {
    id = await prepareReply(ctx, parsed.data.id, parsed.data.indications);
  } catch (error) {
    logError('brouillons.preparer', error, { userId: ctx.userId });
    return { error: 'echec' };
  }
  if (!id) return { error: 'introuvable' };
  await requestBrouillons(ctx);
  // L'accueil relu la range dans « À vous », où Leon écrit.
  revalidatePath('/');
  return { ok: true, id };
}

// « Oui » ou « Non » à une préférence d'écriture que Leon lui propose, depuis le panneau de l'accueil : acceptée, elle
// sert à ses brouillons suivants ; refusée, elle reste en base pour n'être jamais reproposée (portrait/preferences.ts).
// Celle d'une autre, ou qui n'attend plus sa réponse (déjà répondue, retirée) : « introuvable ». Rien n'est envoyé.
export async function answerPreferenceAction(input: {
  id: string;
  oui: boolean;
}): Promise<{ ok: true } | { error: FicheError }> {
  const ctx = await requireUserContext();
  const parsed = PreferenceAnswerSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalide' };
  if (!(await answerPreference(ctx, parsed.data.id, parsed.data.oui)))
    return { error: 'introuvable' };
  revalidatePath('/');
  return { ok: true };
}
