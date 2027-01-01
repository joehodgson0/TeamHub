// Replit Auth integration - referenced from javascript_log_in_with_replit blueprint
import * as client from "openid-client";
import { Strategy, type VerifyFunction } from "openid-client/passport";
import { randomBytes } from "node:crypto";

import passport from "passport";
import session from "express-session";
import type { Express, RequestHandler } from "express";
import memoize from "memoizee";
import connectPg from "connect-pg-simple";
import { storage } from "./storage";
import { sendWelcomeEmailOnce } from "./services/welcomeEmailService";
import {
  createWebsiteSessionHandoff,
  WEBSITE_HANDOFF_TTL_MS,
} from "./sessionHandoff";
import {
  getForwardedRequestOrigin,
  getApiPublicOrigin,
  getWebsiteOriginFromRequest,
  isAllowedWebsiteOrigin,
  normaliseOrigin,
} from "./websiteOrigins";

// Allow both email/password and Replit OAuth in all environments
const hasReplitDomains = !!process.env.REPLIT_DOMAINS;

const getOidcConfig = memoize(
  async () => {
    return await client.discovery(
      new URL(process.env.ISSUER_URL ?? "https://replit.com/oidc"),
      process.env.REPL_ID!
    );
  },
  { maxAge: 3600 * 1000 }
);

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });

  const isProduction = process.env.NODE_ENV === 'production';
  const crossSite = process.env.SESSION_CROSS_SITE === "true";

  return session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    name: isProduction ? '__Host-session' : 'session', // __Host- prefix requires secure cookies
    cookie: {
      httpOnly: true,
      secure: isProduction || crossSite,
      sameSite: crossSite ? "none" : "lax",
      maxAge: sessionTtl,
    },
  });
}

function updateUserSession(
  user: any,
  tokens: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers
) {
  user.claims = tokens.claims();
  user.access_token = tokens.access_token;
  user.refresh_token = tokens.refresh_token;
  user.expires_at = user.claims?.exp;
}

async function upsertUser(
  claims: any,
) {
  return storage.upsertUser({
    id: claims["sub"],
    email: claims["email"],
    firstName: claims["first_name"],
    lastName: claims["last_name"],
    profileImageUrl: claims["profile_image_url"],
  });
}

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());
  app.use(passport.initialize());
  app.use(passport.session());

  // Setup Replit OAuth if REPLIT_DOMAINS is available
  if (!hasReplitDomains) {
    console.log('Replit OAuth not configured (REPLIT_DOMAINS missing) - email/password auth only');
    return;
  }

  console.log('Replit OAuth configured - both Google and email/password auth available');
  
  const config = await getOidcConfig();

  const verify: VerifyFunction = async (
    tokens: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers,
    verified: passport.AuthenticateCallback
  ) => {
    try {
      const user: any = {};
      updateUserSession(user, tokens);
      const dbUser = await upsertUser(tokens.claims());
      if (dbUser?.id) {
        user.claims = { ...user.claims, sub: dbUser.id };
      }
      verified(null, user);
    } catch (error) {
      console.error("[auth] OAuth verify failed:", error);
      verified(error as Error);
    }
  };

  for (const domain of process.env
    .REPLIT_DOMAINS!.split(",")) {
    const strategy = new Strategy(
      {
        name: `replitauth:${domain}`,
        config,
        scope: "openid email profile offline_access",
        callbackURL: `https://${domain}/api/callback`,
      },
      verify,
    );
    passport.use(strategy);
  }

  passport.serializeUser((user: Express.User, cb) => cb(null, user));
  passport.deserializeUser((user: Express.User, cb) => cb(null, user));

  app.get("/api/login", (req, res, next) => {
    const apiOrigin = getApiPublicOrigin();
    const websiteOrigin = getWebsiteOriginFromRequest(req);
    const forwardedOrigin = getForwardedRequestOrigin(req);

    // Start OIDC on the API's own origin so the OIDC state cookie is
    // first-party. The callback then hands the authenticated session to the
    // requesting website through a short-lived, one-use encrypted token.
    if (
      apiOrigin &&
      forwardedOrigin &&
      forwardedOrigin !== apiOrigin &&
      !isAllowedWebsiteOrigin(forwardedOrigin)
    ) {
      return res.status(403).send("The sign-in website is not allowed.");
    }

    if (websiteOrigin && apiOrigin && websiteOrigin !== apiOrigin) {
      const loginUrl = new URL("/api/login", apiOrigin);
      loginUrl.searchParams.set("returnTo", websiteOrigin);
      return res.redirect(302, loginUrl.toString());
    }

    if (websiteOrigin && !apiOrigin && process.env.NODE_ENV === "production") {
      return res.status(503).send("API_PUBLIC_URL must be configured for website sign-in.");
    }

    const rawReturnTo = typeof req.query.returnTo === "string"
      ? req.query.returnTo
      : undefined;
    const requestedReturnTo = rawReturnTo ? normaliseOrigin(rawReturnTo) || undefined : undefined;
    const storedReturnTo = (req.session as any).websiteAuthReturnTo as string | undefined;
    const storedReturnExpiresAt = (req.session as any).websiteAuthReturnExpiresAt as number | undefined;
    const returnTo = requestedReturnTo || (
      storedReturnTo && storedReturnExpiresAt && storedReturnExpiresAt > Date.now()
        ? storedReturnTo
        : undefined
    );

    if (rawReturnTo && (!requestedReturnTo || !isAllowedWebsiteOrigin(requestedReturnTo))) {
      return res.status(400).send("The requested sign-in website is not allowed.");
    }

    const beginAuthentication = () => passport.authenticate(`replitauth:${req.hostname}`, {
      prompt: "login consent",
      scope: ["openid", "email", "profile", "offline_access"],
    })(req, res, next);

    if (!returnTo) return beginAuthentication();

    (req.session as any).websiteAuthReturnTo = returnTo;
    (req.session as any).websiteAuthReturnExpiresAt = Date.now() + 10 * 60 * 1000;
    return req.session.save((error) => {
      if (error) return next(error);
      beginAuthentication();
    });
  });

  app.get("/api/callback", (req, res, next) => {
    passport.authenticate(`replitauth:${req.hostname}`, (err: any, user: any) => {
      if (err || !user) {
        return res.redirect("/api/login");
      }
      
      req.logIn(user, async (loginErr: any) => {
        if (loginErr) {
          return next(loginErr);
        }
        
        // Unify sessions: set traditional session userId from OAuth user claims
        // This allows the frontend's /api/auth/user-session check to work for OAuth users
        const claims = (req.user as any)?.claims;
        if (claims?.sub) {
          (req.session as any).userId = claims.sub;
          const preferredWebsite = (req.session as any).websiteAuthReturnTo as string | undefined;
          await sendWelcomeEmailOnce(claims.sub, preferredWebsite).catch((error) => {
            console.error("[welcome-email] OAuth sign-up succeeded but welcome email processing failed:", error);
          });
        }
        
        const returnTo = (req.session as any).websiteAuthReturnTo as string | undefined;
        const returnExpiresAt = (req.session as any).websiteAuthReturnExpiresAt as number | undefined;
        delete (req.session as any).websiteAuthReturnTo;
        delete (req.session as any).websiteAuthReturnExpiresAt;

        if (returnTo && returnExpiresAt && returnExpiresAt > Date.now() && isAllowedWebsiteOrigin(returnTo)) {
          const nonce = randomBytes(32).toString("base64url");
          const expiresAt = Date.now() + WEBSITE_HANDOFF_TTL_MS;
          (req.session as any).websiteAuthHandoffNonce = nonce;
          (req.session as any).websiteAuthHandoffOrigin = returnTo;
          (req.session as any).websiteAuthHandoffExpiresAt = expiresAt;

          return req.session.save((saveError) => {
            if (saveError) return next(saveError);
            try {
              const token = createWebsiteSessionHandoff({
                sessionId: req.sessionID,
                nonce,
                origin: returnTo,
                expiresAt,
              }, process.env.SESSION_SECRET!);
              const destination = new URL("/", returnTo);
              destination.hash = `session_handoff=${token}`;
              return res.redirect(302, destination.toString());
            } catch (handoffError) {
              return next(handoffError);
            }
          });
        }

        return res.redirect("/");
      });
    })(req, res, next);
  });

  app.get("/api/logout", (req, res) => {
    req.logout(() => {
      res.redirect(
        client.buildEndSessionUrl(config, {
          client_id: process.env.REPL_ID!,
          post_logout_redirect_uri: `${req.protocol}://${req.hostname}`,
        }).href
      );
    });
  });
}

export const isAuthenticated: RequestHandler = async (req, res, next) => {
  const user = req.user as any;

  if (!req.isAuthenticated() || !user.expires_at) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const now = Math.floor(Date.now() / 1000);
  if (now <= user.expires_at) {
    return next();
  }

  const refreshToken = user.refresh_token;
  if (!refreshToken) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const config = await getOidcConfig();
    const tokenResponse = await client.refreshTokenGrant(config, refreshToken);
    updateUserSession(user, tokenResponse);
    return next();
  } catch (error) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
};
