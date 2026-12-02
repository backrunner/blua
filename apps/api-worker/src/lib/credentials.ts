import { hashPassword } from 'better-auth/crypto';
/** Used exclusively by offline provisioning commands. */
export async function credentialStatements(
  id: string,
  email: string,
  password: string,
  name = 'Member',
) {
  const address = email.trim().toLowerCase();
  if (!id || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || password.length < 12)
    throw new Error(
      'Provide an account ID, a valid email and a password of at least 12 characters',
    );
  const now = Date.now();
  return [
    {
      sql: 'insert into auth_users(id,name,email,email_verified,created_at,updated_at) values(?,?,?,1,?,?)',
      params: [id, name.trim().slice(0, 80) || 'Member', address, now, now],
    },
    {
      sql: "insert into auth_accounts(id,user_id,account_id,provider_id,password,created_at,updated_at) values(?,?,?,'credential',?,?,?)",
      params: [crypto.randomUUID(), id, id, await hashPassword(password), now, now],
    },
  ];
}
