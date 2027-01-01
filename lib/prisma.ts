import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

function getConnectionString() {
  const raw = process.env.DATABASE_URL ?? "";
  if (!raw) return raw;
  try {
    const url = new URL(raw);
    const sslMode = url.searchParams.get("sslmode");
    if ((sslMode === "require" || sslMode === "prefer" || sslMode === "verify-ca") && !url.searchParams.has("uselibpqcompat")) {
      url.searchParams.set("sslmode", "verify-full");
    }
    return url.toString();
  } catch {
    return raw;
  }
}

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function createPrismaClient() {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: getConnectionString(),
      max: 10,
    }),
    transactionOptions: {
      maxWait: 10000,
      timeout: 15000,
    },
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

function isStaleClient(instance?: PrismaClient) {
  if (!instance) return true;
  const record = instance as unknown as Record<string, unknown>;
  return !record.mediaItem || !record.viewSession || !record.uploadSession || !record.appLock;
}

export const prisma = isStaleClient(globalForPrisma.prisma)
  ? createPrismaClient()
  : globalForPrisma.prisma!;

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
