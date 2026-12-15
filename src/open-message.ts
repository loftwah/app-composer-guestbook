import { error, sign } from './common.ts';
import type { ResourceEnv, ResourceRow } from './resources.ts';

// Only the selected active revision opts in. The resource must still allow
// public contributions and pass visibility, pause and capacity checks.
export function openMessages(env: ResourceEnv, resource: ResourceRow) {
  return env.OPEN_MESSAGE_INVITATION === resource.id + ':' + resource.active_revision;
}

export async function ticket(env: ResourceEnv, origin: string, stamp = Date.now() + '.' + crypto.randomUUID()) {
  if (!env.OWNER_API_TOKEN) throw Error('Message verification is unavailable.');
  const proof = await sign(['guestbook-message-v1', origin, env.OPEN_MESSAGE_INVITATION, stamp].join('|'), env.OWNER_API_TOKEN);
  return stamp + '.' + proof;
}

export async function checkMessage(env: ResourceEnv, origin: string, token: unknown, caption: string, author: string) {
  const bad = () => error('Copy your message and reopen this guestbook to get a fresh form.', 403);
  if (typeof token !== 'string' || !/^\d{13}\.[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(token)) return bad();
  const [created, nonce] = token.split('.');
  const age = Date.now() - Number(created);
  if (age < 0 || age > 3600000 || token !== await ticket(env, origin, created + '.' + nonce)) return bad();
  if (age < 1500) return error('Please wait a moment before sending.', 429);
  const normalise = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\s+/gu, ' ').trim();
  const content = normalise(caption);
  if (!content || /(?:https?:|www\.|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b|\S+@\S+)/iu.test(content + ' ' + normalise(author)))
    return error('Please leave a message without links or email addresses.');
  // Store only short-lived keyed digests, never a second copy of the text.
  const fingerprint = await sign('message-duplicate|' + env.OPEN_MESSAGE_INVITATION + '|' + content, env.OWNER_API_TOKEN);
  const claim = async (key: string, expires: number) => env.DB.prepare(
    'INSERT INTO rate_limits(id,n,expires) VALUES(?,1,?) ON CONFLICT(id) DO NOTHING RETURNING n'
  ).bind('message:' + key, expires).first();
  const form = 'form:' + nonce, text = 'text:' + fingerprint;
  const releaseForm = () => env.DB.prepare('DELETE FROM rate_limits WHERE id=?').bind('message:' + form).run();
  if (!await claim(form, Number(created) + 3600000)) return bad();
  if (!await claim(text, Date.now() + 86400000)) {
    await releaseForm();
    return error('This message was already submitted recently. Please check with the owner before resending.', 409);
  }
  // Only a definite refusal can release both reservations. Uncertain storage
  // acknowledgements retain them so an accepted message cannot be replayed.
  return () => env.DB.prepare('DELETE FROM rate_limits WHERE id IN (?,?)')
    .bind('message:' + form, 'message:' + text).run();
}
