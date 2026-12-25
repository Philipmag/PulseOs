import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const N = 32768; // about 32 MB per hash
const derive = (password: string, salt: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scrypt(password, salt, 32, { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await derive(password, salt)).toString("base64")}`;
}

/** Always does the work, so a missing account takes as long as a wrong password. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [salt, hash] = (stored ?? ".").split(".") as [string, string];
  const actual = await derive(password, Buffer.from(salt || "none", "base64"));
  const expected = Buffer.from(hash, "base64");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
