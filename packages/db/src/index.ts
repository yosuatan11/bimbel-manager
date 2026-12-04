import { PrismaClient } from "../generated/client/client";
import { PrismaPg } from "@prisma/adapter-pg";
export { Prisma } from "../generated/client/client";
export * from "../generated/client/enums";
const globalDb = globalThis as unknown as { bimbelDb?: PrismaClient };
export const db =
  globalDb.bimbelDb ??
  new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL,
      max: 5,
    }),
  });
if (process.env.NODE_ENV !== "production") globalDb.bimbelDb = db;
