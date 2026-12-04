import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { db } from "@bimbel/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { nextCookies } from "better-auth/next-js";

export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "postgresql" }),
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://bimbel-agape.biz.id",
    "http://bimbel-agape.biz.id",
    ...(process.env.BETTER_AUTH_URL ? [process.env.BETTER_AUTH_URL] : []),
  ],
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
  },
  session: { modelName: "authSession", expiresIn: 60 * 60 * 24 * 7 },
  rateLimit: { enabled: true, storage: "database", window: 60, max: 40 },
  user: {
    additionalFields: {
      role: { type: "string", defaultValue: "TEACHER", input: false },
      active: { type: "boolean", defaultValue: true, input: false },
    },
  },
  plugins: [nextCookies()],
});

export async function currentUser() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, role: true, active: true, email: true },
  });
  return user?.active ? user : null;
}

export async function requireUser(owner = false) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (owner && user.role !== "OWNER") redirect("/");
  return user;
}
