import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { compare } from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { resolveLiveAuthUrl } from "@/lib/email";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientAddress } from "@/lib/http";

if (process.env.NODE_ENV === "production") {
  const resolvedAuthUrl = resolveLiveAuthUrl();
  if (resolvedAuthUrl) {
    process.env.AUTH_URL = resolvedAuthUrl;
  }
}

const credentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    Google({
      allowDangerousEmailAccountLinking: false,
    }),
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) return null;
        if (!(await checkRateLimit(`login:${getClientAddress(request)}`, 20, 15 * 60 * 1000))) {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email.toLowerCase() },
        });

        if (
          !user?.passwordHash ||
          !user.emailVerified ||
          !(await compare(parsed.data.password, user.passwordHash))
        ) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) {
        const account = await prisma.user.findUnique({
          where: { id: user.id },
          select: { authVersion: true },
        });
        token.sub = user.id;
        token.authVersion = account?.authVersion ?? 0;
      } else if (token.sub && typeof token.authVersion === "number") {
        const account = await prisma.user.findUnique({
          where: { id: token.sub },
          select: { authVersion: true },
        });
        if (!account || account.authVersion !== token.authVersion) {
          token.sub = undefined;
          token.exp = 0;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub;
      return session;
    },
  },
  events: {
    async signIn({ user, account }) {
      if (account && account.provider !== "credentials" && user.id) {
        await prisma.user.updateMany({
          where: { id: user.id, emailVerified: null },
          data: { emailVerified: new Date() },
        });
      }
    },
  },
});
