import type { Express } from "express";
import { createServer, type Server } from "http";
import { z } from "zod";
import { storage } from "./storage";
import { insertMatchResultSchema, createFeeSchema, upsertFeeScheduleSchema, createFeeEnrollmentSchema, roleSelectionSchema, createFeePlanSchema, mockPaymentMethodTypeEnum, updateClubCommissionSchema, createTrialistRequestSchema, reviewTrialistRequestSchema } from "@shared/schema";
import { setupAuth, isAuthenticated } from "./replitAuth";
import bcrypt from "bcryptjs";
import { getStripePublicConfig } from "./stripeClient";
import { areMockPaymentsEnabled } from "./paymentEnvironment";
import {
  confirmStripeCheckoutSession,
  confirmStripePaymentIntent,
  createClubStripeOnboardingLink,
  createStripePaymentIntentForFee,
  getClubStripeAccountStatus,
  issueStripeRefundRequest,
} from "./payments/stripe-connect-service";
import { processStripeConnectWebhook, processStripeWebhook } from "./payments/stripe-webhooks";
import { buildInstallmentPlan, determineFeeType } from "./services/feeCalculator";
import { sendReminderForAssignment, runFeeReminderSweepNow } from "./services/feeReminderService";
import { requestPasswordReset, resetPassword } from "./services/passwordResetService";
import { isSameDependentIdentity } from "./services/dependentIdentity";
import { buildWeeklyEventTimes, MAX_EVENT_REPEAT_WEEKS } from "@shared/event-duration";
import { acceptTeamInvitation, getTeamInvitation, sendTeamInvitation } from "./services/teamInvitationService";
import { acceptTrialistInvitation, createTrialistRequest, getEligibleTrialistTeams, getMyTrialistRequests, getTeamTrialistRequests, getTrialistInvitation, getTrialistPlayerIds, getTrialistRequestById, reviewTrialistRequest, TrialistRequestError } from "./services/trialistRequestService";
import { sendWelcomeEmailOnce } from "./services/welcomeEmailService";
import { getEventParticipationPhase } from "@shared/event-participation";
import { isUnplayedMatchOutcome } from "@shared/event-outcome";
import { createClubManagerApplication, getMyClubManagerApplications, getPendingClubManagerApplications, reviewClubManagerApplication, updateClubPlatformCommission } from "./services/clubManagerService";
import { registerBrandRoutes } from "./brandRoutes";
import { userWithoutSecret } from "./userResponse";
import { cancelClubFeeAssignment, createClubFeePlan, deactivateClubFeePlan, getClubFeeOverview, getClubFeePlans, getMyFeeAssignments } from "./services/clubFeeService";
import { decideCoachRefund, deleteMockPaymentMethod, getClubRefundRequests, getMockPaymentMethods, getMyRefundRequests, processMockPayment, requestCoachRefund, saveMockPaymentMethod } from "./services/mockPaymentsService";
import { canCoachReviewTrialistInvite, canParentRequestTrialistInvite } from "./services/trialistAccessPolicy";
import { registerSessionHandoffRoutes } from "./sessionHandoffRoutes";
import { getWebsiteOriginFromRequest } from "./websiteOrigins";
import { registerRegistrationRoutes } from "./registrationRoutes";
import { registerSquadNumberRoutes } from "./squadNumberRoutes";
import { registerMembershipPackageRoutes } from "./membershipPackageRoutes";
import { registerMembershipPaymentRoutes } from "./membershipPaymentRoutes";
import { registerAdminDashboardRoutes } from "./adminDashboardRoutes";
import { registerMessagingRoutes } from "./messagingRoutes";
import { registerStaffRoleRoutes } from "./staffRoleRoutes";
import { registerKitShopRoutes } from "./kitShopRoutes";
import { actorHasClubPermission, canViewPlayerMedical, isClubWideStaff, loadActor, membershipRolesForClub } from "./services/clubAccess";
import { minimisePlayerFields } from "@shared/staff-permissions";
import { startPlayerRegistration } from "./services/registrationService";
import { RegistrationError } from "./services/registrationErrors";
import { filterEventsForUser, filterMatchResultsForUser, getVisibleEventForUser, listVisibleEventsForUser } from "./services/eventVisibilityService";
import {
  ClubCalendarError,
  clubWideEventRequestSchema,
  createClubWideEvent,
  deleteClubWideEvent,
  listClubCalendarForUser,
  updateClubWideEvent,
} from "./services/clubCalendarService";

const passwordResetRequests = new Map<string, { count: number; resetAt: number }>();
const PASSWORD_RESET_WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_RESET_MAX_REQUESTS = 5;
const teamInvitationRequests = new Map<string, { count: number; resetAt: number }>();
const TEAM_INVITATION_WINDOW_MS = 60 * 60 * 1000;
const TEAM_INVITATION_MAX_REQUESTS = 20;

function maskEmail(email: string): string {
  const [localPart, domain] = email.split("@");
  if (!localPart || !domain) return "the invited email address";
  return `${localPart.slice(0, 1)}${"*".repeat(Math.max(3, localPart.length - 1))}@${domain}`;
}

function isMissingTrialistSchema(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42P01");
}

function canSendTeamInvitation(userId: string): boolean {
  const now = Date.now();
  const current = teamInvitationRequests.get(userId);
  if (!current || current.resetAt <= now) {
    teamInvitationRequests.set(userId, { count: 1, resetAt: now + TEAM_INVITATION_WINDOW_MS });
    return true;
  }
  if (current.count >= TEAM_INVITATION_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

function canRequestPasswordReset(key: string): boolean {
  const now = Date.now();
  const current = passwordResetRequests.get(key);
  if (!current || current.resetAt <= now) {
    passwordResetRequests.set(key, { count: 1, resetAt: now + PASSWORD_RESET_WINDOW_MS });
    return true;
  }
  if (current.count >= PASSWORD_RESET_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Setup Replit Auth - referenced from javascript_log_in_with_replit blueprint
  await setupAuth(app);
  registerSessionHandoffRoutes(app);
  registerBrandRoutes(app);
  registerRegistrationRoutes(app);
  registerSquadNumberRoutes(app);
  registerMembershipPackageRoutes(app);
  registerMembershipPaymentRoutes(app);
  registerAdminDashboardRoutes(app);
  registerMessagingRoutes(app);
  registerStaffRoleRoutes(app);
  registerKitShopRoutes(app);

  const getUserIdFromSession = (req: any): string | null =>
    req.session?.userId || req.user?.claims?.sub || null;

  const canManageClub = async (userId: string, clubId: string): Promise<boolean> => {
    const user = await storage.getUser(userId);
    if (!user) return false;
    if (user.roles?.includes("admin")) return true;
    const activeClubId = user.activeClubId || user.clubId;
    return activeClubId === clubId && user.clubMemberships?.some(
      (membership) => membership.clubId === clubId && membership.roles.includes("clubManager"),
    ) === true;
  };

  const getAppBaseUrl = (req?: any): string => {
    const websiteOrigin = req ? getWebsiteOriginFromRequest(req) : null;
    if (websiteOrigin) return websiteOrigin;

    const configuredDomain = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
    const developmentUrl = configuredDomain
      ? `https://${configuredDomain}`
      : process.env.REPLIT_DEV_DOMAIN
        ? `https://${process.env.REPLIT_DEV_DOMAIN}`
        : null;
    const rawUrl = process.env.NODE_ENV === "production"
      ? process.env.APP_URL || developmentUrl
      : developmentUrl || process.env.APP_URL;
    if (!rawUrl) throw new Error("APP_URL_NOT_CONFIGURED");
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.hostname !== "localhost") {
      throw new Error("APP_URL_MUST_USE_HTTPS");
    }
    return url.origin;
  };

  const paymentErrorStatus = (error: unknown): number => {
    const code = error instanceof Error ? error.message : "";
    if (code === "FEE_ASSIGNMENT_ACCESS_DENIED") return 403;
    if (code === "FEE_ASSIGNMENT_NOT_FOUND" || code === "FEE_NOT_FOUND" || code === "CLUB_NOT_FOUND" || code === "PAYMENT_NOT_FOUND") return 404;
    if (code === "PAYMENT_ALREADY_IN_PROGRESS" || code === "FEE_ALREADY_PAID" || code === "FEE_ASSIGNMENT_CANCELLED" || code === "CLUB_PAYOUTS_NOT_CONFIGURED" || code === "CLUB_PAYOUTS_NOT_READY") return 409;
    if (code === "STRIPE_PAYMENTS_DISABLED" || code === "STRIPE_CHECKOUT_NOT_READY" || code === "STRIPE_WEBHOOK_NOT_CONFIGURED") return 503;
    if (code === "PAYMENT_MODE_MISMATCH") return 409;
    if (code.startsWith("STRIPE_")) return 503;
    if (code === "APP_URL_NOT_CONFIGURED" || code === "APP_URL_MUST_USE_HTTPS") return 503;
    return 400;
  };

  const createDependentRequestSchema = z.object({
    name: z.string().trim().min(2).max(200),
    dateOfBirth: z.coerce.date().refine((date) => date <= new Date(), "Date of birth cannot be in the future"),
    teamCode: z.string().trim().length(8).transform((code) => code.toUpperCase()),
  });

  const createEventRequestSchema = z.object({
    type: z.enum(["match", "tournament", "training", "social"]),
    friendly: z.boolean().optional().default(false),
    name: z.string().trim().optional(),
    opponent: z.string().trim().optional(),
    location: z.string().trim().min(1, "Location is required"),
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
    meetBeforeMinutes: z.union([
      z.literal(0),
      z.literal(15),
      z.literal(30),
      z.literal(45),
      z.literal(60),
    ]).optional().default(0),
    additionalInfo: z.string().trim().optional(),
    teamId: z.string().min(1, "Team is required"),
    homeAway: z.enum(["home", "away"]).optional(),
    availability: z.record(z.string(), z.enum(["available", "unavailable", "pending"])).optional(),
    attendance: z.record(z.string(), z.enum(["attended", "absent"])).optional(),
    repeatWeeks: z.coerce.number().int().min(1).max(MAX_EVENT_REPEAT_WEEKS).optional().default(1),
  }).refine(({ startTime, endTime }) => endTime > startTime, {
    message: "End time must be after start time",
    path: ["endTime"],
  });

  const createDependent = async (userId: string, body: unknown) => {
    const parsed = createDependentRequestSchema.safeParse(body);
    if (!parsed.success) {
      return { status: 400, error: "Enter a name, valid date of birth, and 8-character team code" } as const;
    }

    const parent = await storage.getUser(userId);
    if (!parent || !parent.roles?.includes("parent")) {
      return { status: 403, error: "Only parents or guardians can add a dependant" } as const;
    }

    const team = await storage.getTeamByCode(parsed.data.teamCode);
    if (!team) return { status: 404, error: "No team found with that code" } as const;
    try {
      const created = await startPlayerRegistration({
        parentUserId: userId,
        name: parsed.data.name,
        dateOfBirth: parsed.data.dateOfBirth,
        teamCode: parsed.data.teamCode,
      });
      return { status: 200, player: created.player, team: created.team } as const;
    } catch (error) {
      if (error instanceof RegistrationError) {
        return {
          status: error.statusCode,
          error: error.message,
          code: error.statusCode === 409 ? "DUPLICATE_DEPENDANT" : undefined,
        } as const;
      }
      throw error;
    }
  };

  const updateClubRoleSelection = async (userId: string, rawRoles: unknown) => {
    const parsed = roleSelectionSchema.safeParse({ roles: rawRoles });
    if (!parsed.success) return { error: "Choose coach, parent, or both" } as const;
    const user = await storage.getUser(userId);
    if (!user) return { error: "User not found" } as const;
    const existingMembership = user.clubMemberships?.find((membership) => membership.clubId === user.activeClubId);
    const preservedStaffRoles = (existingMembership?.roles || []).filter((role) => role !== "coach" && role !== "parent");
    const roles = [
      ...parsed.data.roles,
      ...preservedStaffRoles,
    ];
    if (user.activeClubId) {
      await storage.upsertClubMembership(userId, user.activeClubId, roles);
    } else {
      await storage.updateUser(userId, {
        roles: [...parsed.data.roles, ...(user.roles.includes("admin") ? ["admin" as const] : [])],
      });
    }
    return { user: await storage.getUser(userId) } as const;
  };

  const associateUserWithClub = async (userId: string, clubCode: string) => {
    const club = await storage.getClubByCode(clubCode.trim().toUpperCase());
    if (!club) return { error: "No club found with that code", status: 404 } as const;
    const user = await storage.getUser(userId);
    if (!user) return { error: "User not found", status: 404 } as const;
    const existingMembership = user.clubMemberships?.find((membership) => membership.clubId === club.id);
    const firstClubAssociation = !user.activeClubId && !user.clubMemberships?.length;
    const roles = existingMembership?.roles || (firstClubAssociation
      ? user.roles.filter((role): role is "coach" | "parent" => role === "coach" || role === "parent")
      : []);
    await storage.upsertClubMembership(userId, club.id, roles);
    const updates: Partial<User> = { activeClubId: club.id };
    if (!user.clubId) updates.clubId = club.id;
    await storage.updateUser(userId, updates);
    return { user: await storage.getUser(userId), clubName: club.name } as const;
  };

  // Traditional username/password auth routes
  app.post('/api/auth/register', async (req, res) => {
    try {
      const { email, password, firstName, lastName } = req.body;
      
      if (!email || !password) {
        return res.status(400).json({ success: false, error: 'Email and password required' });
      }
      
      // Check if user already exists
      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        return res.status(400).json({ success: false, error: 'User already exists with this email' });
      }
      
      // Hash password
      const saltRounds = 10;
      const hashedPassword = await bcrypt.hash(password, saltRounds);
      
      // Generate user ID
      const userId = `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      // Create user
      const userData = {
        id: userId,
        email,
        password: hashedPassword,
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        profileImageUrl: undefined
      };
      
      const user = await storage.upsertUser(userData);
      await sendWelcomeEmailOnce(user.id, getWebsiteOriginFromRequest(req) || undefined).catch((error) => {
        console.error("[welcome-email] Registration succeeded but welcome email processing failed:", error);
      });
      
      // Create session by setting req.user for traditional auth
      req.session.userId = user.id;
      
      res.json({ success: true, user: userWithoutSecret(user) });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ success: false, error: 'Failed to register user' });
    }
  });
  
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body;
      console.log('Login attempt for email:', email);

      if (!email || !password) {
        return res.status(400).json({ success: false, error: 'Email and password required' });
      }

      // Find user
      const user = await storage.getUserByEmail(email);
      console.log('User found:', user ? 'yes' : 'no');

      if (!user) {
        return res.status(404).json({ success: false, error: 'No account found with this email address' });
      }

      if (!user.password) {
        return res.status(401).json({ success: false, error: 'This account uses a different sign-in method' });
      }

      // Check password
      const validPassword = await bcrypt.compare(password, user.password);
      if (!validPassword) {
        return res.status(401).json({ success: false, error: 'Incorrect password' });
      }

      // Create session
      req.session.userId = user.id;

      res.json({ success: true, user: userWithoutSecret(user) });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ success: false, error: 'Database connection error. Please try again.' });
    }
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const genericMessage = "If an account exists for that email, a password reset link has been sent.";
    try {
      const parsed = z.object({ email: z.string().email().max(320) }).safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: "Enter a valid email address" });
      }

      const key = `${req.ip}:${parsed.data.email.trim().toLowerCase()}`;
      if (!canRequestPasswordReset(key)) {
        return res.status(429).json({ success: false, error: "Too many requests. Please try again later." });
      }

      await requestPasswordReset(parsed.data.email, getWebsiteOriginFromRequest(req) || undefined);
      return res.json({ success: true, message: genericMessage });
    } catch (error) {
      console.error("Forgot password error:", error);
      // Keep the response generic so provider or account state is not disclosed.
      return res.json({ success: true, message: genericMessage });
    }
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    try {
      const parsed = z.object({
        token: z.string().min(64).max(128),
        password: z.string().min(8).max(128),
      }).safeParse(req.body);

      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: "Use a valid reset link and a password of at least 8 characters.",
        });
      }

      const changed = await resetPassword(parsed.data.token, parsed.data.password);
      if (!changed) {
        return res.status(400).json({
          success: false,
          error: "This reset link is invalid, expired, or has already been used.",
        });
      }

      return res.json({ success: true, message: "Your password has been reset. You can now sign in." });
    } catch (error) {
      console.error("Reset password error:", error);
      return res.status(500).json({ success: false, error: "Unable to reset password. Please try again." });
    }
  });
  
  app.post('/api/auth/logout-traditional', (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ success: false, error: 'Failed to logout' });
      }
      res.json({ success: true });
    });
  });

  // Delete account - supports both session and Replit Auth
  app.delete('/api/auth/delete-account', async (req: any, res) => {
    try {
      console.log('Delete account request received');
      console.log('Has session:', !!req.session);
      console.log('Has user:', !!req.user);
      console.log('Session userId:', req.session?.userId);
      console.log('User claims:', req.user?.claims);

      // Get userId from session-based auth (web traditional auth)
      let userId = req.session?.userId;
      
      // Fallback to Replit Auth if no session
      if (!userId && req.user?.claims?.sub) {
        userId = req.user.claims.sub;
      }
      
      // If still no userId, try checking if req.isAuthenticated()
      if (!userId && req.isAuthenticated?.()) {
        userId = req.user?.id || req.user?.claims?.sub;
      }
      
      if (!userId) {
        console.log('No userId found - returning 401');
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }

      console.log('Deleting account for user:', userId);

      // Delete all posts created by the user
      const userPosts = await storage.getPostsByClubId(userId);
      console.log('Found posts to delete:', userPosts.length);
      for (const post of userPosts) {
        if (post.authorId === userId) {
          await storage.deletePost(post.id);
        }
      }

      // Delete all players (dependents) associated with the user
      console.log('Deleting players for parent:', userId);
      await storage.deletePlayersByParentId(userId);

      // Delete the user account
      console.log('Deleting user:', userId);
      await storage.deleteUser(userId);

      // Destroy session if it exists (for web traditional auth)
      if (req.session?.destroy) {
        req.session.destroy((err: any) => {
          if (err) {
            console.error('Session destroy error:', err);
            return res.status(500).json({ success: false, error: 'Failed to delete account' });
          }
          console.log('Account deleted successfully');
          res.json({ success: true });
        });
      } else {
        // For Replit Auth, just respond successfully
        console.log('Account deleted successfully (no session)');
        res.json({ success: true });
      }
    } catch (error) {
      console.error('Delete account error:', error);
      res.status(500).json({ success: false, error: 'Failed to delete account' });
    }
  });
  
  // Alternative user route for traditional auth (checks session)
  app.get('/api/auth/user-session', async (req: any, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: 'Unauthorized' });
      }
      
      const user = await storage.getUser(req.session.userId);
      if (!user) {
        return res.status(401).json({ message: 'Unauthorized' });
      }
      
      res.json(userWithoutSecret(user));
    } catch (error) {
      console.error('Get user session error:', error);
      res.status(500).json({ success: false, error: 'Failed to fetch user' });
    }
  });

  // Replit Auth routes
  app.get('/api/auth/user', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      res.json(userWithoutSecret(user));
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  // Authentication is now handled by Replit Auth (/api/login, /api/logout, /api/callback)

  app.get("/api/public/clubs", async (req, res) => {
    try {
      const search = String(req.query.search || "").trim().toLowerCase();
      if (search.length < 2) return res.json({ clubs: [] });
      const clubs = await storage.getClubs();
      res.json({
        clubs: clubs
          .filter((club) => club.name.toLowerCase().includes(search))
          .slice(0, 20)
          .map(({ id, name }) => ({ id, name })),
      });
    } catch (error) {
      console.error("Public club search error:", error);
      res.status(500).json({ success: false, error: "Could not search clubs" });
    }
  });

  app.post("/api/club-manager/applications", async (req: any, res) => {
    const parsed = z.object({
      applicantName: z.string().trim().min(2).max(120),
      email: z.string().email().max(320).optional(),
      password: z.string().min(10).max(128).optional(),
      requestedClubName: z.string().trim().min(2).max(120),
      requestedClubId: z.string().optional(),
      requestNewClub: z.boolean(),
    }).refine((data) => data.requestNewClub ? !data.requestedClubId : Boolean(data.requestedClubId), {
      message: "Choose an existing club or request a new club",
      path: ["requestedClubId"],
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Check the application details and try again" });

    try {
      let userId = getUserIdFromSession(req);
      let user = userId ? await storage.getUser(userId) : undefined;
      if (!user) {
        const { email, password, applicantName } = parsed.data;
        if (!email || !password) {
          return res.status(401).json({ success: false, error: "Sign in or provide account details to apply" });
        }
        if (await storage.getUserByEmail(email)) {
          return res.status(409).json({ success: false, error: "An account already uses this email. Sign in to apply with it." });
        }
        const [firstName, ...lastNameParts] = applicantName.split(/\s+/);
        const created = await storage.upsertUser({
          id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
          email: email.trim().toLowerCase(),
          password: await bcrypt.hash(password, 10),
          firstName,
          lastName: lastNameParts.join(" ") || null,
          roles: [],
          teamIds: [],
        });
        userId = created.id;
        user = created;
        req.session.userId = created.id;
        await sendWelcomeEmailOnce(created.id, getWebsiteOriginFromRequest(req) || undefined).catch((error) => {
          console.error("[welcome-email] Manager application account created but email processing failed:", error);
        });
      }
      if (!userId || !user) return res.status(401).json({ success: false, error: "Sign in to apply" });
      const applicantName = user.firstName
        ? [user.firstName, user.lastName].filter(Boolean).join(" ")
        : user.email;

      if (!parsed.data.requestNewClub) {
        const club = await storage.getClub(parsed.data.requestedClubId!);
        if (!club) return res.status(400).json({ success: false, error: "The selected club no longer exists" });
      }
      const result = await createClubManagerApplication({
        userId,
        applicantName,
        requestedClubName: parsed.data.requestedClubName,
        requestedClubId: parsed.data.requestedClubId || null,
        requestNewClub: parsed.data.requestNewClub,
      });
      if (result.alreadyPending) {
        return res.status(409).json({ success: false, error: "You already have a pending ClubManager application", application: result.application });
      }
      res.status(201).json({ success: true, application: result.application, user: await storage.getUser(userId) });
    } catch (error) {
      console.error("Create ClubManager application error:", error);
      res.status(500).json({ success: false, error: "Could not submit the ClubManager application" });
    }
  });

  app.get("/api/club-manager/applications/mine", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const applications = await getMyClubManagerApplications(userId);
      res.json({ applications });
    } catch (error) {
      console.error("Get own ClubManager applications error:", error);
      res.status(500).json({ success: false, error: "Could not load application status" });
    }
  });

  app.get("/api/admin/club-manager/applications", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    const user = userId ? await storage.getUser(userId) : undefined;
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!user?.roles?.includes("admin")) return res.status(403).json({ success: false, error: "Admin access required" });
    try {
      res.json({ applications: await getPendingClubManagerApplications() });
    } catch (error) {
      console.error("Get ClubManager applications error:", error);
      res.status(500).json({ success: false, error: "Could not load applications" });
    }
  });

  app.post("/api/admin/club-manager/applications/:id/review", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    const user = userId ? await storage.getUser(userId) : undefined;
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!user?.roles?.includes("admin")) return res.status(403).json({ success: false, error: "Admin access required" });
    const parsed = z.object({
      decision: z.enum(["approve", "reject"]),
      targetClubId: z.string().optional(),
      decisionNote: z.string().trim().max(500).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid review decision" });
    try {
      const result = await reviewClubManagerApplication({
        applicationId: req.params.id,
        reviewerId: userId,
        ...parsed.data,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "APPLICATION_NOT_FOUND" ? 404 : code === "APPLICATION_ALREADY_REVIEWED" ? 409 : 400;
      res.status(status).json({ success: false, error: code || "Could not review application" });
    }
  });

  app.post("/api/auth/active-club", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = z.object({ clubId: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Choose a club" });
    const user = await storage.getUser(userId);
    const club = await storage.getClub(parsed.data.clubId);
    if (!user || !club) return res.status(404).json({ success: false, error: "Club not found" });
    const isAdmin = user.roles?.includes("admin") === true;
    const hasMembership = user.clubMemberships?.some((membership) => membership.clubId === club.id);
    if (!isAdmin && !hasMembership) return res.status(403).json({ success: false, error: "You do not belong to this club" });
    const updated = await storage.updateUser(userId, { activeClubId: club.id });
    res.json({ success: true, user: userWithoutSecret(updated) });
  });

  // Session-based role update for username/password users
  app.post("/api/auth/update-roles-session", async (req: any, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }
      
      const userId = req.session.userId;
      const result = await updateClubRoleSelection(userId, req.body?.roles);
      if ("error" in result) return res.status(result.error === "User not found" ? 404 : 400).json({ success: false, error: result.error });
      res.json({ success: true, user: userWithoutSecret(result.user) });
    } catch (error) {
      console.error("Update roles error:", error);
      res.status(500).json({ success: false, error: "Failed to update roles" });
    }
  });

  // Original Google auth route (keep for when Google auth is re-enabled)
  app.post("/api/auth/update-roles", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub; // Get from authenticated user instead of body
      if (!userId) {
        return res.status(400).json({ success: false, error: "Invalid request data" });
      }
      const result = await updateClubRoleSelection(userId, req.body?.roles);
      if ("error" in result) return res.status(result.error === "User not found" ? 404 : 400).json({ success: false, error: result.error });
      res.json({ success: true, user: userWithoutSecret(result.user) });
    } catch (error) {
      console.error("Update roles error:", error);
      res.status(500).json({ success: false, error: "Failed to update roles" });
    }
  });

  // Session-based club association for username/password users
  app.post("/api/auth/associate-club-session", async (req: any, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }
      
      const userId = req.session.userId;
      const { clubCode } = req.body;
      
      if (!userId || !clubCode) {
        return res.status(400).json({ success: false, error: "Invalid request data" });
      }

      const result = await associateUserWithClub(userId, clubCode);
      if ("error" in result) return res.status(result.status).json({ success: false, error: result.error });
      res.json({ success: true, user: userWithoutSecret(result.user), clubName: result.clubName });
    } catch (error) {
      console.error("Associate club error:", error);
      res.status(500).json({ success: false, error: "Failed to associate with club" });
    }
  });

  // Original Google auth route (keep for when Google auth is re-enabled)
  app.post("/api/auth/associate-club", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub; // Get from authenticated user instead of body
      const { clubCode } = req.body;
      
      if (!userId || !clubCode) {
        return res.status(400).json({ success: false, error: "Invalid request data" });
      }

      const result = await associateUserWithClub(userId, clubCode);
      if ("error" in result) return res.status(result.status).json({ success: false, error: result.error });
      res.json({ success: true, user: userWithoutSecret(result.user), clubName: result.clubName });
    } catch (error) {
      console.error("Associate club error:", error);
      res.status(500).json({ success: false, error: "Failed to associate with club" });
    }
  });

  // Admin: list all clubs
  app.get("/api/clubs", async (req: any, res) => {
    try {
      const userId = req.session?.userId || req.user?.claims?.sub;
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const user = await storage.getUser(userId);
      if (!user?.roles?.includes("admin")) {
        return res.status(403).json({ success: false, error: "Forbidden" });
      }
      const allClubs = await storage.getClubs();
      // Compute live counts rather than trusting stale stored counters
      const enriched = await Promise.all(
        allClubs.map(async (club) => {
          const clubTeams = await storage.getTeamsByClubId(club.id);
          const totalPlayers = clubTeams.reduce((sum, t) => sum + (t.playerIds?.length ?? 0), 0);
          return { ...club, totalTeams: clubTeams.length, totalPlayers };
        })
      );
      res.json({ success: true, clubs: enriched });
    } catch (error) {
      console.error("Get clubs error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch clubs" });
    }
  });

  // Admin: create a new club with an auto-generated unique code
  app.post("/api/clubs", async (req: any, res) => {
    try {
      const userId = req.session?.userId || req.user?.claims?.sub;
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const user = await storage.getUser(userId);
      if (!user?.roles?.includes("admin")) {
        return res.status(403).json({ success: false, error: "Forbidden" });
      }
      const { name, established } = req.body;
      if (!name?.trim()) {
        return res.status(400).json({ success: false, error: "Club name is required" });
      }
      const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      let code: string;
      do {
        code = Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
      } while (await storage.getClubByCode(code));

      const clubId = `club_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      const club = await storage.createClub({
        id: clubId,
        name: name.trim(),
        code,
        established: established?.trim() || undefined,
        totalTeams: 0,
        totalPlayers: 0,
      });
      res.json({ success: true, club });
    } catch (error) {
      console.error("Create club error:", error);
      res.status(500).json({ success: false, error: "Failed to create club" });
    }
  });

  app.patch("/api/clubs/:id/platform-commission", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    const user = userId ? await storage.getUser(userId) : undefined;
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!user?.roles?.includes("admin")) return res.status(403).json({ success: false, error: "Admin access required" });
    const parsed = updateClubCommissionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Commission must be between 0% and 100%" });
    try {
      const club = await updateClubPlatformCommission(req.params.id, parsed.data.platformFeeBps);
      if (!club) return res.status(404).json({ success: false, error: "Club not found" });
      res.json({ success: true, club });
    } catch (error) {
      console.error("Update platform commission error:", error);
      res.status(500).json({ success: false, error: "Could not update the platform commission" });
    }
  });

  app.get("/api/clubs/:id", async (req, res) => {
    try {
      const { id } = req.params;
      
      if (!id) {
        return res.status(400).json({ success: false, error: "Club ID required" });
      }

      const club = await storage.getClub(id);
      
      if (!club) {
        return res.status(404).json({ success: false, error: "Club not found" });
      }

      res.json({ success: true, club });
    } catch (error) {
      console.error("Get club error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch club" });
    }
  });

  app.get("/api/clubs/:clubId/calendar", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const events = await listClubCalendarForUser(userId, req.params.clubId);
      res.json({ success: true, events });
    } catch (error) {
      if (error instanceof ClubCalendarError) {
        return res.status(error.statusCode).json({ success: false, error: error.message });
      }
      console.error("Get club calendar error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch club calendar" });
    }
  });

  app.post("/api/clubs/:clubId/events", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const parsed = clubWideEventRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid event details",
        });
      }
      const event = await createClubWideEvent({
        actorUserId: userId,
        clubId: req.params.clubId,
        ...parsed.data,
      });
      res.status(201).json({ success: true, event });
    } catch (error) {
      if (error instanceof ClubCalendarError) {
        return res.status(error.statusCode).json({ success: false, error: error.message });
      }
      console.error("Create club-wide event error:", error);
      res.status(500).json({ success: false, error: "Failed to create club-wide event" });
    }
  });

  app.post("/api/teams", async (req: any, res) => {
    try {
      const { name, ageGroup } = req.body;
      
      if (!name || !ageGroup) {
        return res.status(400).json({ success: false, error: "Missing required fields" });
      }

      // Get authenticated user ID from session (secure)
      let userId = null;
      if (req.session?.userId) {
        userId = req.session.userId;
      } else if (req.user?.claims?.sub) {
        userId = req.user.claims.sub;
      }

      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      // Get user and verify they have coach role and club membership
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ success: false, error: "User not found" });
      }

      if (!user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can create teams" });
      }

      if (!user.clubId) {
        return res.status(403).json({ success: false, error: "You must be associated with a club to create teams" });
      }

      // Generate unique team ID and code
      const teamId = `team_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      const teamCode = `1${Math.random().toString(36).substr(2, 7).toUpperCase()}`;
      
      const newTeam = await storage.createTeam({
        id: teamId,
        name,
        ageGroup,
        code: teamCode,
        clubId: user.clubId, // Use authenticated user's clubId (secure)
        playerIds: [],
        wins: 0,
        draws: 0,
        losses: 0
      });

      // Associate the creating coach with the team
      const updatedTeamIds = [...(user.teamIds || []), teamId];
      await storage.updateUser(userId, { teamIds: updatedTeamIds });

      res.json({ success: true, team: newTeam, teamCode });
    } catch (error) {
      console.error("Create team error:", error);
      res.status(500).json({ success: false, error: "Failed to create team" });
    }
  });

  app.post("/api/teams/:teamId/invitations", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const parsed = z.object({
        email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
        role: z.enum(["parent", "coach"]),
      }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ success: false, error: "Enter a valid email and invitation type" });

      const user = await storage.getUser(userId);
      const team = await storage.getTeamById(req.params.teamId);
      if (!user || !team) return res.status(404).json({ success: false, error: "Team not found" });
      if (!user.roles?.includes("coach") || !user.teamIds?.includes(team.id)) {
        return res.status(403).json({ success: false, error: "Only this team's coaches can send invitations" });
      }
      if (!canSendTeamInvitation(userId)) {
        return res.status(429).json({ success: false, error: "Too many invitations sent. Try again later." });
      }

      const inviterName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
      const invitation = await sendTeamInvitation({
        teamId: team.id,
        teamName: team.name,
        email: parsed.data.email,
        role: parsed.data.role,
        invitedBy: userId,
        inviterName,
        appUrl: getWebsiteOriginFromRequest(req) || undefined,
      });
      res.status(201).json({ success: true, expiresAt: invitation.expiresAt });
    } catch (error) {
      console.error("Send team invitation error:", error);
      res.status(500).json({ success: false, error: error instanceof Error ? error.message : "Failed to send invitation" });
    }
  });

  app.get("/api/trialist-invitations/mine", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const user = await storage.getUser(userId);
      if (!canParentRequestTrialistInvite(user?.roles)) {
        return res.status(403).json({ success: false, error: "Only parents can request a trialist invitation" });
      }
      const [teams, requests] = await Promise.all([
        getEligibleTrialistTeams(userId),
        getMyTrialistRequests(userId),
      ]);
      res.json({ success: true, teams, requests });
    } catch (error) {
      if (isMissingTrialistSchema(error)) {
        return res.status(503).json({ success: false, error: "Trialist invitations need a development database update before they can be used." });
      }
      console.error("Get parent trialist requests failed");
      res.status(500).json({ success: false, error: "Failed to load trialist requests" });
    }
  });

  app.post("/api/teams/:teamId/trialist-invitations", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const teamId = z.string().trim().min(1).max(128).safeParse(req.params.teamId);
      const body = createTrialistRequestSchema.safeParse(req.body);
      if (!teamId.success || !body.success) {
        return res.status(400).json({ success: false, error: "Enter a valid team and family email address" });
      }
      const user = await storage.getUser(userId);
      if (!canParentRequestTrialistInvite(user?.roles)) {
        return res.status(403).json({ success: false, error: "Only parents can request a trialist invitation" });
      }
      if (!canSendTeamInvitation(userId)) {
        return res.status(429).json({ success: false, error: "Too many requests. Try again later." });
      }
      const request = await createTrialistRequest({
        teamId: teamId.data,
        userId,
        email: body.data.email,
      });
      res.status(201).json({ success: true, request });
    } catch (error) {
      if (isMissingTrialistSchema(error)) {
        return res.status(503).json({ success: false, error: "Trialist invitations need a development database update before they can be used." });
      }
      if (error instanceof TrialistRequestError) {
        return res.status(error.statusCode).json({ success: false, error: error.message });
      }
      console.error("Create parent trialist request failed");
      res.status(500).json({ success: false, error: "Failed to submit trialist request" });
    }
  });

  app.get("/api/teams/:teamId/trialist-invitations", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const teamId = z.string().trim().min(1).max(128).safeParse(req.params.teamId);
      if (!teamId.success) return res.status(400).json({ success: false, error: "Invalid team" });
      const user = await storage.getUser(userId);
      if (!canCoachReviewTrialistInvite(user?.roles, user?.teamIds, teamId.data)) {
        return res.status(403).json({ success: false, error: "Only this team's coaches can review trialist requests" });
      }
      const requests = await getTeamTrialistRequests(teamId.data);
      res.json({ success: true, requests });
    } catch (error) {
      if (isMissingTrialistSchema(error)) {
        return res.status(503).json({ success: false, error: "Trialist invitations need a development database update before they can be used." });
      }
      console.error("Get coach trialist requests failed");
      res.status(500).json({ success: false, error: "Failed to load trialist requests" });
    }
  });

  app.post("/api/trialist-invitations/:requestId/review", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const requestId = z.string().uuid().safeParse(req.params.requestId);
      const body = reviewTrialistRequestSchema.safeParse(req.body);
      if (!requestId.success || !body.success) {
        return res.status(400).json({ success: false, error: "Invalid trialist review request" });
      }
      const user = await storage.getUser(userId);
      if (!user?.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can review trialist requests" });
      }
      const request = await getTrialistRequestById(requestId.data);
      if (!request) return res.status(404).json({ success: false, error: "Trialist request not found" });
      if (!canCoachReviewTrialistInvite(user.roles, user.teamIds, request.teamId)) {
        return res.status(403).json({ success: false, error: "Only this team's coaches can review trialist requests" });
      }
      const result = await reviewTrialistRequest({
        requestId: request.id,
        userId,
        decision: body.data.decision,
        appUrl: getWebsiteOriginFromRequest(req) || undefined,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      if (isMissingTrialistSchema(error)) {
        return res.status(503).json({ success: false, error: "Trialist invitations need a development database update before they can be used." });
      }
      if (error instanceof TrialistRequestError) {
        return res.status(error.statusCode).json({ success: false, error: error.message });
      }
      res.status(502).json({
        success: false,
        error: "The invitation email could not be sent. The request is still awaiting coach review.",
      });
    }
  });

  app.get("/api/team-invitations/details", async (req, res) => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ success: false, error: "Invalid invitation link" });
      const result = await getTeamInvitation(token) || await getTrialistInvitation(token);
      if (!result) return res.status(404).json({ success: false, error: "This invitation is invalid, expired, or has already been used" });
      res.json({
        success: true,
        invitation: {
          email: maskEmail(result.invitation.email),
          role: result.invitation.role,
          expiresAt: result.invitation.expiresAt,
          isTrialist: "isTrialist" in result.invitation && result.invitation.isTrialist === true,
          team: { id: result.team.id, name: result.team.name, ageGroup: result.team.ageGroup },
        },
      });
    } catch (error) {
      console.error("Get team invitation error:", error);
      res.status(500).json({ success: false, error: "Failed to load invitation" });
    }
  });

  app.post("/api/team-invitations/accept", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Sign in or register to accept this invitation" });

      const token = typeof req.body?.token === "string" ? req.body.token : "";
      if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ success: false, error: "Invalid invitation link" });
      const regularInvitation = await getTeamInvitation(token);
      const trialistInvitation = regularInvitation ? null : await getTrialistInvitation(token);
      const invitation = regularInvitation || trialistInvitation;
      if (!invitation) return res.status(404).json({ success: false, error: "This invitation is invalid, expired, or has already been used" });

      let dependentName: string | undefined;
      let dependentDateOfBirth: Date | undefined;
      if (invitation.invitation.role === "parent") {
        const parsed = z.object({
          dependentName: z.string().trim().min(2).max(200),
          dependentDateOfBirth: z.coerce.date().refine((date) => date <= new Date(), "Date of birth cannot be in the future"),
        }).safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Enter the dependent's details" });
        dependentName = parsed.data.dependentName;
        dependentDateOfBirth = parsed.data.dependentDateOfBirth;
      }

      const accepted = trialistInvitation
        ? await acceptTrialistInvitation({
            token,
            userId,
            dependentName: dependentName || "",
            dependentDateOfBirth: dependentDateOfBirth || new Date(0),
          })
        : await acceptTeamInvitation({ token, userId, dependentName, dependentDateOfBirth });
      res.json({
        success: true,
        role: accepted.role,
        team: accepted.team,
        player: accepted.player,
        linkedExistingDependent: accepted.linkedExistingDependent,
        isTrialist: Boolean(trialistInvitation),
      });
    } catch (error) {
      console.error("Accept team invitation error:", error);
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Unable to accept invitation" });
    }
  });

  app.get("/api/teams/club/:clubId", async (req: any, res) => {
    try {
      const { clubId } = req.params;
      
      if (!clubId) {
        return res.status(400).json({ success: false, error: "Club ID required" });
      }

      // Get current user from session
      let userId = null;
      if (req.session?.userId) {
        userId = req.session.userId;
      } else if (req.user?.claims?.sub) {
        userId = req.user.claims.sub;
      }

      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      const belongsToClub = Boolean(
        user && (
          user.clubId === clubId ||
          user.activeClubId === clubId ||
          user.clubMemberships?.some((membership) => membership.clubId === clubId)
        ),
      );
      if (!user || !belongsToClub) {
        return res.status(403).json({ success: false, error: "Access denied to this club" });
      }

      let teams: Awaited<ReturnType<typeof storage.getTeamsByClubId>> = [];

      if (user.roles?.includes("admin") || user.roles?.includes("clubManager") || user.clubMemberships?.some((membership) => membership.clubId === clubId && membership.roles.includes("clubManager"))) {
        teams = await storage.getTeamsByClubId(clubId);
      }

      // Role-based team filtering
      if (user.roles?.includes("coach")) {
        // Coaches: only see teams they manage (in their teamIds)
        if (user.teamIds?.length > 0) {
          for (const teamId of user.teamIds) {
            const team = await storage.getTeamById(teamId);
            if (team && team.clubId === clubId) {
              teams.push(team);
            }
          }
        }
      }

      if (user.roles?.includes("parent")) {
        // Parents: see teams their dependents play on
        const players = await storage.getPlayersByParentId(userId);
        const teamIds = Array.from(new Set(players.map(player => player.teamId).filter(Boolean)));
        
        for (const teamId of teamIds) {
          const team = await storage.getTeamById(teamId);
          if (team && team.clubId === clubId && !teams.find(t => t.id === team.id)) {
            teams.push(team);
          }
        }
      }

      const uniqueTeams = teams.filter((team, index, self) => index === self.findIndex((entry) => entry.id === team.id));
      res.json({ success: true, teams: uniqueTeams });
    } catch (error) {
      console.error("Get teams by club error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch teams" });
    }
  });

  app.put("/api/teams/:teamId", async (req, res) => {
    try {
      const { teamId } = req.params;
      const { name, ageGroup } = req.body;
      
      if (!teamId) {
        return res.status(400).json({ success: false, error: "Team ID required" });
      }

      if (!name || !ageGroup) {
        return res.status(400).json({ success: false, error: "Missing required fields" });
      }

      const updatedTeam = await storage.updateTeam(teamId, { name, ageGroup });
      
      if (!updatedTeam) {
        return res.status(404).json({ success: false, error: "Team not found" });
      }

      res.json({ success: true, team: updatedTeam });
    } catch (error) {
      console.error("Update team error:", error);
      res.status(500).json({ success: false, error: "Failed to update team" });
    }
  });

  app.get("/api/teams/user/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      
      if (!userId) {
        return res.status(400).json({ success: false, error: "User ID required" });
      }

      // Get teams through user's dependents (players)
      const players = await storage.getPlayersByParentId(userId);
      const teamIds = Array.from(new Set(players.map(player => player.teamId)));
      const teams = [];
      
      for (const teamId of teamIds) {
        const team = await storage.getTeamById(teamId);
        if (team) teams.push(team);
      }

      res.json({ success: true, teams });
    } catch (error) {
      console.error("Get teams by user error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch teams" });
    }
  });

  app.get("/api/teams/code/:code", async (req, res) => {
    try {
      const { code } = req.params;
      
      if (!code) {
        return res.status(400).json({ success: false, error: "Team code required" });
      }

      const team = await storage.getTeamByCode(code);
      
      if (!team) {
        return res.status(404).json({ success: false, error: "No team found with that code" });
      }

      res.json({ success: true, team });
    } catch (error) {
      console.error("Get team by code error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch team" });
    }
  });

  app.post("/api/teams/join", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const result = await createDependent(userId, {
        name: req.body?.playerName,
        dateOfBirth: req.body?.dateOfBirth,
        teamCode: req.body?.teamCode,
      });
      if (!("player" in result)) {
        return res.status(result.status).json({ success: false, error: result.error, code: "code" in result ? result.code : undefined });
      }
      res.json({ success: true, player: result.player, team: result.team, message: `Successfully joined ${result.team.name}!` });
    } catch (error) {
      if (error instanceof Error && error.message === "DUPLICATE_DEPENDANT") {
        return res.status(409).json({ success: false, code: "DUPLICATE_DEPENDANT", error: "This dependant is already registered with the team. Ask an existing parent or the team coach to link your account instead." });
      }
      console.error("Join team error:", error);
      res.status(500).json({ success: false, error: "Failed to join team" });
    }
  });

  app.post("/api/players", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const result = await createDependent(userId, req.body);
      if (!("player" in result)) {
        return res.status(result.status).json({ success: false, error: result.error, code: "code" in result ? result.code : undefined });
      }
      res.json({ success: true, player: result.player, team: result.team.name, clubId: result.team.clubId });
    } catch (error) {
      if (error instanceof Error && error.message === "DUPLICATE_DEPENDANT") {
        return res.status(409).json({ success: false, code: "DUPLICATE_DEPENDANT", error: "This dependant is already registered with the team. Ask an existing parent or the team coach to link your account instead." });
      }
      console.error("Create player error:", error);
      res.status(500).json({ success: false, error: "Failed to create player" });
    }
  });

  app.put("/api/players/:id", async (req: any, res) => {
    try {
      const { id } = req.params;
      if (!id) {
        return res.status(400).json({ success: false, error: "Player ID required" });
      }

      const existing = await storage.getPlayer(id);
      if (!existing) {
        return res.status(404).json({ success: false, error: "Player not found" });
      }

      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const user = await storage.getUser(userId);
      const canManageAsCoach = Boolean(user?.roles?.includes("coach") && user.teamIds?.includes(existing.teamId));
      const isGuardian = await storage.isPlayerGuardian(id, userId);
      if (!canManageAsCoach && !isGuardian) {
        return res.status(403).json({ success: false, error: "You cannot edit this dependant" });
      }

      const {
        firstName, lastName, dateOfBirth,
        faNumber, streetAddress1, streetAddress2, streetAddress3, streetAddress4,
        townCity, countyRegion, postCode, country,
        consentPhotograph, consentSocialMedia, consentMedical,
        additionalRequirements, declaredLearningDisability, additionalInformation,
        doctorName, doctorPhone, doctorAddress, emergencyContacts,
      } = req.body;

      const updates: any = {};
      if (firstName !== undefined) updates.firstName = firstName;
      if (lastName !== undefined) updates.lastName = lastName;
      if (firstName && lastName) updates.name = `${firstName} ${lastName}`;
      else if (firstName) updates.name = firstName;
      if (dateOfBirth) updates.dateOfBirth = new Date(dateOfBirth);
      if (faNumber !== undefined) updates.faNumber = faNumber;
      if (streetAddress1 !== undefined) updates.streetAddress1 = streetAddress1;
      if (streetAddress2 !== undefined) updates.streetAddress2 = streetAddress2;
      if (streetAddress3 !== undefined) updates.streetAddress3 = streetAddress3;
      if (streetAddress4 !== undefined) updates.streetAddress4 = streetAddress4;
      if (townCity !== undefined) updates.townCity = townCity;
      if (countyRegion !== undefined) updates.countyRegion = countyRegion;
      if (postCode !== undefined) updates.postCode = postCode;
      if (country !== undefined) updates.country = country;
      if (consentPhotograph !== undefined) updates.consentPhotograph = consentPhotograph;
      if (consentSocialMedia !== undefined) updates.consentSocialMedia = consentSocialMedia;
      const team = await storage.getTeam(existing.teamId);
      const clubId = team?.clubId || user?.activeClubId || user?.clubId || "";
      const canWriteMedical = isGuardian || canViewPlayerMedical(user, clubId);
      if (canWriteMedical) {
        if (consentMedical !== undefined) updates.consentMedical = consentMedical;
        if (additionalRequirements !== undefined) updates.additionalRequirements = additionalRequirements;
        if (declaredLearningDisability !== undefined) updates.declaredLearningDisability = declaredLearningDisability;
        if (additionalInformation !== undefined) updates.additionalInformation = additionalInformation;
        if (doctorName !== undefined) updates.doctorName = doctorName;
        if (doctorPhone !== undefined) updates.doctorPhone = doctorPhone;
        if (doctorAddress !== undefined) updates.doctorAddress = doctorAddress;
      }
      if (emergencyContacts !== undefined) updates.emergencyContacts = emergencyContacts;

      const updated = await storage.updatePlayer(id, updates);
      res.json({
        success: true,
        player: updated
          ? minimisePlayerFields(updated as unknown as Record<string, unknown>, membershipRolesForClub(user, clubId), { fullAccess: isGuardian })
          : updated,
      });
    } catch (error) {
      console.error("Update player error:", error);
      res.status(500).json({ success: false, error: "Failed to update player" });
    }
  });

  app.get("/api/players/parent/:parentId", async (req: any, res) => {
    try {
      const { parentId } = req.params;
      
      if (!parentId) {
        return res.status(400).json({ success: false, error: "Parent ID required" });
      }

      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      if (userId !== parentId) return res.status(403).json({ success: false, error: "Access denied" });

      const players = await storage.getPlayersByParentId(parentId);
      res.json({ success: true, players });
    } catch (error) {
      console.error("Get players by parent error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch players" });
    }
  });

  app.get("/api/players/:id/guardians", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const player = await storage.getPlayer(req.params.id);
      if (!player) return res.status(404).json({ success: false, error: "Dependant not found" });
      const user = await storage.getUser(userId);
      const canManageAsCoach = Boolean(user?.roles?.includes("coach") && user.teamIds?.includes(player.teamId));
      if (!canManageAsCoach && !(await storage.isPlayerGuardian(player.id, userId))) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }
      const guardians = await storage.getPlayerGuardians(player.id);
      res.json({
        success: true,
        guardians: guardians.map((guardian) => ({
          id: guardian.id,
          email: guardian.email,
          firstName: guardian.firstName,
          lastName: guardian.lastName,
          primary: guardian.id === player.parentId,
        })),
      });
    } catch (error) {
      console.error("Get guardians error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch parents or guardians" });
    }
  });

  app.post("/api/players/:id/guardians", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const parsed = z.object({ email: z.string().trim().email().max(320) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ success: false, error: "Enter a valid registered parent email" });

      const player = await storage.getPlayer(req.params.id);
      if (!player) return res.status(404).json({ success: false, error: "Dependant not found" });
      const team = await storage.getTeam(player.teamId);
      const actingUser = await storage.getUser(userId);
      const canManageAsCoach = Boolean(actingUser?.roles?.includes("coach") && actingUser.teamIds?.includes(player.teamId));
      if (!canManageAsCoach && !(await storage.isPlayerGuardian(player.id, userId))) {
        return res.status(403).json({ success: false, error: "Only a linked parent or this team's coach can add another parent" });
      }

      const guardian = await storage.getUserByEmail(parsed.data.email.toLowerCase());
      if (!guardian || !guardian.roles?.includes("parent")) {
        return res.status(404).json({ success: false, error: "That email must register a TeamHub parent account before it can be linked" });
      }
      if (guardian.clubId && team && guardian.clubId !== team.clubId) {
        return res.status(400).json({ success: false, error: "That parent belongs to a different club" });
      }
      if (!guardian.clubId && team) await storage.updateUser(guardian.id, { clubId: team.clubId });
      await storage.addPlayerGuardian(player.id, guardian.id);
      res.json({ success: true, guardian: { id: guardian.id, email: guardian.email, firstName: guardian.firstName, lastName: guardian.lastName } });
    } catch (error) {
      console.error("Add guardian error:", error);
      res.status(500).json({ success: false, error: "Failed to link parent or guardian" });
    }
  });

  app.post("/api/players/:id/merge-duplicate", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const parsed = z.object({ duplicatePlayerId: z.string().min(1) }).safeParse(req.body);
      if (!parsed.success || parsed.data.duplicatePlayerId === req.params.id) {
        return res.status(400).json({ success: false, error: "Choose two different dependant records" });
      }
      const [user, primary, duplicate] = await Promise.all([
        storage.getUser(userId),
        storage.getPlayer(req.params.id),
        storage.getPlayer(parsed.data.duplicatePlayerId),
      ]);
      if (!primary || !duplicate) return res.status(404).json({ success: false, error: "Dependant record not found" });
      if (!user?.roles?.includes("coach") || !user.teamIds?.includes(primary.teamId) || primary.teamId !== duplicate.teamId) {
        return res.status(403).json({ success: false, error: "Only this team's coach can merge these records" });
      }
      if (!isSameDependentIdentity(primary, duplicate)) {
        return res.status(400).json({ success: false, error: "Records can only be merged when name, date of birth, and team match" });
      }
      const player = await storage.mergeDuplicatePlayers(primary.id, duplicate.id);
      res.json({ success: true, player });
    } catch (error) {
      if (error instanceof Error && error.message === "DUPLICATE_HAS_FINANCIAL_RECORDS") {
        return res.status(409).json({ success: false, error: "This duplicate has fee records and cannot be merged automatically. Contact a club administrator." });
      }
      console.error("Merge duplicate error:", error);
      res.status(500).json({ success: false, error: "Failed to merge duplicate records" });
    }
  });

  app.get("/api/players/team/:teamId", async (req: any, res) => {
    try {
      const { teamId } = req.params;
      
      if (!teamId) {
        return res.status(400).json({ success: false, error: "Team ID required" });
      }

      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const [user, team] = await Promise.all([
        storage.getUser(userId),
        storage.getTeamById(teamId),
      ]);
      if (!team) return res.status(404).json({ success: false, error: "Team not found" });

      const canViewTeamPlayers = Boolean(
        user && (
          (user.roles?.includes("coach") && user.teamIds?.includes(teamId)) ||
          (user.roles?.includes("admin") && user.clubId === team.clubId) ||
          (isClubWideStaff(user, team.clubId) && actorHasClubPermission(user, team.clubId, "registrations.view"))
        ),
      );
      if (!canViewTeamPlayers) {
        return res.status(403).json({ success: false, error: "Only this team's coaches can view full player records" });
      }

      const players = await storage.getPlayersByTeamId(teamId);
      const trialistPlayerIds = new Set(await getTrialistPlayerIds(teamId));
      const actor = user || await loadActor(userId);
      res.json({
        success: true,
        players: players.map((player) => ({
          ...minimisePlayerFields(player as unknown as Record<string, unknown>, membershipRolesForClub(actor, team.clubId)),
          isTrialist: trialistPlayerIds.has(player.id),
        })),
      });
    } catch (error) {
      console.error("Get players by team error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch players" });
    }
  });

  // Event routes
  app.get("/api/events", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const events = await filterEventsForUser(userId, await storage.getEvents());
      res.json({ success: true, events });
    } catch (error) {
      console.error("Get events error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch events" });
    }
  });

  // Session-based upcoming events for username/password users
  app.get("/api/events/upcoming-session", async (req: any, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const userId = req.session.userId;
      const user = await storage.getUser(userId);
      
      console.log(`[events/upcoming-session] User: ${user?.email}, roles: ${user?.roles}, teamIds: ${JSON.stringify(user?.teamIds)}`);
      
      if (!user) {
        return res.json({ success: true, events: [] });
      }
      
      let allEvents: any[] = [];
      
      // For coaches: get events only from teams they manage (user.teamIds)
      if (user.roles.includes("coach") && user.teamIds.length > 0) {
        console.log(`[events/upcoming-session] Coach branch: fetching events for teams ${JSON.stringify(user.teamIds)}`);
        for (const teamId of user.teamIds) {
          const teamEvents = await storage.getUpcomingEvents(teamId);
          console.log(`[events/upcoming-session] Team ${teamId}: found ${teamEvents.length} events`);
          allEvents.push(...teamEvents);
        }
      }
      
      // For parents: get events from teams where their dependents play
      if (user.roles.includes("parent")) {
        const players = await storage.getPlayersByParentId(user.id);
        const playerTeamIds = players.map((player: any) => player.teamId);
        console.log(`[events/upcoming-session] Parent branch: fetching events for teams ${JSON.stringify(playerTeamIds)}`);
        for (const teamId of playerTeamIds) {
          const teamEvents = await storage.getUpcomingEvents(teamId);
          console.log(`[events/upcoming-session] Team ${teamId}: found ${teamEvents.length} events`);
          allEvents.push(...teamEvents);
        }
      }
      
      // Remove duplicates and sort by date
      const uniqueEvents = allEvents.filter((event, index, self) => 
        index === self.findIndex(e => e.id === event.id)
      );
      
      const clubWideEvents = (await listVisibleEventsForUser(userId)).filter((event) => !event.teamId);
      const mergedEvents = [...uniqueEvents, ...clubWideEvents].filter((event, index, self) =>
        index === self.findIndex((entry) => entry.id === event.id)
      );
      const visibleEvents = await filterEventsForUser(userId, mergedEvents);
      console.log(`[events/upcoming-session] Returning ${visibleEvents.length} events`);
      
      res.json({ success: true, events: visibleEvents });
    } catch (error) {
      console.error("Get upcoming events error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch upcoming events" });
    }
  });

  // Session-based all events (including completed) for username/password users
  app.get("/api/events/all-session", async (req: any, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const userId = req.session.userId;
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.json({ success: true, events: [] });
      }
      
      let allEvents: any[] = [];
      
      // For coaches: get events only from teams they manage (user.teamIds)
      if (user.roles.includes("coach") && user.teamIds.length > 0) {
        for (const teamId of user.teamIds) {
          const teamEvents = await storage.getEventsByTeamId(teamId);
          allEvents.push(...teamEvents);
        }
      }
      
      // For parents: get events from teams where their dependents play
      if (user.roles.includes("parent")) {
        const players = await storage.getPlayersByParentId(user.id);
        const playerTeamIds = players.map((player: any) => player.teamId);
        for (const teamId of playerTeamIds) {
          const teamEvents = await storage.getEventsByTeamId(teamId);
          allEvents.push(...teamEvents);
        }
      }
      
      // Remove duplicates and sort by date (most recent first)
      const uniqueEvents = allEvents.filter((event, index, self) => 
        index === self.findIndex(e => e.id === event.id)
      );
      
      const clubWideEvents = (await listVisibleEventsForUser(userId)).filter((event) => !event.teamId);
      const mergedEvents = [...uniqueEvents, ...clubWideEvents].filter((event, index, self) =>
        index === self.findIndex((entry) => entry.id === event.id)
      );
      mergedEvents.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
      
      const visibleEvents = await filterEventsForUser(userId, mergedEvents);
      res.json({ success: true, events: visibleEvents });
    } catch (error) {
      console.error("Get all events error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch events" });
    }
  });

  // Original Google auth route (keep for when Google auth is re-enabled)
  app.get("/api/events/upcoming", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      
      if (!user || (!user.clubId && user.teamIds.length === 0)) {
        // User has no club or team associations - return empty
        return res.json({ success: true, events: [] });
      }
      
      // Get events for user's teams only
      let allEvents: any[] = [];
      for (const teamId of user.teamIds) {
        const teamEvents = await storage.getUpcomingEvents(teamId);
        allEvents.push(...teamEvents);
      }
      
      // Remove duplicates and sort by date
      const uniqueEvents = allEvents.filter((event, index, self) => 
        index === self.findIndex(e => e.id === event.id)
      );
      
      const clubWideEvents = (await listVisibleEventsForUser(userId)).filter((event) => !event.teamId);
      const mergedEvents = [...uniqueEvents, ...clubWideEvents].filter((event, index, self) =>
        index === self.findIndex((entry) => entry.id === event.id)
      );
      res.json({ success: true, events: await filterEventsForUser(userId, mergedEvents) });
    } catch (error) {
      console.error("Get upcoming events error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch upcoming events" });
    }
  });

  app.get("/api/events/upcoming/:teamId", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const { teamId } = req.params;
      const events = await filterEventsForUser(userId, await storage.getUpcomingEvents(teamId));
      res.json({ success: true, events });
    } catch (error) {
      console.error("Get upcoming events error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch upcoming events" });
    }
  });

  app.get("/api/events/team/:teamId", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const { teamId } = req.params;
      const events = await filterEventsForUser(userId, await storage.getEventsByTeamId(teamId));
      res.json({ success: true, events });
    } catch (error) {
      console.error("Get events by team error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch events" });
    }
  });

  app.get("/api/events/:eventId/roster", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const [event, user] = await Promise.all([
        storage.getEvent(req.params.eventId),
        storage.getUser(userId),
      ]);
      if (!event) return res.status(404).json({ success: false, error: "Event not found" });
      if (!user) return res.status(401).json({ success: false, error: "Unauthorized" });

      if (!event.teamId) {
        return res.status(400).json({ success: false, error: "Club-wide events do not have a team player list" });
      }

      const team = await storage.getTeamById(event.teamId);
      const canViewAsCoach = user.roles?.includes("coach") && user.teamIds?.includes(event.teamId);
      const canViewAsAdmin = user.roles?.includes("admin") && team && user.clubId === team.clubId;
      let canViewAsParent = false;
      if (user.roles?.includes("parent")) {
        const dependents = await storage.getPlayersByParentId(user.id);
        canViewAsParent = dependents.some((player) => player.teamId === event.teamId);
      }

      if (!canViewAsCoach && !canViewAsAdmin && !canViewAsParent) {
        return res.status(403).json({ success: false, error: "You do not have access to this event's player list" });
      }
      if (!(await getVisibleEventForUser(userId, event.id))) {
        return res.status(404).json({ success: false, error: "Event not found" });
      }

      const players = await storage.getPlayersByTeamId(event.teamId);
      const roster = players
        .map((player) => ({ id: player.id, name: player.name }))
        .sort((left, right) => left.name.localeCompare(right.name));
      res.setHeader("Cache-Control", "private, no-store");
      res.json({ success: true, players: roster });
    } catch (error) {
      console.error("Get event roster error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch the event player list" });
    }
  });

  app.get("/api/events/:id", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const { id } = req.params;
      const event = await getVisibleEventForUser(userId, id);
      
      if (!event) {
        return res.status(404).json({ success: false, error: "Event not found" });
      }

      res.json({ success: true, event });
    } catch (error) {
      console.error("Get event error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch event" });
    }
  });

  app.post("/api/events", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can create events" });
      }

      const parsed = createEventRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid event details",
        });
      }

      const { repeatWeeks, ...eventData } = parsed.data;
      if (!user.teamIds?.includes(eventData.teamId)) {
        return res.status(403).json({ success: false, error: "You can only create events for your own team" });
      }

      const team = await storage.getTeam(eventData.teamId);
      if (!team) {
        return res.status(400).json({ success: false, error: "Team not found" });
      }

      const createdAt = new Date();
      const weeklyTimes = buildWeeklyEventTimes(eventData.startTime, eventData.endTime, repeatWeeks);
      const eventsToCreate = weeklyTimes.map(({ startTime, endTime }, weekIndex) => ({
        ...eventData,
        clubId: team.clubId,
        id: `event_${Date.now()}_${weekIndex}_${Math.random().toString(36).slice(2, 11)}`,
        startTime,
        endTime,
        availability: eventData.availability || {},
        attendance: eventData.attendance || {},
        createdAt,
      }));

      const createdEvents = await storage.createEvents(eventsToCreate);
      res.status(201).json({
        success: true,
        event: createdEvents[0],
        events: createdEvents,
        count: createdEvents.length,
      });
    } catch (error) {
      console.error("Create event error:", error);
      res.status(500).json({ success: false, error: "Failed to create event" });
    }
  });

  app.put("/api/events/:id/outcome", async (req: any, res) => {
    try {
      const outcomeSchema = z.discriminatedUnion("status", [
        z.object({ status: z.literal("scheduled") }),
        z.object({ status: z.literal("cancelled") }),
        z.object({
          status: z.literal("forfeit"),
          forfeitedSide: z.enum(["team", "opponent"]),
        }),
      ]);
      const parsed = outcomeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: "Choose a valid match outcome" });
      }

      const userId = req.session?.userId || req.user?.claims?.sub;
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const user = await storage.getUser(userId);
      if (!user?.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can update match outcomes" });
      }

      const { id } = req.params;
      const event = await storage.getEvent(id);
      if (!event) return res.status(404).json({ success: false, error: "Match not found" });
      if (event.type !== "match") {
        return res.status(400).json({ success: false, error: "Only matches can be cancelled or forfeited" });
      }
      if (!event.teamId || !user.teamIds?.includes(event.teamId)) {
        return res.status(403).json({ success: false, error: "You can only update matches for your own team" });
      }

      const savedScore = await storage.getMatchResultByFixtureId(id);
      const legacyScore = event.result && !("status" in event.result);
      if (savedScore || legacyScore) {
        return res.status(409).json({
          success: false,
          error: "A match with a recorded score cannot be changed to a no-score outcome",
        });
      }

      const result = parsed.data.status === "scheduled" ? null : parsed.data;
      const updatedEvent = await storage.updateEvent(id, { result });
      if (!updatedEvent) return res.status(404).json({ success: false, error: "Match not found" });
      res.json({ success: true, event: updatedEvent });
    } catch (error) {
      console.error("Update match outcome error:", error);
      res.status(500).json({ success: false, error: "Failed to update match outcome" });
    }
  });

  app.put("/api/events/:id", async (req: any, res) => {
    try {
      const { id } = req.params;
      const updates = req.body ?? {};

      if (typeof updates !== "object" || "availability" in updates || "attendance" in updates || "result" in updates) {
        return res.status(400).json({
          success: false,
          error: "Use the dedicated event controls to update availability, attendance, or match outcome",
        });
      }
      
      // Get authenticated user ID from session (secure)
      let userId = null;
      if (req.session?.userId) {
        userId = req.session.userId;
      } else if (req.user?.claims?.sub) {
        userId = req.user.claims.sub;
      }

      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const existingEvent = await storage.getEvent(id);
      if (!existingEvent) {
        return res.status(404).json({ success: false, error: "Event not found" });
      }

      if (!existingEvent.teamId) {
        try {
          const updatedEvent = await updateClubWideEvent({
            actorUserId: userId,
            eventId: id,
            updates,
          });
          return res.json({ success: true, event: updatedEvent });
        } catch (error) {
          if (error instanceof ClubCalendarError) {
            return res.status(error.statusCode).json({ success: false, error: error.message });
          }
          throw error;
        }
      }

      const user = await storage.getUser(userId);
      if (!user || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can update events" });
      }
      
      // Check if coach owns this team
      if (!user.teamIds?.includes(existingEvent.teamId)) {
        return res.status(403).json({ success: false, error: "You can only update events for your own team" });
      }
      
      if (updates.startTime) updates.startTime = new Date(updates.startTime);
      if (updates.endTime) updates.endTime = new Date(updates.endTime);
      if (updates.meetBeforeMinutes !== undefined && ![0, 15, 30, 45, 60].includes(updates.meetBeforeMinutes)) {
        return res.status(400).json({ success: false, error: "Invalid meet-before time" });
      }
      
      const updatedEvent = await storage.updateEvent(id, updates);
      
      if (!updatedEvent) {
        return res.status(404).json({ success: false, error: "Event not found" });
      }

      res.json({ success: true, event: updatedEvent });
    } catch (error) {
      console.error("Update event error:", error);
      res.status(500).json({ success: false, error: "Failed to update event" });
    }
  });

  app.put("/api/events/:eventId/availability", async (req: any, res) => {
    try {
      const { eventId } = req.params;
      const { playerId, availability } = req.body;

      if (!playerId || !availability || !["available", "unavailable", "pending"].includes(availability)) {
        return res.status(400).json({ 
          success: false, 
          error: "Player ID and valid availability status required" 
        });
      }

      // Get the event
      const event = await storage.getEvent(eventId);
      if (!event) {
        return res.status(404).json({ success: false, error: "Event not found" });
      }
      if (!event.teamId) {
        return res.status(400).json({ success: false, error: "Club-wide events do not use team availability" });
      }
      if (isUnplayedMatchOutcome(event.result)) {
        return res.status(409).json({ success: false, error: "Availability cannot be changed for a cancelled or forfeited match" });
      }

      const userId = req.session?.userId || req.user?.claims?.sub;
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const [user, player] = await Promise.all([
        storage.getUser(userId),
        storage.getPlayer(playerId),
      ]);
      if (!user || !player || player.teamId !== event.teamId) {
        return res.status(403).json({ success: false, error: "You cannot update this player" });
      }

      const isTeamCoach = user.roles?.includes("coach") && user.teamIds?.includes(event.teamId);
      const isPlayerParent = user.roles?.includes("parent") && await storage.isPlayerGuardian(player.id, user.id);
      if (!isTeamCoach && !isPlayerParent) {
        return res.status(403).json({ success: false, error: "You cannot update this player's availability" });
      }

      if (new Date() >= new Date(event.startTime)) {
        return res.status(400).json({ success: false, error: "Availability can only be changed before the event starts" });
      }

      // Update the availability
      const updatedAvailability = {
        ...event.availability,
        [playerId]: availability
      };

      await storage.updateEvent(eventId, { availability: updatedAvailability });

      res.json({ success: true, message: "Availability updated successfully" });
    } catch (error) {
      console.error("Update availability error:", error);
      res.status(500).json({ success: false, error: "Failed to update availability" });
    }
  });

  app.put("/api/events/:eventId/attendance", async (req: any, res) => {
    try {
      const { eventId } = req.params;
      const { playerId, attendance } = req.body;

      if (!playerId || !["attended", "absent"].includes(attendance)) {
        return res.status(400).json({ success: false, error: "Player ID and valid attendance status required" });
      }

      const userId = req.session?.userId || req.user?.claims?.sub;
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const [event, user, player] = await Promise.all([
        storage.getEvent(eventId),
        storage.getUser(userId),
        storage.getPlayer(playerId),
      ]);
      if (!event) {
        return res.status(404).json({ success: false, error: "Event not found" });
      }
      if (!event.teamId) {
        return res.status(400).json({ success: false, error: "Club-wide events do not use team attendance" });
      }
      if (isUnplayedMatchOutcome(event.result)) {
        return res.status(409).json({ success: false, error: "Attendance cannot be recorded for a cancelled or forfeited match" });
      }
      if (!user || !player || player.teamId !== event.teamId) {
        return res.status(403).json({ success: false, error: "You cannot update this player" });
      }
      if (!user.roles?.includes("coach") || !user.teamIds?.includes(event.teamId)) {
        return res.status(403).json({ success: false, error: "Only this team's coaches can verify attendance" });
      }
      if (getEventParticipationPhase(event.startTime, event.endTime) !== "completed") {
        return res.status(400).json({ success: false, error: "Attendance can only be recorded after the event ends" });
      }

      const updatedAttendance = {
        ...(event.attendance || {}),
        [playerId]: attendance,
      };
      await storage.updateEvent(eventId, { attendance: updatedAttendance });
      res.json({ success: true, message: "Attendance updated successfully" });
    } catch (error) {
      console.error("Update attendance error:", error);
      res.status(500).json({ success: false, error: "Failed to update attendance" });
    }
  });

  app.delete("/api/events/:id", async (req: any, res) => {
    try {
      const { id } = req.params;
      
      // Get authenticated user ID from session (secure)
      let userId = null;
      if (req.session?.userId) {
        userId = req.session.userId;
      } else if (req.user?.claims?.sub) {
        userId = req.user.claims.sub;
      }

      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const existingEvent = await storage.getEvent(id);
      if (!existingEvent) {
        return res.status(404).json({ success: false, error: "Event not found" });
      }

      if (!existingEvent.teamId) {
        try {
          await deleteClubWideEvent({ actorUserId: userId, eventId: id });
          return res.json({ success: true, message: "Event deleted successfully" });
        } catch (error) {
          if (error instanceof ClubCalendarError) {
            return res.status(error.statusCode).json({ success: false, error: error.message });
          }
          throw error;
        }
      }

      const user = await storage.getUser(userId);
      if (!user || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can delete events" });
      }
      
      // Check if coach owns this team
      if (!user.teamIds?.includes(existingEvent.teamId)) {
        return res.status(403).json({ success: false, error: "You can only delete events for your own team" });
      }
      
      const deleted = await storage.deleteEvent(id);
      
      if (!deleted) {
        return res.status(404).json({ success: false, error: "Event not found" });
      }

      res.json({ success: true, message: "Event deleted successfully" });
    } catch (error) {
      console.error("Delete event error:", error);
      res.status(500).json({ success: false, error: "Failed to delete event" });
    }
  });

  // Match results routes
  // Session-based match results for username/password users
  app.get("/api/match-results-session", async (req: any, res) => {
    try {
      // Disable caching and ETags to ensure fresh data with enriched fields
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.removeHeader('ETag');
      
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const userId = req.session.userId;
      const user = await storage.getUser(userId);
      
      if (!user || (!user.clubId && user.teamIds.length === 0)) {
        // User has no club or team associations - return empty
        return res.json({ success: true, matchResults: [] });
      }
      
      // Get match results based on user role and associations
      let allResults: any[] = [];
      
      if (user.roles.includes("coach") && user.clubId) {
        // For coaches with club association, get results for all club teams
        const clubTeams = await storage.getTeamsByClubId(user.clubId);
        for (const team of clubTeams) {
          const teamResults = await storage.getMatchResultsByTeamId(team.id);
          allResults.push(...teamResults);
        }
      } else if (user.roles.includes("parent")) {
        // For parents, get results for teams where their players are members
        const players = await storage.getPlayersByParentId(user.id);
        const playerTeamIds = players.map(player => player.teamId);
        for (const teamId of playerTeamIds) {
          const teamResults = await storage.getMatchResultsByTeamId(teamId);
          allResults.push(...teamResults);
        }
      } else {
        // Get results for user's specific teams only
        for (const teamId of user.teamIds) {
          const teamResults = await storage.getMatchResultsByTeamId(teamId);
          allResults.push(...teamResults);
        }
      }
      
      // Remove duplicates
      const uniqueResults = allResults.filter((result, index, self) => 
        index === self.findIndex(r => r.id === result.id)
      );
      
      // Enrich results with fixture data (opponent, startTime) and score
      const enrichedResults = await Promise.all(
        uniqueResults.map(async (result) => {
          const fixture = await storage.getEvent(result.fixtureId);
          
          // Calculate score from team's perspective
          let score = '';
          if (result.isHomeFixture) {
            score = `${result.homeTeamGoals}-${result.awayTeamGoals}`;
          } else {
            score = `${result.awayTeamGoals}-${result.homeTeamGoals}`;
          }
          
          return {
            ...result,
            opponent: fixture?.opponent || 'Unknown Opponent',
            startTime: fixture?.startTime ?? result.startTime,
            score
          };
        })
      );
      
      res.json({ 
        success: true, 
        matchResults: await filterMatchResultsForUser(userId, enrichedResults),
        _timestamp: Date.now() // Force fresh response
      });
    } catch (error) {
      console.error("Get match results error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch match results" });
    }
  });

  // Original Google auth route (keep for when Google auth is re-enabled)
  app.get("/api/match-results", isAuthenticated, async (req: any, res) => {
    try {
      // Disable caching to ensure fresh data with enriched fields
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      
      if (!user || (!user.clubId && user.teamIds.length === 0)) {
        // User has no club or team associations - return empty
        return res.json({ success: true, matchResults: [] });
      }
      
      // Get match results for user's teams only
      let allResults: any[] = [];
      for (const teamId of user.teamIds) {
        const teamResults = await storage.getMatchResultsByTeamId(teamId);
        allResults.push(...teamResults);
      }
      
      // Remove duplicates
      const uniqueResults = allResults.filter((result, index, self) => 
        index === self.findIndex(r => r.id === result.id)
      );
      
      // Enrich results with fixture data (opponent, startTime) and score
      const enrichedResults = await Promise.all(
        uniqueResults.map(async (result) => {
          const fixture = await storage.getEvent(result.fixtureId);
          
          // Calculate score from team's perspective
          let score = '';
          if (result.isHomeFixture) {
            score = `${result.homeTeamGoals}-${result.awayTeamGoals}`;
          } else {
            score = `${result.awayTeamGoals}-${result.homeTeamGoals}`;
          }
          
          return {
            ...result,
            opponent: fixture?.opponent || 'Unknown Opponent',
            startTime: fixture?.startTime ?? result.startTime,
            score
          };
        })
      );
      
      res.json({ 
        success: true, 
        matchResults: await filterMatchResultsForUser(userId, enrichedResults),
        _timestamp: Date.now() // Force fresh response
      });
    } catch (error) {
      console.error("Get match results error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch match results" });
    }
  });

  app.get("/api/match-results/team/:teamId", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const { teamId } = req.params;
      const matchResults = await filterMatchResultsForUser(userId, await storage.getMatchResultsByTeamId(teamId));
      res.json({ success: true, matchResults });
    } catch (error) {
      console.error("Get match results by team error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch match results" });
    }
  });

  app.get("/api/match-results/fixture/:fixtureId", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const { fixtureId } = req.params;
      const matchResult = await storage.getMatchResultByFixtureId(fixtureId);
      
      if (!matchResult) {
        return res.status(404).json({ success: false, error: "Match result not found" });
      }
      const visible = await filterMatchResultsForUser(userId, [matchResult]);
      if (visible.length === 0) {
        return res.status(404).json({ success: false, error: "Match result not found" });
      }
      
      res.json({ success: true, matchResult });
    } catch (error) {
      console.error("Get match result by fixture error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch match result" });
    }
  });

  app.post("/api/match-results", async (req: any, res) => {
    try {
      // Get authenticated user ID from session (secure)
      let userId = null;
      if (req.session?.userId) {
        userId = req.session.userId;
      } else if (req.user?.claims?.sub) {
        userId = req.user.claims.sub;
      }

      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can update match results" });
      }
      
      // Define request schema for validation
      const matchResultRequestSchema = z.object({
        fixtureId: z.string().min(1, "Fixture ID is required"),
        teamId: z.string().min(1, "Team ID is required"),
        homeTeamGoals: z.number().min(0, "Home team goals must be 0 or more").max(50, "Home team goals must be 50 or less"),
        awayTeamGoals: z.number().min(0, "Away team goals must be 0 or more").max(50, "Away team goals must be 50 or less"),
        playerStats: z.record(z.object({
          goals: z.number().min(0, "Goals must be 0 or more").max(50, "Goals must be 50 or less"),
          assists: z.number().min(0, "Assists must be 0 or more").max(50, "Assists must be 50 or less")
        }))
      });

      const { fixtureId, teamId, homeTeamGoals, awayTeamGoals, playerStats } = matchResultRequestSchema.parse(req.body);

      // Get the fixture to determine isHomeFixture and compute result
      const fixture = await storage.getEvent(fixtureId);
      if (!fixture) {
        return res.status(404).json({ success: false, error: "Fixture not found" });
      }
      if (isUnplayedMatchOutcome(fixture.result)) {
        return res.status(409).json({ success: false, error: "A cancelled or forfeited match cannot have a score recorded" });
      }
      
      // Check if coach owns this team
      if (!user.teamIds?.includes(fixture.teamId)) {
        return res.status(403).json({ success: false, error: "You can only update match results for your own team" });
      }
      
      // Verify teamId matches fixture teamId
      if (teamId !== fixture.teamId) {
        return res.status(400).json({ success: false, error: "Team ID must match the fixture's team" });
      }

      const isHomeFixture = fixture.homeAway === "home";
      
      // Compute result based on home/away status
      let result: string;
      if (isHomeFixture) {
        if (homeTeamGoals > awayTeamGoals) result = "win";
        else if (homeTeamGoals < awayTeamGoals) result = "lose";
        else result = "draw";
      } else {
        if (awayTeamGoals > homeTeamGoals) result = "win";
        else if (awayTeamGoals < homeTeamGoals) result = "lose";
        else result = "draw";
      }

      // Filter playerStats to only include players with goals > 0 or assists > 0
      const filteredPlayerStats: Record<string, { goals: number; assists: number }> = {};
      for (const [playerId, stats] of Object.entries(playerStats as Record<string, { goals: number; assists: number }>)) {
        if (stats.goals > 0 || stats.assists > 0) {
          filteredPlayerStats[playerId] = { goals: stats.goals, assists: stats.assists };
        }
      }

      // Validate that sum of player goals doesn't exceed team goals
      const teamGoals = isHomeFixture ? homeTeamGoals : awayTeamGoals;
      const totalPlayerGoals = Object.values(filteredPlayerStats).reduce((sum, stats) => sum + stats.goals, 0);
      
      if (totalPlayerGoals > teamGoals) {
        return res.status(400).json({ 
          success: false, 
          error: "Player goals exceed team total goals" 
        });
      }

      // Upsert the match result
      const matchResult = await storage.upsertMatchResult(fixtureId, teamId, {
        homeTeamGoals,
        awayTeamGoals,
        isHomeFixture,
        result,
        playerStats: filteredPlayerStats
      });

      // Update team statistics from all match results for this team
      await storage.updateTeamStatsFromResults(teamId);

      res.json({ success: true, matchResult });
    } catch (error) {
      console.error("Create/update match result error:", error);
      res.status(500).json({ success: false, error: "Failed to save match result" });
    }
  });

  app.put("/api/match-results/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      
      const updatedMatchResult = await storage.updateMatchResult(id, updates);
      
      if (!updatedMatchResult) {
        return res.status(404).json({ success: false, error: "Match result not found" });
      }

      res.json({ success: true, matchResult: updatedMatchResult });
    } catch (error) {
      console.error("Update match result error:", error);
      res.status(500).json({ success: false, error: "Failed to update match result" });
    }
  });

  app.delete("/api/match-results/:id", async (req, res) => {
    try {
      const { id } = req.params;
      
      const deleted = await storage.deleteMatchResult(id);
      
      if (!deleted) {
        return res.status(404).json({ success: false, error: "Match result not found" });
      }

      res.json({ success: true, message: "Match result deleted successfully" });
    } catch (error) {
      console.error("Delete match result error:", error);
      res.status(500).json({ success: false, error: "Failed to delete match result" });
    }
  });


  // Post routes
  // Session-based posts for username/password users
  app.get("/api/posts-session", async (req: any, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const userId = req.session.userId;
      const user = await storage.getUser(userId);
      
      if (!user || (!user.clubId && user.teamIds.length === 0)) {
        // User has no club or team associations - return empty
        return res.json({ success: true, posts: [] });
      }
      
      let allPosts: any[] = [];
      
      // Get club-wide posts (posts without specific team) if user has club association
      if (user.clubId) {
        const clubPosts = await storage.getPostsByClubId(user.clubId);
        // Only include club-wide posts (no specific teamId)
        const clubWidePosts = clubPosts.filter(post => !post.teamId);
        allPosts.push(...clubWidePosts);
      }
      
      // Role-based team post filtering
      let relevantTeamIds = [];

      if (user.roles.includes("coach")) {
        // Coaches: only see posts from teams they manage (in their teamIds)
        relevantTeamIds.push(...(user.teamIds || []));
      }

      if (user.roles.includes("parent")) {
        // Parents: see posts from teams their dependents play on
        const players = await storage.getPlayersByParentId(userId);
        const parentTeamIds = players.map(player => player.teamId).filter(Boolean);
        relevantTeamIds.push(...parentTeamIds);
      }

      // Remove duplicates
      relevantTeamIds = Array.from(new Set(relevantTeamIds));

      // Get posts from relevant teams only
      for (const teamId of relevantTeamIds) {
        const teamPosts = await storage.getPostsByTeamId(teamId);
        allPosts.push(...teamPosts);
      }
      
      // Remove duplicates and sort by creation date
      const uniquePosts = allPosts.filter((post, index, self) => 
        index === self.findIndex(p => p.id === post.id)
      );
      
      console.log(`[posts-session] User ${user.email} (roles: ${user.roles}, teams: ${user.teamIds?.length || 0}) - returning ${uniquePosts.length} posts`);
      console.log(`[posts-session] Post details:`, uniquePosts.map(p => ({ id: p.id, title: p.title, teamId: p.teamId, clubId: p.clubId })));
      
      res.json({ success: true, posts: uniquePosts });
    } catch (error) {
      console.error("Get posts error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch posts" });
    }
  });

  // Original Google auth route (keep for when Google auth is re-enabled)
  app.get("/api/posts", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      
      if (!user || (!user.clubId && user.teamIds.length === 0)) {
        // User has no club or team associations - return empty
        return res.json({ success: true, posts: [] });
      }
      
      let allPosts: any[] = [];
      
      // Get club-wide posts (posts without specific team) if user has club association
      if (user.clubId) {
        const clubPosts = await storage.getPostsByClubId(user.clubId);
        // Only include club-wide posts (no specific teamId)
        const clubWidePosts = clubPosts.filter(post => !post.teamId);
        allPosts.push(...clubWidePosts);
      }
      
      // Get team posts for user's teams
      for (const teamId of user.teamIds) {
        const teamPosts = await storage.getPostsByTeamId(teamId);
        allPosts.push(...teamPosts);
      }
      
      // Remove duplicates and sort by creation date
      const uniquePosts = allPosts.filter((post, index, self) => 
        index === self.findIndex(p => p.id === post.id)
      );
      
      res.json({ success: true, posts: uniquePosts });
    } catch (error) {
      console.error("Get posts error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch posts" });
    }
  });

  app.get("/api/posts/team/:teamId", async (req, res) => {
    try {
      const { teamId } = req.params;
      const posts = await storage.getPostsByTeamId(teamId);
      res.json({ success: true, posts });
    } catch (error) {
      console.error("Get posts by team error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch posts" });
    }
  });

  app.get("/api/posts/club/:clubId", async (req, res) => {
    try {
      const { clubId } = req.params;
      const posts = await storage.getPostsByClubId(clubId);
      res.json({ success: true, posts });
    } catch (error) {
      console.error("Get posts by club error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch posts" });
    }
  });

  app.post("/api/posts", async (req: any, res) => {
    try {
      const { type, title, content, scope, teamId: requestedTeamId } = req.body;
      
      if (!type || !title || !content || !scope) {
        return res.status(400).json({ success: false, error: "Missing required fields" });
      }

      // Get authenticated user ID from session (secure)
      let userId = null;
      if (req.session?.userId) {
        userId = req.session.userId;
      } else if (req.user?.claims?.sub) {
        userId = req.user.claims.sub;
      }

      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      // Get user and verify permissions
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ success: false, error: "User not found" });
      }

      if (!user.clubId) {
        return res.status(403).json({ success: false, error: "You must be associated with a club to create posts" });
      }

      // Generate unique post ID
      const postId = `post_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      // Determine post assignment based on scope and user permissions
      let teamId = undefined;
      let clubId = undefined;

      if (scope === "team") {
        // For team posts, user must be a coach and have teams
        if (!user.roles?.includes("coach")) {
          return res.status(403).json({ success: false, error: "Only coaches can create team posts" });
        }
        
        if (!user.teamIds || user.teamIds.length === 0) {
          return res.status(403).json({ success: false, error: "You must manage a team to create team posts" });
        }
        
        // Validate that teamId is provided
        if (!requestedTeamId) {
          return res.status(400).json({ success: false, error: "Team ID is required for team posts" });
        }
        
        // Validate that user manages the requested team
        if (!user.teamIds.includes(requestedTeamId)) {
          return res.status(403).json({ success: false, error: "You do not have permission to post to this team" });
        }
        
        // Use the provided teamId
        teamId = requestedTeamId;
      } else if (scope === "club") {
        // For club posts, assign to user's club
        clubId = user.clubId;
      } else {
        return res.status(400).json({ success: false, error: "Invalid post scope" });
      }

      const newPost = await storage.createPost({
        id: postId,
        type,
        title,
        content,
        authorId: userId,
        authorName: user.firstName && user.lastName ? `${user.firstName} ${user.lastName}` : user.email?.split('@')[0] || 'Unknown',
        authorRole: user.roles?.includes("coach") ? "Team Manager" : "Club Administrator",
        teamId,
        clubId
      });

      res.json({ success: true, post: newPost });
    } catch (error) {
      console.error("Create post error:", error);
      res.status(500).json({ success: false, error: "Failed to create post" });
    }
  });

  app.put("/api/posts/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const updateData = req.body;
      
      const updatedPost = await storage.updatePost(id, updateData);
      
      if (!updatedPost) {
        return res.status(404).json({ success: false, error: "Post not found" });
      }

      res.json({ success: true, post: updatedPost });
    } catch (error) {
      console.error("Update post error:", error);
      res.status(500).json({ success: false, error: "Failed to update post" });
    }
  });

  app.delete("/api/posts/:id", async (req, res) => {
    try {
      const { id } = req.params;
      
      const deleted = await storage.deletePost(id);
      
      if (!deleted) {
        return res.status(404).json({ success: false, error: "Post not found" });
      }

      res.json({ success: true, message: "Post deleted successfully" });
    } catch (error) {
      console.error("Delete post error:", error);
      res.status(500).json({ success: false, error: "Failed to delete post" });
    }
  });

  // Award routes
  app.get("/api/awards", async (req, res) => {
    try {
      const awards = await storage.getAwards();
      res.json({ success: true, awards });
    } catch (error) {
      console.error("Get awards error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch awards" });
    }
  });

  app.get("/api/awards/team/:teamId", async (req, res) => {
    try {
      const { teamId } = req.params;
      const awards = await storage.getAwardsByTeamId(teamId);
      res.json({ success: true, awards });
    } catch (error) {
      console.error("Get awards by team error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch awards" });
    }
  });

  app.post("/api/awards", async (req, res) => {
    try {
      const awardData = req.body;

      // Generate unique award ID
      const awardId = `award_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

      const newAward = await storage.createAward({
        ...awardData,
        id: awardId,
        createdAt: new Date()
      });

      res.json({ success: true, award: newAward });
    } catch (error) {
      console.error("Create award error:", error);
      res.status(500).json({ success: false, error: "Failed to create award" });
    }
  });

  // ============================================
  // Fee Management Routes (Club Managers Only)
  // ============================================

  // Helper to check if user is a coach/manager
  const isCoach = async (userId: string): Promise<boolean> => {
    const user = await storage.getUser(userId);
    return user?.roles?.includes("coach") || false;
  };

  // GET /api/fees - List all fees for the user's club
  app.get("/api/fees", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.clubId) {
        return res.status(400).json({ success: false, error: "User not associated with a club" });
      }

      if (!user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can manage fees" });
      }

      const fees = await storage.getFeesByClubId(user.clubId);
      res.json({ success: true, fees });
    } catch (error) {
      console.error("Get fees error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch fees" });
    }
  });

  // POST /api/fees - Create a new fee
  app.post("/api/fees", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.clubId) {
        return res.status(400).json({ success: false, error: "User not associated with a club" });
      }

      if (!user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Only coaches can create fees" });
      }

      // Validate request body
      const validatedData = createFeeSchema.parse({
        ...req.body,
        dueDate: new Date(req.body.dueDate),
      });

      // Generate fee ID
      const feeId = `fee_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

      const newFee = await storage.createFee({
        id: feeId,
        clubId: user.clubId,
        name: validatedData.name,
        description: validatedData.description || null,
        amount: validatedData.amount,
        currency: "gbp",
        dueDate: validatedData.dueDate,
        category: validatedData.category,
        isRecurring: validatedData.isRecurring || false,
        createdBy: userId,
      });

      res.json({ success: true, fee: newFee });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ success: false, error: error.errors });
      }
      console.error("Create fee error:", error);
      res.status(500).json({ success: false, error: "Failed to create fee" });
    }
  });

  // PUT /api/fees/:id - Update a fee
  app.put("/api/fees/:id", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const { id } = req.params;
      const fee = await storage.getFee(id);

      if (!fee) {
        return res.status(404).json({ success: false, error: "Fee not found" });
      }

      // Verify user has access
      const user = await storage.getUser(userId);
      if (!user || user.clubId !== fee.clubId || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      const updates: any = {};
      if (req.body.name) updates.name = req.body.name;
      if (req.body.description !== undefined) updates.description = req.body.description;
      if (req.body.amount) updates.amount = req.body.amount;
      if (req.body.dueDate) updates.dueDate = new Date(req.body.dueDate);
      if (req.body.category) updates.category = req.body.category;

      const updatedFee = await storage.updateFee(id, updates);
      res.json({ success: true, fee: updatedFee });
    } catch (error) {
      console.error("Update fee error:", error);
      res.status(500).json({ success: false, error: "Failed to update fee" });
    }
  });

  // DELETE /api/fees/:id - Delete a fee (only if no payments made)
  app.delete("/api/fees/:id", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const { id } = req.params;
      const fee = await storage.getFee(id);

      if (!fee) {
        return res.status(404).json({ success: false, error: "Fee not found" });
      }

      // Verify user has access
      const user = await storage.getUser(userId);
      if (!user || user.clubId !== fee.clubId || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      // Check if any payments have been made
      const assignments = await storage.getFeeAssignmentsByFeeId(id);
      const hasPaidAssignments = assignments.some(a => a.status === "paid" || a.amountPaid > 0);

      if (hasPaidAssignments) {
        return res.status(400).json({ 
          success: false, 
          error: "Cannot delete fee with existing payments. Cancel assignments instead." 
        });
      }

      await storage.deleteFee(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Delete fee error:", error);
      res.status(500).json({ success: false, error: "Failed to delete fee" });
    }
  });

  // POST /api/fees/:id/assign - Assign fee to teams/players
  app.post("/api/fees/:id/assign", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const { id: feeId } = req.params;
      const { teamIds, playerIds } = req.body;

      const fee = await storage.getFee(feeId);
      if (!fee) {
        return res.status(404).json({ success: false, error: "Fee not found" });
      }

      // Verify user has access
      const user = await storage.getUser(userId);
      if (!user || user.clubId !== fee.clubId || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      const assignments: any[] = [];

      // If teamIds provided, get all players from those teams
      if (teamIds && teamIds.length > 0) {
        for (const teamId of teamIds) {
          const players = await storage.getPlayersByTeamId(teamId);
          for (const player of players) {
            // Check if assignment already exists
            const existingAssignments = await storage.getFeeAssignmentsByFeeId(feeId);
            const alreadyAssigned = existingAssignments.some(a => a.playerId === player.id);

            if (!alreadyAssigned) {
              const assignmentId = `fa_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
              assignments.push({
                id: assignmentId,
                feeId,
                playerId: player.id,
                teamId,
                status: "pending",
                amountDue: fee.amount,
                amountPaid: 0,
              });
            }
          }
        }
      }

      // If playerIds provided, assign to specific players
      if (playerIds && playerIds.length > 0) {
        for (const playerId of playerIds) {
          const player = await storage.getPlayer(playerId);
          if (player) {
            // Check if assignment already exists
            const existingAssignments = await storage.getFeeAssignmentsByFeeId(feeId);
            const alreadyAssigned = existingAssignments.some(a => a.playerId === playerId);

            if (!alreadyAssigned) {
              const assignmentId = `fa_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
              assignments.push({
                id: assignmentId,
                feeId,
                playerId,
                teamId: player.teamId,
                status: "pending",
                amountDue: fee.amount,
                amountPaid: 0,
              });
            }
          }
        }
      }

      // Create all assignments
      const createdAssignments = await storage.createFeeAssignments(assignments);

      res.json({ 
        success: true, 
        assignmentsCreated: createdAssignments.length,
        assignments: createdAssignments 
      });
    } catch (error) {
      console.error("Assign fee error:", error);
      res.status(500).json({ success: false, error: "Failed to assign fee" });
    }
  });

  // GET /api/fees/:id/assignments - Get all assignments for a fee
  app.get("/api/fees/:id/assignments", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const { id: feeId } = req.params;

      const fee = await storage.getFee(feeId);
      if (!fee) {
        return res.status(404).json({ success: false, error: "Fee not found" });
      }

      // Verify user has access
      const user = await storage.getUser(userId);
      if (!user || user.clubId !== fee.clubId || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      const assignments = await storage.getFeeAssignmentsByFeeId(feeId);

      // Enrich with player and team info
      const enrichedAssignments = await Promise.all(
        assignments.map(async (assignment) => {
          const player = await storage.getPlayer(assignment.playerId);
          const team = await storage.getTeam(assignment.teamId);
          return {
            ...assignment,
            playerName: player?.name || "Unknown",
            teamName: team?.name || "Unknown",
          };
        })
      );

      res.json({ success: true, assignments: enrichedAssignments });
    } catch (error) {
      console.error("Get fee assignments error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch assignments" });
    }
  });

  // ============================================
  // Stripe payment and Connect routes
  // ============================================

  app.get("/api/payments/config", async (_req, res) => {
    res.json(await getStripePublicConfig());
  });

  app.post("/api/payments/intent", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = z.object({
      assignmentKind: z.enum(["player", "member"]),
      assignmentId: z.string().min(1),
      saveForLater: z.boolean().default(false),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid payment request" });
    try {
      const intent = await createStripePaymentIntentForFee({
        userId,
        assignmentKind: parsed.data.assignmentKind,
        assignmentId: parsed.data.assignmentId,
        saveForLater: parsed.data.saveForLater,
      });
      res.json({ success: true, ...intent });
    } catch (error) {
      const code = error instanceof Error ? error.message : "STRIPE_PAYMENT_FAILED";
      console.error("Create Stripe PaymentIntent failed:", code);
      res.status(paymentErrorStatus(error)).json({
        success: false,
        error: code === "FEE_ALREADY_PAID"
          ? "This fee has already been paid."
          : code === "NO_AMOUNT_DUE"
            ? "There is no amount due for this fee."
            : code === "CLUB_PAYOUTS_NOT_CONFIGURED"
          ? "This club has not finished setting up payouts."
          : code === "CLUB_PAYOUTS_NOT_READY"
            ? "This club’s Stripe payout setup is still being verified."
            : code === "CLUB_STRIPE_ACCOUNT_REONBOARDING_REQUIRED"
              ? "This club needs to finish its updated Stripe setup before it can accept payments."
            : code === "PAYMENT_ALREADY_IN_PROGRESS"
              ? "A payment is already in progress for this fee."
              : code.startsWith("FEE_")
                ? "This fee cannot be paid with the current account."
                : "Stripe checkout is not ready. Please try again later.",
      });
    }
  });

  app.post("/api/payments/confirm-intent", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = z.object({
      paymentId: z.string().min(1),
      paymentIntentId: z.string().min(1),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid payment confirmation" });
    try {
      const payment = await confirmStripePaymentIntent({ ...parsed.data, userId });
      res.json({ success: true, payment });
    } catch (error) {
      const code = error instanceof Error ? error.message : "PAYMENT_CONFIRMATION_FAILED";
      res.status(paymentErrorStatus(error)).json({
        success: false,
        error: code === "PAYMENT_NOT_SUCCEEDED"
          ? "The payment has not completed yet."
          : "Could not confirm this payment.",
      });
    }
  });

  app.post("/api/payments/confirm-checkout", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = z.object({ sessionId: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid payment confirmation" });
    try {
      const payment = await confirmStripeCheckoutSession({ ...parsed.data, userId });
      res.json({ success: true, payment });
    } catch (error) {
      const code = error instanceof Error ? error.message : "PAYMENT_CONFIRMATION_FAILED";
      res.status(paymentErrorStatus(error)).json({
        success: false,
        error: code === "PAYMENT_NOT_SUCCEEDED"
          ? "The payment has not completed yet."
          : "Could not confirm this payment.",
      });
    }
  });

  app.get("/api/club-manager/fees/:clubId/payment-account", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!await canManageClub(userId, req.params.clubId)) {
      return res.status(403).json({ success: false, error: "Club access denied" });
    }
    try {
      const account = await getClubStripeAccountStatus(req.params.clubId);
      res.json({ success: true, account });
    } catch (error) {
      const code = error instanceof Error ? error.message : "STRIPE_ACCOUNT_STATUS_FAILED";
      res.status(paymentErrorStatus(error)).json({
        success: false,
        error: code === "STRIPE_PAYMENTS_DISABLED"
          ? "Stripe payouts are not enabled in this environment."
          : "Could not load Stripe payout setup.",
      });
    }
  });

  app.post("/api/club-manager/fees/:clubId/payment-account/onboarding", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!await canManageClub(userId, req.params.clubId)) {
      return res.status(403).json({ success: false, error: "Club access denied" });
    }
    try {
      const user = await storage.getUser(userId);
      if (!user?.email) return res.status(400).json({ success: false, error: "Manager email is required" });
      const baseUrl = getAppBaseUrl(req);
      const clubId = encodeURIComponent(req.params.clubId);
      const link = await createClubStripeOnboardingLink({
        clubId: req.params.clubId,
        managerEmail: user.email,
        returnUrl: `${baseUrl}/fees?connect=return&club=${clubId}`,
        refreshUrl: `${baseUrl}/fees?connect=refresh&club=${clubId}`,
      });
      res.json({ success: true, ...link });
    } catch (error) {
      const code = error instanceof Error ? error.message : "STRIPE_ONBOARDING_FAILED";
      const details = error && typeof error === "object"
        ? error as Record<string, unknown>
        : {};
      const safeString = (value: unknown) => typeof value === "string" && value.length <= 200
        ? value
        : undefined;
      console.error("[stripe-connect] Payout onboarding failed", {
        code: /^[A-Z0-9_]+$/.test(code) ? code : undefined,
        type: safeString(details.type),
        stripeCode: safeString(details.code),
        statusCode: typeof details.statusCode === "number" ? details.statusCode : undefined,
        parameter: safeString(details.param),
        requestId: safeString(details.requestId),
      });
      res.status(paymentErrorStatus(error)).json({
        success: false,
        error: code === "STRIPE_PAYMENTS_DISABLED"
          ? "Stripe payouts are not enabled in this environment."
          : "Could not start Stripe payout setup.",
      });
    }
  });

  // Legacy compatibility endpoint. Simulated payments are never enabled in production.
  app.post("/api/payments/mock-pay", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }
      if (!areMockPaymentsEnabled()) {
        return res.status(404).json({ success: false, error: "Simulated payments are unavailable" });
      }

      const { feeAssignmentId } = req.body;
      if (!feeAssignmentId) {
        return res.status(400).json({ success: false, error: "Fee assignment ID required" });
      }

      const assignment = await storage.getFeeAssignment(feeAssignmentId);
      if (!assignment) {
        return res.status(404).json({ success: false, error: "Fee assignment not found" });
      }
      if (assignment.status === "paid") {
        return res.status(400).json({ success: false, error: "This fee has already been paid" });
      }

      const player = await storage.getPlayer(assignment.playerId);
      if (!player || !(await storage.isPlayerGuardian(player.id, userId))) {
        return res.status(403).json({ success: false, error: "You can only pay fees for your own children" });
      }

      const amountToPay = assignment.amountDue - assignment.amountPaid;
      if (amountToPay <= 0) {
        return res.status(400).json({ success: false, error: "No amount due" });
      }

      const fee = await storage.getFee(assignment.feeId);
      const payer = await storage.getUser(userId);
      if (!fee || !payer?.activeClubId || payer.activeClubId !== fee.clubId || !payer.roles.includes("parent")) {
        return res.status(403).json({ success: false, error: "You cannot pay this fee" });
      }
      const result = await processMockPayment({
        userId,
        activeClubId: payer.activeClubId,
        outcome: "success",
        feeAssignmentId: assignment.id,
        newMethod: { type: "card", label: "Test card" },
        saveMethod: false,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      console.error("Mock payment error:", error);
      const code = error instanceof Error ? error.message : "";
      res.status(code === "NOT_ASSIGNMENT_OWNER" ? 403 : 400).json({ success: false, error: code || "Failed to process payment" });
    }
  });

  // ============================================
  // Webhook Routes (Payment Provider Callbacks)
  // ============================================

  app.post("/api/webhooks/stripe", async (req: any, res) => {
    try {
      const signature = req.headers["stripe-signature"];
      if (!signature) return res.status(400).json({ error: "Missing stripe-signature header" });
      const normalizedSignature = Array.isArray(signature) ? signature[0] : signature;
      const rawBody = req.rawBody || req.body;
      if (!Buffer.isBuffer(rawBody)) {
        return res.status(400).json({ error: "Stripe webhook requires the raw request body" });
      }
      const result = await processStripeWebhook(rawBody, normalizedSignature);
      res.json(result);
    } catch (error) {
      const code = error instanceof Error ? error.message : "STRIPE_WEBHOOK_FAILED";
      console.error("Stripe webhook processing failed:", code);
      const status = code.includes("signature") || code.includes("WEBHOOK_MODE_MISMATCH") ? 400 : 500;
      res.status(status).json({ error: "Stripe webhook processing failed" });
    }
  });

  app.post("/api/webhooks/stripe/connect", async (req: any, res) => {
    try {
      const signature = req.headers["stripe-signature"];
      if (!signature) return res.status(400).json({ error: "Missing stripe-signature header" });
      const normalizedSignature = Array.isArray(signature) ? signature[0] : signature;
      const rawBody = req.rawBody || req.body;
      if (!Buffer.isBuffer(rawBody)) {
        return res.status(400).json({ error: "Stripe Connect webhook requires the raw request body" });
      }
      const result = await processStripeConnectWebhook(rawBody, normalizedSignature);
      res.json(result);
    } catch (error) {
      const code = error instanceof Error ? error.message : "STRIPE_CONNECT_WEBHOOK_FAILED";
      console.error("[stripe-connect] Connect webhook processing failed:", code);
      const status = code.includes("WEBHOOK_SECRET_MISSING")
        ? 503
        : code.includes("signature") || code.includes("WEBHOOK_MODE_MISMATCH")
          ? 400
          : 500;
      res.status(status).json({ error: "Stripe Connect webhook processing failed" });
    }
  });

  // GET /api/payments/outstanding - Get parent's outstanding fees
  app.get("/api/payments/outstanding", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      // Get user's children (players)
      const players = await storage.getPlayersByParentId(userId);
      if (players.length === 0) {
        return res.json({ success: true, outstanding: [], totalAmount: 0 });
      }

      const playerIds = players.map(p => p.id);

      // Get all fee assignments for these players
      const assignments = await storage.getFeeAssignmentsByPlayerIds(playerIds);

      // Filter to only outstanding (pending, overdue, partial)
      const outstandingAssignments = assignments.filter(
        a => a.status === "pending" || a.status === "overdue" || a.status === "partial"
      );

      // Enrich with fee and player details
      const enrichedOutstanding = await Promise.all(
        outstandingAssignments.map(async (assignment) => {
          const fee = await storage.getFee(assignment.feeId);
          const player = players.find(p => p.id === assignment.playerId);
          const team = await storage.getTeam(assignment.teamId);

          return {
            ...assignment,
            feeName: fee?.name || "Unknown Fee",
            feeDescription: fee?.description,
            feeCategory: fee?.category,
            dueDate: fee?.dueDate,
            playerName: player?.name || "Unknown",
            teamName: team?.name || "Unknown",
            amountRemaining: assignment.amountDue - assignment.amountPaid,
          };
        })
      );

      // Calculate total outstanding
      const totalAmount = enrichedOutstanding.reduce(
        (sum, a) => sum + (a.amountDue - a.amountPaid), 
        0
      );

      res.json({ 
        success: true, 
        outstanding: enrichedOutstanding,
        totalAmount,
        count: enrichedOutstanding.length
      });
    } catch (error) {
      console.error("Get outstanding payments error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch outstanding payments" });
    }
  });

  // GET /api/payments/history - Get parent's payment history
  app.get("/api/payments/history", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      // Get all payments made by this user
      const payments = await storage.getPaymentsByUserId(userId);

      // Enrich with fee and player details
      const enrichedPayments = await Promise.all(
        payments.map(async (payment) => {
          let feeName = "Unknown Fee";
          let playerName = "Unknown";
          if (payment.feeAssignmentId) {
            const assignment = await storage.getFeeAssignment(payment.feeAssignmentId);
            if (assignment) {
              const fee = await storage.getFee(assignment.feeId);
              const player = await storage.getPlayer(assignment.playerId);
              feeName = fee?.name || "Unknown Fee";
              playerName = player?.name || "Unknown";
            }
          } else if (payment.memberFeeAssignmentId) {
            const assignments = await getMyFeeAssignments(userId);
            const assignment = assignments.memberAssignments.find((row) => row.assignment.id === payment.memberFeeAssignmentId);
            feeName = assignment?.fee.name || "Coach fee";
            playerName = "Coach";
          } else if (payment.membershipSubscriptionId) {
            const { membershipSubscriptions } = await import("@shared/schema");
            const { db } = await import("./db");
            const { eq } = await import("drizzle-orm");
            const [subscription] = await db.select().from(membershipSubscriptions)
              .where(eq(membershipSubscriptions.id, payment.membershipSubscriptionId));
            if (subscription) {
              const player = await storage.getPlayer(subscription.playerId);
              const club = await storage.getClub(subscription.clubId);
              feeName = subscription.purchasedTitle;
              playerName = player?.name || "Unknown";
              return {
                ...payment,
                feeName,
                playerName,
                clubName: club?.name || "Club",
                packageTitle: subscription.purchasedTitle,
                displayAmount: (payment.amount / 100).toFixed(2),
              };
            }
          }

          return {
            ...payment,
            feeName,
            playerName,
            // Format amount for display (pence to pounds)
            displayAmount: (payment.amount / 100).toFixed(2),
          };
        })
      );

      // Sort by date, most recent first
      enrichedPayments.sort((a, b) => 
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      res.json({ 
        success: true, 
        payments: enrichedPayments,
        count: enrichedPayments.length
      });
    } catch (error) {
      console.error("Get payment history error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch payment history" });
    }
  });

  app.get("/api/fees/mine", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    const user = userId ? await storage.getUser(userId) : undefined;
    if (!userId || !user) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const assignments = await getMyFeeAssignments(userId, user.activeClubId);
      res.json({ success: true, ...assignments });
    } catch (error) {
      console.error("Get personal fee schedule error:", error);
      res.status(500).json({ success: false, error: "Could not load your fee schedule" });
    }
  });

  app.get("/api/club-manager/fees/:clubId/plans", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!await canManageClub(userId, req.params.clubId)) {
      return res.status(403).json({ success: false, error: "ClubManager access required" });
    }
    try {
      res.json({ success: true, plans: await getClubFeePlans(req.params.clubId) });
    } catch (error) {
      console.error("Get club fee plans error:", error);
      res.status(500).json({ success: false, error: "Could not load fee plans" });
    }
  });

  app.post("/api/club-manager/fees/:clubId/plans", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!await canManageClub(userId, req.params.clubId)) {
      return res.status(403).json({ success: false, error: "ClubManager access required" });
    }
    const parsed = createFeePlanSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Check the fee name, amount, dates, and recipients" });
    try {
      const plan = await createClubFeePlan({
        clubId: req.params.clubId,
        createdBy: userId,
        plan: parsed.data,
      });
      res.status(201).json({ success: true, plan });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "NO_FEE_RECIPIENTS" ? 400 : code.startsWith("TARGET_") ? 400 : 400;
      res.status(status).json({ success: false, error: code || "Could not create fee plan" });
    }
  });

  app.post("/api/club-manager/fees/:clubId/plans/:planId/deactivate", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!await canManageClub(userId, req.params.clubId)) {
      return res.status(403).json({ success: false, error: "ClubManager access required" });
    }
    try {
      const result = await deactivateClubFeePlan(req.params.clubId, req.params.planId);
      res.json({ success: true, ...result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      res.status(code === "FEE_PLAN_NOT_FOUND" ? 404 : 400).json({ success: false, error: code || "Could not deactivate fee schedule" });
    }
  });

  app.get("/api/club-manager/fees/:clubId/overview", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const canManage = await canManageClub(userId, req.params.clubId);
    const actor = await storage.getUser(userId);
    const financeOnly = Boolean(actor?.roles?.includes("finance")) && !canManage;
    const belongsToClub = actor?.clubId === req.params.clubId
      || actor?.activeClubId === req.params.clubId
      || actor?.clubMemberships?.some((membership) => membership.clubId === req.params.clubId);
    if (!canManage && !(financeOnly && belongsToClub)) {
      return res.status(403).json({ success: false, error: "ClubManager access required" });
    }
    try {
      const overview = await getClubFeeOverview(req.params.clubId);
      if (financeOnly) {
        res.json({
          success: true,
          fees: overview.fees.map((fee: { id: string; name: string; amount: number; dueDate: Date | null }) => ({ id: fee.id, name: fee.name, amount: fee.amount, dueDate: fee.dueDate })),
          playerAssignments: overview.playerAssignments.map((row: { assignment: { id: string; playerId: string; teamId: string; status: string; amountDue: number; amountPaid: number; season: string | null }; fee: { id: string; name: string; amount: number; dueDate: Date | null }; player: { id: string; name: string }; team: { id: string; name: string } }) => ({
            assignment: {
              id: row.assignment.id,
              playerId: row.assignment.playerId,
              teamId: row.assignment.teamId,
              status: row.assignment.status,
              amountDue: row.assignment.amountDue,
              amountPaid: row.assignment.amountPaid,
              season: row.assignment.season,
            },
            fee: { id: row.fee.id, name: row.fee.name, amount: row.fee.amount, dueDate: row.fee.dueDate },
            player: { id: row.player.id, name: row.player.name },
            team: { id: row.team.id, name: row.team.name },
          })),
          memberAssignments: [],
        });
        return;
      }
      res.json({ success: true, ...overview });
    } catch (error) {
      console.error("Get club fee overview error:", error);
      res.status(500).json({ success: false, error: "Could not load club fee overview" });
    }
  });

  app.post("/api/club-manager/fees/:clubId/assignments/:assignmentId/cancel", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!await canManageClub(userId, req.params.clubId)) {
      return res.status(403).json({ success: false, error: "ClubManager access required" });
    }
    const parsed = z.object({ kind: z.enum(["player", "member"]) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Choose the fee recipient type" });
    try {
      const result = await cancelClubFeeAssignment(req.params.assignmentId, parsed.data.kind, req.params.clubId);
      res.json({ success: true, ...result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "ASSIGNMENT_NOT_FOUND" ? 404 : code === "CLUB_ACCESS_DENIED" ? 403 : 400;
      res.status(status).json({ success: false, error: code || "Could not cancel fee" });
    }
  });

  app.get("/api/payments/mock-methods", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!areMockPaymentsEnabled()) return res.json({ success: true, enabled: false, methods: [] });
    try {
      res.json({ success: true, enabled: true, methods: await getMockPaymentMethods(userId) });
    } catch (error) {
      console.error("Get simulated payment methods error:", error);
      res.status(500).json({ success: false, error: "Could not load saved test methods" });
    }
  });

  app.post("/api/payments/mock-methods", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!areMockPaymentsEnabled()) return res.status(404).json({ success: false, error: "Simulated payments are unavailable" });
    const parsed = z.object({
      type: mockPaymentMethodTypeEnum,
      label: z.string().trim().min(1).max(80),
      lastFour: z.string().regex(/^\d{4}$/).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Use a test method label and, optionally, four test digits" });
    try {
      const method = await saveMockPaymentMethod(userId, parsed.data);
      res.status(201).json({ success: true, method });
    } catch (error) {
      console.error("Save simulated payment method error:", error);
      res.status(500).json({ success: false, error: "Could not save test method" });
    }
  });

  app.delete("/api/payments/mock-methods/:id", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!areMockPaymentsEnabled()) return res.status(404).json({ success: false, error: "Simulated payments are unavailable" });
    const deleted = await deleteMockPaymentMethod(userId, req.params.id);
    res.status(deleted ? 200 : 404).json({ success: deleted, error: deleted ? undefined : "Test method not found" });
  });

  app.post("/api/payments/mock", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!areMockPaymentsEnabled()) return res.status(404).json({ success: false, error: "Simulated payments are unavailable" });
    const parsed = z.object({
      assignmentType: z.enum(["player", "member"]),
      assignmentId: z.string().min(1),
      outcome: z.enum(["success", "failure"]),
      methodId: z.string().optional(),
      method: z.object({
        type: mockPaymentMethodTypeEnum,
        label: z.string().trim().min(1).max(80),
        lastFour: z.string().regex(/^\d{4}$/).optional(),
      }).optional(),
      saveMethod: z.boolean().optional().default(false),
    }).refine((value) => Boolean(value.methodId) !== Boolean(value.method), {
      message: "Choose one saved method or enter a test method",
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Choose a test payment method and result" });
    const user = await storage.getUser(userId);
    if (!user?.activeClubId) return res.status(403).json({ success: false, error: "Choose a club before paying" });
    try {
      if (parsed.data.assignmentType === "player") {
        const assignment = await storage.getFeeAssignment(parsed.data.assignmentId);
        const fee = assignment ? await storage.getFee(assignment.feeId) : undefined;
        const player = assignment ? await storage.getPlayer(assignment.playerId) : undefined;
        if (!assignment || !fee || !player) return res.status(404).json({ success: false, error: "Fee assignment not found" });
        if (fee.clubId !== user.activeClubId || !user.roles.includes("parent") ||
            !(await storage.isPlayerGuardian(player.id, userId))) {
          return res.status(403).json({ success: false, error: "You cannot pay this fee" });
        }
      } else {
        const ownAssignments = await getMyFeeAssignments(userId, user.activeClubId);
        const assignment = ownAssignments.memberAssignments.find((row: any) => row.assignment.id === parsed.data.assignmentId);
        if (!assignment || assignment.assignment.clubId !== user.activeClubId || !user.roles.includes("coach")) {
          return res.status(403).json({ success: false, error: "You cannot pay this fee" });
        }
      }
      const result = await processMockPayment({
        userId,
        activeClubId: user.activeClubId,
        outcome: parsed.data.outcome,
        feeAssignmentId: parsed.data.assignmentType === "player" ? parsed.data.assignmentId : undefined,
        memberFeeAssignmentId: parsed.data.assignmentType === "member" ? parsed.data.assignmentId : undefined,
        methodId: parsed.data.methodId,
        newMethod: parsed.data.method,
        saveMethod: parsed.data.saveMethod,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "ASSIGNMENT_NOT_FOUND" ? 404 : code.includes("OWNER") || code.includes("ACCESS") ? 403 : 400;
      res.status(status).json({ success: false, error: code || "Could not process simulated payment" });
    }
  });

  app.get("/api/payments/refund-requests/mine", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, requests: await getMyRefundRequests(userId) });
    } catch (error) {
      console.error("Get personal refund requests error:", error);
      res.status(500).json({ success: false, error: "Could not load refund requests" });
    }
  });

  app.post("/api/payments/refund-requests", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    const user = userId ? await storage.getUser(userId) : undefined;
    if (!userId || !user) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!user.activeClubId || !user.roles.includes("coach")) {
      return res.status(403).json({ success: false, error: "Only coaches can request a refund" });
    }
    const parsed = z.object({
      paymentId: z.string().min(1),
      amount: z.number().int().positive(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Enter a valid refund amount" });
    try {
      const request = await requestCoachRefund({
        userId,
        activeClubId: user.activeClubId,
        ...parsed.data,
        destinationLabel: "Original payment method",
      });
      res.status(201).json({ success: true, request });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "COACH_PAYMENT_NOT_FOUND" ? 404 : code.includes("CLUB_ACCESS") ? 403 : 400;
      res.status(status).json({
        success: false,
        error: code === "PAYMENT_NOT_REFUNDABLE" ? "This payment cannot be refunded."
          : code === "REFUND_EXCEEDS_REMAINING" ? "The refund exceeds the amount still refundable."
            : "Could not submit refund request.",
      });
    }
  });

  app.get("/api/club-manager/fees/:clubId/refunds", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!await canManageClub(userId, req.params.clubId)) {
      return res.status(403).json({ success: false, error: "ClubManager access required" });
    }
    try {
      res.json({ success: true, requests: await getClubRefundRequests(req.params.clubId) });
    } catch (error) {
      console.error("Get club refund requests error:", error);
      res.status(500).json({ success: false, error: "Could not load refund requests" });
    }
  });

  app.post("/api/club-manager/refunds/:id/review", async (req: any, res) => {
    const userId = getUserIdFromSession(req);
    const user = userId ? await storage.getUser(userId) : undefined;
    if (!userId || !user?.activeClubId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!await canManageClub(userId, user.activeClubId)) {
      return res.status(403).json({ success: false, error: "ClubManager access required" });
    }
    const parsed = z.object({
      decision: z.enum(["issue", "reject"]),
      note: z.string().trim().max(500).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: "Choose whether to issue or reject the refund" });
    try {
      if (parsed.data.decision === "issue") {
        const [refundRequest] = await getClubRefundRequests(user.activeClubId)
          .then((requests: any[]) => requests.filter((item: any) => item.id === req.params.id));
        if (!refundRequest) return res.status(404).json({ success: false, error: "Refund request not found" });
        const payment = await storage.getPayment(refundRequest.paymentId);
        if (payment?.provider === "stripe") {
          const request = await issueStripeRefundRequest({
            requestId: req.params.id,
            managerId: userId,
            activeClubId: user.activeClubId,
            note: parsed.data.note,
          });
          return res.status(request?.status === "approved" ? 202 : 200).json({ success: true, request });
        }
        if (!areMockPaymentsEnabled()) {
          return res.status(400).json({ success: false, error: "Only real Stripe payments can be refunded in production." });
        }
      }
      const request = await decideCoachRefund({
        requestId: req.params.id,
        managerId: userId,
        activeClubId: user.activeClubId,
        ...parsed.data,
      });
      res.json({ success: true, request });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "REFUND_NOT_FOUND" ? 404 : code.includes("ACCESS") ? 403 : 400;
      res.status(status).json({
        success: false,
        error: code === "PAYMENT_MODE_MISMATCH" ? "This refund belongs to a different Stripe environment."
          : code === "REFUND_EXCEEDS_REMAINING" ? "The refund exceeds the amount still refundable."
            : code === "REFUND_ALREADY_DECIDED" ? "This refund request has already been handled."
              : code === "STRIPE_REFUND_FAILED" ? "Stripe could not issue the refund. The request remains open."
                : "Could not review refund.",
      });
    }
  });

  // ============================================
  // Export Routes (Club Managers)
  // ============================================

  // GET /api/fees/export - Export fee assignments as CSV
  app.get("/api/fees/export", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.clubId || !user.roles?.includes("coach")) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      // Get all fees for this club
      const fees = await storage.getFeesByClubId(user.clubId);

      // Build CSV rows
      const rows: string[] = [];
      rows.push("Player,Team,Fee,Amount (£),Status,Paid Date,Created Date");

      for (const fee of fees) {
        const assignments = await storage.getFeeAssignmentsByFeeId(fee.id);

        for (const assignment of assignments) {
          const player = await storage.getPlayer(assignment.playerId);
          const team = await storage.getTeam(assignment.teamId);

          const playerName = (player?.name || "Unknown").replace(/,/g, ";");
          const teamName = (team?.name || "Unknown").replace(/,/g, ";");
          const feeName = fee.name.replace(/,/g, ";");
          const amount = (assignment.amountDue / 100).toFixed(2);
          const status = assignment.status;
          const paidDate = assignment.paidAt 
            ? new Date(assignment.paidAt).toISOString().split("T")[0] 
            : "";
          const createdDate = new Date(assignment.createdAt).toISOString().split("T")[0];

          rows.push(`${playerName},${teamName},${feeName},${amount},${status},${paidDate},${createdDate}`);
        }
      }

      const csv = rows.join("\n");
      const filename = `fee-export-${new Date().toISOString().split("T")[0]}.csv`;

      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (error) {
      console.error("Export fees error:", error);
      res.status(500).json({ success: false, error: "Failed to export fees" });
    }
  });

  // ============================================
  // Season Fee Schedule Routes (Admins Only)
  // ============================================

  const isClubAdmin = async (userId: string, clubId: string): Promise<boolean> => {
    const user = await storage.getUser(userId);
    return !!user && user.clubId === clubId && (user.roles?.includes("admin") || false);
  };

  // GET /api/fee-schedules - List all season fee schedules for the admin's club
  app.get("/api/fee-schedules", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const user = await storage.getUser(userId);
      if (!user?.clubId) return res.status(400).json({ success: false, error: "User not associated with a club" });
      if (!user.roles?.includes("admin")) return res.status(403).json({ success: false, error: "Admin access required" });

      const schedules = await storage.getFeeSchedulesByClubId(user.clubId);
      res.json({ success: true, schedules });
    } catch (error) {
      console.error("Get fee schedules error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch fee schedules" });
    }
  });

  // POST /api/fee-schedules - Create or update (upsert) a season's fee schedule
  app.post("/api/fee-schedules", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const user = await storage.getUser(userId);
      if (!user?.clubId) return res.status(400).json({ success: false, error: "User not associated with a club" });
      if (!user.roles?.includes("admin")) return res.status(403).json({ success: false, error: "Admin access required" });

      const validated = upsertFeeScheduleSchema.parse(req.body);
      const existing = await storage.getFeeSchedule(user.clubId, validated.season);
      const scheduleId = existing?.id || `feesched_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

      const schedule = await storage.upsertFeeSchedule({
        id: scheduleId,
        clubId: user.clubId,
        season: validated.season,
        coachFee: validated.coachFee,
        noMidweekFee: validated.noMidweekFee,
        midweekFee: validated.midweekFee,
        fullPaymentDiscountPercent: validated.fullPaymentDiscountPercent,
        installmentCount: validated.installmentCount,
        createdBy: existing?.createdBy || userId,
      });

      res.json({ success: true, schedule });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ success: false, error: error.errors });
      }
      console.error("Upsert fee schedule error:", error);
      res.status(500).json({ success: false, error: "Failed to save fee schedule" });
    }
  });

  // GET /api/fee-schedules/:season/overview - Admin view of every enrolled player's status for a season
  app.get("/api/fee-schedules/:season/overview", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const user = await storage.getUser(userId);
      if (!user?.clubId) return res.status(400).json({ success: false, error: "User not associated with a club" });
      if (!user.roles?.includes("admin")) return res.status(403).json({ success: false, error: "Admin access required" });

      const { season } = req.params;
      const enrollments = await storage.getFeeEnrollmentsByClubAndSeason(user.clubId, season);

      const overview = await Promise.all(enrollments.map(async (enrollment) => {
        const [player, team, assignments] = await Promise.all([
          storage.getPlayer(enrollment.playerId),
          storage.getTeam(enrollment.teamId),
          storage.getFeeAssignmentsByPlayerId(enrollment.playerId),
        ]);
        const enrollmentAssignments = assignments.filter(a => a.enrollmentId === enrollment.id);
        const outstanding = enrollmentAssignments.filter(a => a.status !== "paid" && a.status !== "cancelled");
        const overdue = enrollmentAssignments.filter(a => a.status === "overdue");

        return {
          enrollmentId: enrollment.id,
          playerId: enrollment.playerId,
          playerName: player?.name || "Unknown",
          teamId: enrollment.teamId,
          teamName: team?.name || "Unknown",
          feeType: enrollment.feeType,
          paymentOption: enrollment.paymentOption,
          totalAmount: enrollment.totalAmount,
          amountPaid: enrollmentAssignments.reduce((sum, a) => sum + a.amountPaid, 0),
          upToDate: outstanding.length === 0,
          overdueCount: overdue.length,
        };
      }));

      res.json({ success: true, season, overview });
    } catch (error) {
      console.error("Get fee schedule overview error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch season overview" });
    }
  });

  // ============================================
  // Team Mid-Week Training Flag (Coaches/Admins)
  // ============================================

  // PATCH /api/teams/:teamId/mid-week-training - Toggle whether a team trains mid-week
  app.patch("/api/teams/:teamId/mid-week-training", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const { teamId } = req.params;
      const { midWeekTraining } = req.body;
      if (typeof midWeekTraining !== "boolean") {
        return res.status(400).json({ success: false, error: "midWeekTraining must be a boolean" });
      }

      const team = await storage.getTeam(teamId);
      if (!team) return res.status(404).json({ success: false, error: "Team not found" });

      const user = await storage.getUser(userId);
      const canManage = !!user && user.clubId === team.clubId && (user.roles?.includes("coach") || user.roles?.includes("admin"));
      if (!canManage) return res.status(403).json({ success: false, error: "Access denied" });

      const updatedTeam = await storage.updateTeam(teamId, { midWeekTraining });
      res.json({ success: true, team: updatedTeam });
    } catch (error) {
      console.error("Update mid-week training error:", error);
      res.status(500).json({ success: false, error: "Failed to update team" });
    }
  });

  // ============================================
  // Fee Enrollment Routes (Parents choose a season plan; Admins can enroll on their behalf)
  // ============================================

  // GET /api/fees/enrollment-preview - Preview the installment schedule before enrolling
  app.get("/api/fees/enrollment-preview", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const { playerId, season, paymentOption } = req.query as { playerId?: string; season?: string; paymentOption?: string };
      if (!playerId || !season || !paymentOption) {
        return res.status(400).json({ success: false, error: "playerId, season and paymentOption are required" });
      }
      if (paymentOption !== "full" && paymentOption !== "installments") {
        return res.status(400).json({ success: false, error: "paymentOption must be 'full' or 'installments'" });
      }

      const player = await storage.getPlayer(playerId);
      if (!player) return res.status(404).json({ success: false, error: "Player not found" });

      const team = await storage.getTeam(player.teamId);
      if (!team) return res.status(404).json({ success: false, error: "Team not found" });

      const isOwnChild = await storage.isPlayerGuardian(player.id, userId);
      const isAdminForClub = await isClubAdmin(userId, team.clubId);
      if (!isOwnChild && !isAdminForClub) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      const schedule = await storage.getFeeSchedule(team.clubId, season);
      if (!schedule) {
        return res.status(400).json({ success: false, error: `No fee schedule configured for season ${season}` });
      }

      const parent = await storage.getUser(player.parentId);
      const parentIsCoach = parent?.roles?.includes("coach") || false;
      const feeType = determineFeeType(parentIsCoach, team.midWeekTraining);
      const { totalAmount, installments } = buildInstallmentPlan(schedule, feeType, paymentOption, season);

      res.json({ success: true, feeType, totalAmount, installments });
    } catch (error) {
      console.error("Enrollment preview error:", error);
      res.status(500).json({ success: false, error: "Failed to build enrollment preview" });
    }
  });

  // POST /api/fees/enroll - Enroll a player in a season fee plan and generate their fee assignments
  app.post("/api/fees/enroll", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const validated = createFeeEnrollmentSchema.parse(req.body);
      const player = await storage.getPlayer(validated.playerId);
      if (!player) return res.status(404).json({ success: false, error: "Player not found" });

      const team = await storage.getTeam(player.teamId);
      if (!team) return res.status(404).json({ success: false, error: "Team not found" });

      const user = await storage.getUser(userId);
      const isOwnChild = await storage.isPlayerGuardian(player.id, userId);
      const isAdminForClub = await isClubAdmin(userId, team.clubId);
      if (!isOwnChild && !isAdminForClub) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      const schedule = await storage.getFeeSchedule(team.clubId, validated.season);
      if (!schedule) {
        return res.status(400).json({ success: false, error: `No fee schedule configured for season ${validated.season}` });
      }

      const existingEnrollment = await storage.getFeeEnrollmentByPlayerAndSeason(player.id, validated.season);
      if (existingEnrollment) {
        return res.status(400).json({ success: false, error: "Player is already enrolled for this season" });
      }

      const parent = await storage.getUser(player.parentId);
      const parentIsCoach = parent?.roles?.includes("coach") || false;
      const feeType = determineFeeType(parentIsCoach, team.midWeekTraining);
      const { totalAmount, installments } = buildInstallmentPlan(schedule, feeType, validated.paymentOption, validated.season);

      const enrollment = await storage.createFeeEnrollment({
        id: `feeenr_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        clubId: team.clubId,
        season: validated.season,
        playerId: player.id,
        teamId: team.id,
        parentUserId: isOwnChild ? userId : player.parentId,
        feeType,
        paymentOption: validated.paymentOption,
        totalAmount,
        status: "active",
      });

      // Create one Fee + FeeAssignment per installment (or a single Fee for full payment)
      const createdAssignments = [];
      const clubFees = await storage.getFeesByClubId(team.clubId);
      for (const item of installments) {
        const feeName = validated.paymentOption === "full"
          ? `${validated.season} Season Fees (Paid in Full)`
          : `${validated.season} Season Fees - Installment ${item.installmentNumber}`;

        let fee = clubFees.find(
          f => f.name === feeName && new Date(f.dueDate).getTime() === item.dueDate.getTime()
        );
        if (!fee) {
          fee = await storage.createFee({
            id: `fee_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            clubId: team.clubId,
            name: feeName,
            description: `Auto-generated season fee (${feeType.replace("_", " ")})`,
            amount: item.amount,
            currency: "gbp",
            dueDate: item.dueDate,
            category: "subscription",
            isRecurring: validated.paymentOption === "installments",
            createdBy: userId,
          });
          clubFees.push(fee);
        }

        const assignment = await storage.createFeeAssignment({
          id: `fa_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          feeId: fee.id,
          playerId: player.id,
          teamId: team.id,
          status: "pending",
          amountDue: item.amount,
          amountPaid: 0,
          season: validated.season,
          enrollmentId: enrollment.id,
          installmentNumber: item.installmentNumber,
        });
        createdAssignments.push(assignment);
      }

      res.json({ success: true, enrollment, assignments: createdAssignments });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ success: false, error: error.errors });
      }
      console.error("Enroll fee error:", error);
      res.status(500).json({ success: false, error: "Failed to enroll player in fee plan" });
    }
  });

  // GET /api/fees/my-enrollments - Parent view: which children are enrolled for a given season
  app.get("/api/fees/my-enrollments", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const season = (req.query.season as string) || "";
      if (!season) return res.status(400).json({ success: false, error: "season query param required" });

      const players = await storage.getPlayersByParentId(userId);
      const results = await Promise.all(players.map(async (player) => {
        const [team, enrollment] = await Promise.all([
          storage.getTeam(player.teamId),
          storage.getFeeEnrollmentByPlayerAndSeason(player.id, season),
        ]);
        return {
          playerId: player.id,
          playerName: player.name,
          teamId: player.teamId,
          teamName: team?.name || "Unknown",
          enrolled: !!enrollment,
          enrollment: enrollment || null,
        };
      }));

      res.json({ success: true, season, players: results });
    } catch (error) {
      console.error("Get my enrollments error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch enrollment status" });
    }
  });

  // GET /api/fees/my-status - Parent view: is each child up to date, or is a payment due/overdue?
  app.get("/api/fees/my-status", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const players = await storage.getPlayersByParentId(userId);

      const statuses = await Promise.all(players.map(async (player) => {
        const assignments = await storage.getFeeAssignmentsByPlayerId(player.id);
        const enriched = await Promise.all(assignments.map(async (a) => {
          const fee = await storage.getFee(a.feeId);
          return { ...a, dueDate: fee?.dueDate ?? null, feeName: fee?.name ?? "Unknown" };
        }));

        const outstanding = enriched
          .filter(a => (a.status === "pending" || a.status === "overdue" || a.status === "partial") && a.dueDate)
          .sort((a, b) => new Date(a.dueDate as any).getTime() - new Date(b.dueDate as any).getTime());

        const next = outstanding[0];

        return {
          playerId: player.id,
          playerName: player.name,
          upToDate: !next,
          nextPayment: next ? {
            feeAssignmentId: next.id,
            feeName: next.feeName,
            amount: next.amountDue - next.amountPaid,
            dueDate: next.dueDate,
            isOverdue: next.status === "overdue",
          } : null,
          outstandingCount: outstanding.length,
        };
      }));

      res.json({ success: true, statuses });
    } catch (error) {
      console.error("Get fee status error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch fee status" });
    }
  });

  // GET /api/fees/team-status/:teamId - Coach view: who on the team is up to date and who isn't
  app.get("/api/fees/team-status/:teamId", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const { teamId } = req.params;
      const team = await storage.getTeam(teamId);
      if (!team) return res.status(404).json({ success: false, error: "Team not found" });

      const user = await storage.getUser(userId);
      const canView = !!user && user.clubId === team.clubId && (user.roles?.includes("coach") || user.roles?.includes("admin"));
      if (!canView) return res.status(403).json({ success: false, error: "Access denied" });

      const players = await storage.getPlayersByTeamId(teamId);
      const statuses = await Promise.all(players.map(async (player) => {
        const assignments = await storage.getFeeAssignmentsByPlayerId(player.id);
        const outstanding = assignments.filter(a => a.status === "pending" || a.status === "overdue" || a.status === "partial");
        const overdueCount = assignments.filter(a => a.status === "overdue").length;
        return {
          playerId: player.id,
          playerName: player.name,
          upToDate: outstanding.length === 0,
          outstandingCount: outstanding.length,
          overdueCount,
        };
      }));

      res.json({
        success: true,
        team: { id: team.id, name: team.name, midWeekTraining: team.midWeekTraining },
        statuses,
      });
    } catch (error) {
      console.error("Get team fee status error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch team fee status" });
    }
  });

  // ============================================
  // Reminder / Chaser Email Routes (Admins Only)
  // ============================================

  // POST /api/fees/assignments/:id/remind - Manually send a chaser email for one fee assignment
  app.post("/api/fees/assignments/:id/remind", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const user = await storage.getUser(userId);
      if (!user?.roles?.includes("admin")) return res.status(403).json({ success: false, error: "Admin access required" });

      const { id } = req.params;
      const assignment = await storage.getFeeAssignment(id);
      if (!assignment) return res.status(404).json({ success: false, error: "Fee assignment not found" });

      const team = await storage.getTeam(assignment.teamId);
      if (!team || team.clubId !== user.clubId) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      const result = await sendReminderForAssignment(id);
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error || "Failed to send reminder" });
      }
      res.json({ success: true });
    } catch (error) {
      console.error("Send reminder error:", error);
      res.status(500).json({ success: false, error: "Failed to send reminder" });
    }
  });

  // POST /api/fees/reminders/run-now - Admin-triggered run of the background reminder sweep (for testing)
  app.post("/api/fees/reminders/run-now", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const user = await storage.getUser(userId);
      if (!user?.roles?.includes("admin")) return res.status(403).json({ success: false, error: "Admin access required" });

      const result = await runFeeReminderSweepNow();
      res.json({ success: true, ...result });
    } catch (error) {
      console.error("Run reminder sweep error:", error);
      res.status(500).json({ success: false, error: "Failed to run reminder sweep" });
    }
  });

  // Keep this parameterized route after static /api/fees/* GET routes.
  app.get("/api/fees/:id", async (req: any, res) => {
    try {
      const userId = getUserIdFromSession(req);
      if (!userId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const { id } = req.params;
      const fee = await storage.getFee(id);

      if (!fee) {
        return res.status(404).json({ success: false, error: "Fee not found" });
      }

      // Verify user has access to this club's fees
      const user = await storage.getUser(userId);
      if (!user || user.clubId !== fee.clubId) {
        return res.status(403).json({ success: false, error: "Access denied" });
      }

      const assignments = await storage.getFeeAssignmentsByFeeId(id);
      res.json({ success: true, fee, assignments });
    } catch (error) {
      console.error("Get fee error:", error);
      res.status(500).json({ success: false, error: "Failed to fetch fee" });
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}
