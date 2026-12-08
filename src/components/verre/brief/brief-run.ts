import type { ReplyOutcome, ReplyProgress } from '@/components/discussion/read-reply';

// La préparation d'un brief, côté navigateur, sans React : l'action commence la discussion (prepareBriefAction), puis
// la réponse se lance par la route des discussions (readReply), qui la finit côté serveur même si la page part. Deux
// réponses déjà en cours (429) : une seconde tentative après une pause, puis « occupé ». Testé seul.

export const BUSY_RETRY_MS = 4000;

export type BriefFailure = 'plafond' | 'introuvable' | 'occupe' | 'echec';
export type BriefRun =
  | { status: 'pret'; discussionId: string }
  // `retry` : de quoi relancer la réponse dans la même discussion ; null quand rien n'a été créé.
  | {
      status: 'echec';
      reason: BriefFailure;
      retry: { discussionId: string; question: string } | null;
    };

export type BriefDeps = {
  prepare: (
    key: string,
  ) => Promise<{ ok: true; discussionId: string; question: string } | { error: string }>;
  read: (
    discussionId: string,
    question: string,
    onProgress: (progress: ReplyProgress) => void,
  ) => Promise<ReplyOutcome>;
  wait: (ms: number) => Promise<void>;
};

// L'issue d'une réponse : prête dès que le serveur la tient (finie, ou qu'il la finit sans lecteur), sinon ce qui a
// manqué. Une session expirée ou une autre adresse : « pas abouti », comme une panne.
function issueOf(status: ReplyOutcome['status']): 'pret' | BriefFailure {
  if (status === 'finie' || status === 'coupee' || status === 'en-cours') return 'pret';
  if (status === 'plafond' || status === 'occupe') return status;
  return 'echec';
}

export async function answerBrief(
  discussionId: string,
  question: string,
  deps: BriefDeps,
  onProgress: (progress: ReplyProgress) => void,
): Promise<BriefRun> {
  let outcome = await deps.read(discussionId, question, onProgress);
  if (outcome.status === 'occupe') {
    await deps.wait(BUSY_RETRY_MS);
    outcome = await deps.read(discussionId, question, onProgress);
  }
  const issue = issueOf(outcome.status);
  return issue === 'pret'
    ? { status: 'pret', discussionId }
    : { status: 'echec', reason: issue, retry: { discussionId, question } };
}

export async function runBrief(
  key: string,
  deps: BriefDeps,
  onProgress: (progress: ReplyProgress) => void,
): Promise<BriefRun> {
  const prepared = await deps.prepare(key).catch(() => ({ error: 'echec' }));
  if (!('ok' in prepared)) {
    if (prepared.error === 'plafond' || prepared.error === 'introuvable')
      return { status: 'echec', reason: prepared.error, retry: null };
    return { status: 'echec', reason: 'echec', retry: null };
  }
  return answerBrief(prepared.discussionId, prepared.question, deps, onProgress);
}
