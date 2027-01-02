import { z } from "zod";
import { pgTable, varchar, text, timestamp, integer, json, serial, boolean, index, jsonb, primaryKey, uniqueIndex, check } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { sql } from 'drizzle-orm';
import { APP_ROLES, CLUB_MEMBERSHIP_ROLES, ASSIGNABLE_STAFF_ROLES } from "./staff-permissions";

// Session storage table for Replit Auth
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// User schema - updated for Replit Auth
export const userSchema = z.object({
  id: z.string(),
  email: z.string().email().optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  profileImageUrl: z.string().optional(),
  roles: z.array(z.enum(APP_ROLES)).default([]),
  clubId: z.string().optional(),
  activeClubId: z.string().optional(),
  clubMemberships: z.array(z.object({
    clubId: z.string(),
    clubName: z.string(),
    roles: z.array(z.enum(CLUB_MEMBERSHIP_ROLES)),
  })).optional(),
  teamIds: z.array(z.string()).default([]),
  welcomeEmailSentAt: z.date().optional(),
  createdAt: z.date().default(() => new Date()),
  updatedAt: z.date().default(() => new Date()),
});

export const clubRoleEnum = z.enum(CLUB_MEMBERSHIP_ROLES);
export type ClubRole = z.infer<typeof clubRoleEnum>;
export const assignableStaffRoleEnum = z.enum(ASSIGNABLE_STAFF_ROLES);
export type AssignableStaffRole = z.infer<typeof assignableStaffRoleEnum>;
export const staffRoleAssignmentSchema = z.object({
  email: z.string().trim().email().max(320).optional(),
  userId: z.string().min(1).optional(),
  role: assignableStaffRoleEnum,
  teamIds: z.array(z.string().min(1)).max(50).optional(),
}).refine((value) => Boolean(value.email || value.userId), {
  message: "Choose a club member by email",
}).refine((value) => value.role !== "coach" || (value.teamIds && value.teamIds.length > 0), {
  message: "Assign a coach to at least one team",
  path: ["teamIds"],
});
export const staffRoleRemovalSchema = z.object({
  userId: z.string().min(1),
  role: assignableStaffRoleEnum,
  teamId: z.string().min(1).optional(),
});

export const clubManagerApplicationStatusEnum = z.enum(["pending", "approved", "rejected"]);
export const clubManagerApplicationSchema = z.object({
  id: z.string(),
  userId: z.string(),
  applicantName: z.string(),
  requestedClubName: z.string(),
  requestedClubId: z.string().nullable().optional(),
  requestNewClub: z.boolean().default(false),
  status: clubManagerApplicationStatusEnum.default("pending"),
  reviewNote: z.string().nullable().optional(),
  reviewedBy: z.string().nullable().optional(),
  createdAt: z.date().default(() => new Date()),
  reviewedAt: z.date().nullable().optional(),
});

export const roleSelectionSchema = z.object({
  roles: z.array(z.enum(["coach", "parent"])).min(1, "Please select at least one role"),
});

// Club schema
export const clubSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string().length(8),
  established: z.string().optional(),
  totalTeams: z.number().default(0),
  totalPlayers: z.number().default(0),
  platformFeeBps: z.number().int().min(0).max(10000).default(0),
  trialExpiryDays: z.number().int().positive().nullable().optional(),
  createdAt: z.date().default(() => new Date()),
});

export const clubAssociationSchema = z.object({
  clubCode: z.string().length(8, "Club code must be 8 characters"),
});

export const createClubSchema = z.object({
  name: z.string().min(1, "Club name is required"),
  established: z.string().optional(),
});
export type CreateClub = z.infer<typeof createClubSchema>;

export const updateClubCommissionSchema = z.object({
  platformFeeBps: z.number().int().min(0).max(10000),
});

// Team schema  
export const teamSchema = z.object({
  id: z.string(),
  name: z.string(),
  ageGroup: z.enum(["U7", "U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16", "U17", "U18", "U19", "U20", "U21"]),
  code: z.string().length(8),
  clubId: z.string(),
  playerIds: z.array(z.string()).default([]),
  wins: z.number().default(0),
  draws: z.number().default(0),
  losses: z.number().default(0),
  // Whether this team trains mid-week (affects the season fee charged to parents)
  midWeekTraining: z.boolean().default(false),
  programme: z.string().trim().max(80).optional().nullable(),
  createdAt: z.date().default(() => new Date()),
});

export const createTeamSchema = teamSchema.pick({
  name: true,
  ageGroup: true,
});

export const teamAssociationSchema = z.object({
  teamCode: z.string().length(8, "Team code must be 8 characters"),
});

// Emergency contact schema
export const emergencyContactSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  mobilePhone: z.string().min(1, "Mobile phone is required"),
  homePhone: z.string().optional(),
  email: z.string().email("Invalid email").optional().or(z.literal("")),
});

export type EmergencyContact = z.infer<typeof emergencyContactSchema>;

// Player schema
export const playerSchema = z.object({
  id: z.string(),
  name: z.string(),
  dateOfBirth: z.date(),
  teamId: z.string(),
  parentId: z.string(),
  attendance: z.number().default(0),
  totalEvents: z.number().default(0),
  createdAt: z.date().default(() => new Date()),
  // Extended fields
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  faNumber: z.string().optional(),
  streetAddress1: z.string().optional(),
  streetAddress2: z.string().optional(),
  streetAddress3: z.string().optional(),
  streetAddress4: z.string().optional(),
  townCity: z.string().optional(),
  countyRegion: z.string().optional(),
  postCode: z.string().optional(),
  country: z.string().optional(),
  consentPhotograph: z.string().optional(),
  consentSocialMedia: z.string().optional(),
  consentMedical: z.string().optional(),
  additionalRequirements: z.string().optional(),
  declaredLearningDisability: z.string().optional(),
  additionalInformation: z.string().optional(),
  doctorName: z.string().optional(),
  doctorPhone: z.string().optional(),
  doctorAddress: z.string().optional(),
  emergencyContacts: z.array(emergencyContactSchema).optional(),
});

export const addPlayerSchema = playerSchema.pick({
  name: true,
  dateOfBirth: true,
}).extend({
  teamCode: z.string().length(8, "Team code must be 8 characters"),
});

// Dependent details form schema (used during registration and for editing)
export const dependentDetailsSchema = z.object({
  // Basic
  teamCode: z.string().length(8, "Team code must be 8 characters"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  dateOfBirth: z.string().min(1, "Date of birth is required"),
  faNumber: z.string().optional(),
  // Address
  streetAddress1: z.string().optional(),
  streetAddress2: z.string().optional(),
  streetAddress3: z.string().optional(),
  streetAddress4: z.string().optional(),
  townCity: z.string().min(1, "Town/City is required"),
  countyRegion: z.string().min(1, "County/Region is required"),
  postCode: z.string().min(1, "Post code is required"),
  country: z.string().min(1, "Country is required"),
  // Consents
  consentPhotograph: z.string().min(1, "Please select an option"),
  consentSocialMedia: z.string().min(1, "Please select an option"),
  consentMedical: z.string().min(1, "Please select an option"),
  // Medical/Additional
  additionalRequirements: z.string().optional(),
  declaredLearningDisability: z.string().optional(),
  additionalInformation: z.string().optional(),
  // Doctor
  doctorName: z.string().optional(),
  doctorPhone: z.string().optional(),
  doctorAddress: z.string().optional(),
  // Emergency contacts
  emergencyContacts: z.array(emergencyContactSchema).min(1, "At least one emergency contact is required"),
});

export type DependentDetails = z.infer<typeof dependentDetailsSchema>;

// Update dependent schema (no teamCode required for updates)
export const updateDependentSchema = dependentDetailsSchema.omit({ teamCode: true }).partial().extend({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
});

export type UpdateDependent = z.infer<typeof updateDependentSchema>;

// Event schema
export type EventResult =
  | { homeScore: number; awayScore: number; outcome: "W" | "L" | "D" }
  | { status: "cancelled" }
  | { status: "forfeit"; forfeitedSide: "team" | "opponent" };

export const eventSchema = z.object({
  id: z.string(),
  type: z.enum(["match", "tournament", "training", "social"]),
  friendly: z.boolean().default(false),
  name: z.string().optional(),
  opponent: z.string().optional(),
  location: z.string(),
  startTime: z.date(),
  endTime: z.date(),
  meetBeforeMinutes: z.union([
    z.literal(0),
    z.literal(15),
    z.literal(30),
    z.literal(45),
    z.literal(60),
  ]).default(0),
  additionalInfo: z.string().optional(),
  teamId: z.string().nullable(),
  clubId: z.string().nullable().optional(),
  homeAway: z.enum(["home", "away"]).optional(),
  result: z.union([
    z.object({
      homeScore: z.number(),
      awayScore: z.number(),
      outcome: z.enum(["W", "L", "D"]),
    }),
    z.object({ status: z.literal("cancelled") }),
    z.object({ status: z.literal("forfeit"), forfeitedSide: z.enum(["team", "opponent"]) }),
  ]).nullable().optional(),
  availability: z.record(z.string(), z.enum(["available", "unavailable", "pending"])).default({}),
  attendance: z.record(z.string(), z.enum(["attended", "absent"])).default({}),
  createdAt: z.date().default(() => new Date()),
});

export const createEventSchema = eventSchema.pick({
  type: true,
  friendly: true,
  name: true,
  opponent: true,
  location: true,
  startTime: true,
  endTime: true,
  meetBeforeMinutes: true,
  additionalInfo: true,
  homeAway: true,
});

// Post schema
export const postSchema = z.object({
  id: z.string(),
  type: z.enum(["kit_request", "player_request", "announcement"]),
  title: z.string(),
  content: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  authorRole: z.string(),
  teamId: z.string().optional(),
  clubId: z.string().optional(),
  createdAt: z.date().default(() => new Date()),
});

export const createPostSchema = postSchema.pick({
  type: true,
  title: true,
  content: true,
}).extend({
  scope: z.enum(["team", "club"])
}).refine((data) => data.content.trim().length > 0, {
  message: "Post content cannot be empty",
  path: ["content"]
});


// Drizzle table definitions
export const users = pgTable("users", {
  id: varchar("id").primaryKey(), // Keep existing ID type for compatibility
  email: varchar("email").notNull().unique(), // Match existing NOT NULL constraint
  password: varchar("password"), // For username/password auth (nullable for Google auth users)
  firstName: varchar("first_name"), // For Replit Auth or traditional registration
  lastName: varchar("last_name"), // For Replit Auth or traditional registration
  profileImageUrl: varchar("profile_image_url"), // For Replit Auth
  roles: json("roles").$type<Array<(typeof APP_ROLES)[number]>>().notNull().default([]),
  clubId: varchar("club_id"),
  activeClubId: varchar("active_club_id"),
  teamIds: json("team_ids").$type<string[]>().notNull().default([]),
  welcomeEmailSentAt: timestamp("welcome_email_sent_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
    userId: varchar("user_id").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_password_reset_user").on(table.userId),
    index("IDX_password_reset_expiry").on(table.expiresAt),
  ],
);

export const clubs = pgTable("clubs", {
  id: varchar("id").primaryKey(),
  name: varchar("name").notNull(),
  code: varchar("code", { length: 8 }).notNull().unique(),
  established: varchar("established"),
  totalTeams: integer("total_teams").notNull().default(0),
  totalPlayers: integer("total_players").notNull().default(0),
  platformFeeBps: integer("platform_fee_bps").notNull().default(0),
  membershipEntitlementGates: jsonb("membership_entitlement_gates").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  // Null means trial membership does not expire. Scope is club-level.
  trialExpiryDays: integer("trial_expiry_days"),
  squadNumberMin: integer("squad_number_min").notNull().default(1),
  squadNumberMax: integer("squad_number_max").notNull().default(99),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Stripe Connect account references only; Stripe securely stores recipient bank details.
export const clubStripeAccounts = pgTable(
  "club_stripe_accounts",
  {
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    mode: varchar("mode").$type<PaymentMode>().notNull(),
    stripeAccountId: varchar("stripe_account_id").notNull(),
    chargesEnabled: boolean("charges_enabled").notNull().default(false),
    payoutsEnabled: boolean("payouts_enabled").notNull().default(false),
    detailsSubmitted: boolean("details_submitted").notNull().default(false),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.clubId, table.mode] }),
    uniqueIndex("IDX_club_stripe_accounts_account").on(table.stripeAccountId),
    check("club_stripe_accounts_mode_check", sql`${table.mode} in ('test', 'live')`),
  ],
);

// New Stripe Connect accounts configured for direct charges, Stripe-collected fees,
// and Stripe-managed negative-balance liability. Legacy Express accounts remain
// in club_stripe_accounts for existing destination-charge history.
export const clubDirectStripeAccounts = pgTable(
  "club_direct_stripe_accounts",
  {
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    mode: varchar("mode").$type<PaymentMode>().notNull(),
    stripeAccountId: varchar("stripe_account_id").notNull(),
    chargesEnabled: boolean("charges_enabled").notNull().default(false),
    payoutsEnabled: boolean("payouts_enabled").notNull().default(false),
    detailsSubmitted: boolean("details_submitted").notNull().default(false),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.clubId, table.mode] }),
    uniqueIndex("IDX_club_direct_stripe_accounts_account").on(table.stripeAccountId),
    check("club_direct_stripe_accounts_mode_check", sql`${table.mode} in ('test', 'live')`),
  ],
);

// Stripe Customer IDs are kept separate per mode; payment credentials remain with Stripe.
export const stripeCustomers = pgTable(
  "stripe_customers",
  {
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    mode: varchar("mode").$type<PaymentMode>().notNull(),
    stripeCustomerId: varchar("stripe_customer_id").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.mode] }),
    uniqueIndex("IDX_stripe_customers_customer").on(table.stripeCustomerId),
    check("stripe_customers_mode_check", sql`${table.mode} in ('test', 'live')`),
  ],
);

// Saved PaymentMethods used with direct charges belong to a customer scoped to a club account.
export const stripeConnectedCustomers = pgTable(
  "stripe_connected_customers",
  {
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    mode: varchar("mode").$type<PaymentMode>().notNull(),
    stripeAccountId: varchar("stripe_account_id").notNull(),
    stripeCustomerId: varchar("stripe_customer_id").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.mode, table.stripeAccountId] }),
    uniqueIndex("IDX_stripe_connected_customers_customer").on(table.stripeCustomerId),
    check("stripe_connected_customers_mode_check", sql`${table.mode} in ('test', 'live')`),
  ],
);

export const clubMemberships = pgTable(
  "club_memberships",
  {
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    roles: jsonb("roles").$type<ClubRole[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.clubId] }),
    index("IDX_club_memberships_club").on(table.clubId),
  ],
);

export const staffRoleAudits = pgTable(
  "staff_role_audits",
  {
    id: varchar("id").primaryKey(),
    actorUserId: varchar("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    targetUserId: varchar("target_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    action: varchar("action").$type<"assign" | "remove">().notNull(),
    role: varchar("role").$type<AssignableStaffRole | "headCoach" | "director">().notNull(),
    teamId: varchar("team_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_staff_role_audits_club").on(table.clubId, table.createdAt),
    index("IDX_staff_role_audits_target").on(table.targetUserId, table.createdAt),
    check("staff_role_audits_action_check", sql`${table.action} in ('assign', 'remove')`),
    check("staff_role_audits_role_check", sql`${table.role} in ('coach', 'secretary', 'welfareOfficer', 'finance', 'headCoach', 'director')`),
  ],
);

export const clubManagerApplications = pgTable(
  "club_manager_applications",
  {
    id: varchar("id").primaryKey(),
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    applicantName: varchar("applicant_name").notNull(),
    requestedClubName: varchar("requested_club_name").notNull(),
    requestedClubId: varchar("requested_club_id").references(() => clubs.id, { onDelete: "set null" }),
    requestNewClub: boolean("request_new_club").notNull().default(false),
    status: varchar("status").notNull().default("pending"),
    reviewNote: text("review_note"),
    reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    reviewedAt: timestamp("reviewed_at"),
  },
  (table) => [
    index("IDX_club_manager_applications_user").on(table.userId),
    index("IDX_club_manager_applications_status").on(table.status),
    check("club_manager_application_status_check", sql`${table.status} in ('pending', 'approved', 'rejected')`),
  ],
);

export const teams = pgTable("teams", {
  id: varchar("id").primaryKey(),
  name: varchar("name").notNull(),
  ageGroup: varchar("age_group").notNull(),
  code: varchar("code", { length: 8 }).notNull().unique(),
  clubId: varchar("club_id").notNull(),
  playerIds: json("player_ids").$type<string[]>().notNull().default([]),
  wins: integer("wins").notNull().default(0),
  draws: integer("draws").notNull().default(0),
  losses: integer("losses").notNull().default(0),
  midWeekTraining: boolean("mid_week_training").notNull().default(false),
  programme: varchar("programme"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const teamInvitations = pgTable(
  "team_invitations",
  {
    tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
    teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
    email: varchar("email").notNull(),
    role: varchar("role").$type<"parent" | "coach">().notNull(),
    invitedBy: varchar("invited_by").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at").notNull(),
    acceptedAt: timestamp("accepted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_team_invitations_team").on(table.teamId),
    index("IDX_team_invitations_email").on(table.email),
    index("IDX_team_invitations_expiry").on(table.expiresAt),
    check("team_invitations_role_check", sql`${table.role} in ('parent', 'coach')`),
  ],
);

export const players = pgTable("players", {
  id: varchar("id").primaryKey(),
  name: varchar("name").notNull(),
  dateOfBirth: timestamp("date_of_birth").notNull(),
  teamId: varchar("team_id").notNull(),
  parentId: varchar("parent_id").notNull(),
  attendance: integer("attendance").notNull().default(0),
  totalEvents: integer("total_events").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Extended profile fields
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  faNumber: varchar("fa_number"),
  streetAddress1: varchar("street_address_1"),
  streetAddress2: varchar("street_address_2"),
  streetAddress3: varchar("street_address_3"),
  streetAddress4: varchar("street_address_4"),
  townCity: varchar("town_city"),
  countyRegion: varchar("county_region"),
  postCode: varchar("post_code"),
  country: varchar("country"),
  consentPhotograph: varchar("consent_photograph"),
  consentSocialMedia: varchar("consent_social_media"),
  consentMedical: varchar("consent_medical"),
  additionalRequirements: text("additional_requirements"),
  declaredLearningDisability: text("declared_learning_disability"),
  additionalInformation: text("additional_information"),
  doctorName: varchar("doctor_name"),
  doctorPhone: varchar("doctor_phone"),
  doctorAddress: varchar("doctor_address"),
  emergencyContacts: json("emergency_contacts").$type<EmergencyContact[]>(),
});

export const trialistRequests = pgTable(
  "trialist_requests",
  {
    id: varchar("id").primaryKey(),
    teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
    email: varchar("email").notNull(),
    requestedBy: varchar("requested_by").notNull().references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status").$type<"pending_review" | "invited" | "rejected" | "accepted" | "expired">().notNull().default("pending_review"),
    tokenHash: varchar("token_hash", { length: 64 }),
    reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at"),
    invitationExpiresAt: timestamp("invitation_expires_at"),
    acceptedAt: timestamp("accepted_at"),
    acceptedPlayerId: varchar("accepted_player_id").references(() => players.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_trialist_requests_team_status").on(table.teamId, table.status),
    index("IDX_trialist_requests_requester").on(table.requestedBy),
    uniqueIndex("IDX_trialist_requests_token_hash").on(table.tokenHash),
    uniqueIndex("IDX_trialist_requests_open_email").on(table.teamId, table.email).where(
      sql`${table.status} in ('pending_review', 'invited')`,
    ),
    check("trialist_requests_status_check", sql`${table.status} in ('pending_review', 'invited', 'rejected', 'accepted', 'expired')`),
  ],
);

// A player can be managed by more than one parent/guardian. `players.parentId`
// remains the primary contact for compatibility with existing records and billing.
export const playerGuardians = pgTable(
  "player_guardians",
  {
    playerId: varchar("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.playerId, table.userId] }),
    index("IDX_player_guardians_user").on(table.userId),
  ],
);

export const events = pgTable("events", {
  id: varchar("id").primaryKey(),
  type: varchar("type").notNull(),
  friendly: boolean("friendly").notNull().default(false),
  name: varchar("name"),
  opponent: varchar("opponent"),
  location: varchar("location").notNull(),
  startTime: timestamp("start_time").notNull(),
  endTime: timestamp("end_time").notNull(),
  meetBeforeMinutes: integer("meet_before_minutes").notNull().default(0),
  additionalInfo: text("additional_info"),
  teamId: varchar("team_id"),
  clubId: varchar("club_id"),
  homeAway: varchar("home_away"),
  result: json("result").$type<EventResult>(),
  availability: json("availability").$type<Record<string, "available" | "unavailable" | "pending">>().notNull().default({}),
  attendance: json("attendance").$type<Record<string, "attended" | "absent">>().notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("IDX_events_club").on(table.clubId),
  index("IDX_events_team").on(table.teamId),
  check("events_scope_check", sql`${table.teamId} is not null or ${table.clubId} is not null`),
]);

export const posts = pgTable("posts", {
  id: varchar("id").primaryKey(),
  type: varchar("type").notNull(),
  title: varchar("title").notNull(),
  content: text("content").notNull(),
  authorId: varchar("author_id").notNull(),
  authorName: varchar("author_name").notNull(),
  authorRole: varchar("author_role").notNull(),
  teamId: varchar("team_id"),
  clubId: varchar("club_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});


export const matchResults = pgTable("match_results", {
  id: varchar("id").primaryKey(),
  fixtureId: varchar("fixture_id").notNull(),
  teamId: varchar("team_id").notNull(),
  homeTeamGoals: integer("home_team_goals").notNull(),
  awayTeamGoals: integer("away_team_goals").notNull(),
  isHomeFixture: boolean("is_home_fixture").notNull(),
  result: varchar("result").notNull(), // "win", "lose", "draw"
  playerStats: json("player_stats").$type<Record<string, { goals: number; assists: number }>>().notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Fee category type
export const feeCategoryEnum = z.enum(["subscription", "kit", "tournament", "social", "other"]);
export type FeeCategory = z.infer<typeof feeCategoryEnum>;

// Fee status type
export const feeAssignmentStatusEnum = z.enum(["pending", "paid", "overdue", "partial", "cancelled"]);
export type FeeAssignmentStatus = z.infer<typeof feeAssignmentStatusEnum>;

// Payment status type
export const paymentStatusEnum = z.enum(["pending", "succeeded", "failed", "refunded", "partially_refunded"]);
export type PaymentStatus = z.infer<typeof paymentStatusEnum>;

// Payment provider type
export const paymentProviderEnum = z.enum(["stripe", "sumup", "manual"]);
export type PaymentProvider = z.infer<typeof paymentProviderEnum>;
export const paymentModeEnum = z.enum(["test", "live"]);
export type PaymentMode = z.infer<typeof paymentModeEnum>;

// Fee schema - Zod validation
export const feeSchema = z.object({
  id: z.string(),
  clubId: z.string(),
  name: z.string().min(1, "Fee name is required"),
  description: z.string().optional(),
  amount: z.number().int().positive("Amount must be positive"), // In pence
  currency: z.string().default("gbp"),
  dueDate: z.date(),
  category: feeCategoryEnum,
  isRecurring: z.boolean().default(false),
  createdBy: z.string(),
  createdAt: z.date().default(() => new Date()),
});

export const createFeeSchema = feeSchema.pick({
  name: true,
  description: true,
  amount: true,
  dueDate: true,
  category: true,
  isRecurring: true,
});

// Fee assignment schema - Zod validation
export const feeAssignmentSchema = z.object({
  id: z.string(),
  feeId: z.string(),
  playerId: z.string(),
  teamId: z.string(),
  status: feeAssignmentStatusEnum.default("pending"),
  amountDue: z.number().int().positive(),
  amountPaid: z.number().int().default(0),
  paidAt: z.date().nullable().optional(),
  createdAt: z.date().default(() => new Date()),
});

// Payment schema - Zod validation
export const paymentSchema = z.object({
  id: z.string(),
  feeAssignmentId: z.string().nullable().optional(),
  memberFeeAssignmentId: z.string().nullable().optional(),
  amount: z.number().int().positive(),
  provider: paymentProviderEnum,
  paymentMode: paymentModeEnum.default("test"),
  providerSessionId: z.string(),
  providerPaymentId: z.string().nullable().optional(),
  status: paymentStatusEnum.default("pending"),
  paidByUserId: z.string(),
  receiptUrl: z.string().nullable().optional(),
  refundedAmount: z.number().int().nonnegative().default(0),
  commissionBps: z.number().int().min(0).max(10000).default(0),
  platformFeeAmount: z.number().int().nonnegative().default(0),
  clubNetAmount: z.number().int().nonnegative().default(0),
  createdAt: z.date().default(() => new Date()),
});

// Season fee "type" - which default rate a player/parent is charged
export const feeTypeEnum = z.enum(["coach", "no_midweek", "midweek"]);
export type FeeType = z.infer<typeof feeTypeEnum>;

// How the season fee is paid
export const paymentOptionEnum = z.enum(["full", "installments"]);
export type PaymentOption = z.infer<typeof paymentOptionEnum>;

// Fee schedule schema - Zod validation (per club, per season defaults)
export const feeScheduleSchema = z.object({
  id: z.string(),
  clubId: z.string(),
  season: z.string().regex(/^\d{4}\/\d{2}$/, "Season must be in the format 2026/27"),
  coachFee: z.number().int().nonnegative().default(6000),
  noMidweekFee: z.number().int().nonnegative().default(25000),
  midweekFee: z.number().int().nonnegative().default(35000),
  fullPaymentDiscountPercent: z.number().int().min(0).max(100).default(10),
  installmentCount: z.number().int().positive().default(10),
  createdBy: z.string(),
  createdAt: z.date().default(() => new Date()),
  updatedAt: z.date().default(() => new Date()),
});

export const upsertFeeScheduleSchema = feeScheduleSchema.pick({
  season: true,
  coachFee: true,
  noMidweekFee: true,
  midweekFee: true,
  fullPaymentDiscountPercent: true,
  installmentCount: true,
});
export type UpsertFeeSchedule = z.infer<typeof upsertFeeScheduleSchema>;

// Fee enrollment schema - Zod validation (a player's chosen plan for a season)
export const feeEnrollmentSchema = z.object({
  id: z.string(),
  clubId: z.string(),
  season: z.string(),
  playerId: z.string(),
  teamId: z.string(),
  parentUserId: z.string(),
  feeType: feeTypeEnum,
  paymentOption: paymentOptionEnum,
  totalAmount: z.number().int().nonnegative(),
  status: z.enum(["active", "cancelled"]).default("active"),
  createdAt: z.date().default(() => new Date()),
});

export const createFeeEnrollmentSchema = z.object({
  playerId: z.string(),
  season: z.string(),
  paymentOption: paymentOptionEnum,
});
export type CreateFeeEnrollment = z.infer<typeof createFeeEnrollmentSchema>;

export const feePlanAudienceEnum = z.enum(["parent", "coach", "midweek", "custom"]);
export type FeePlanAudience = z.infer<typeof feePlanAudienceEnum>;
export const feePlanFrequencyEnum = z.enum(["once", "weekly", "monthly", "custom"]);
export const feePlanSchema = z.object({
  id: z.string(),
  clubId: z.string(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).nullable().optional(),
  audience: feePlanAudienceEnum,
  frequency: feePlanFrequencyEnum,
  amount: z.number().int().positive(),
  currency: z.string().length(3).default("gbp"),
  dueDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(36),
  targetType: z.enum(["all", "teams", "people"]).default("all"),
  targetIds: z.array(z.string()).default([]),
  active: z.boolean().default(true),
  createdBy: z.string(),
  createdAt: z.date().default(() => new Date()),
  updatedAt: z.date().default(() => new Date()),
});
export const createFeePlanSchema = feePlanSchema.pick({
  name: true,
  description: true,
  audience: true,
  frequency: true,
  amount: true,
  dueDates: true,
  targetType: true,
  targetIds: true,
});

export const mockPaymentMethodTypeEnum = z.enum(["card", "apple_pay", "google_pay", "bank_debit"]);
export const mockPaymentMethodSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: mockPaymentMethodTypeEnum,
  label: z.string().min(1).max(80),
  lastFour: z.string().regex(/^\d{4}$/).nullable().optional(),
  createdAt: z.date().default(() => new Date()),
});

export const refundRequestStatusEnum = z.enum(["pending", "approved", "rejected", "issued"]);
export const refundRequestSchema = z.object({
  id: z.string(),
  paymentId: z.string(),
  clubId: z.string(),
  requestedByUserId: z.string(),
  amount: z.number().int().positive(),
  destinationLabel: z.string().trim().min(1).max(80),
  status: refundRequestStatusEnum.default("pending"),
  handledByUserId: z.string().nullable().optional(),
  decisionNote: z.string().nullable().optional(),
  createdAt: z.date().default(() => new Date()),
  updatedAt: z.date().default(() => new Date()),
});

export const feePlans = pgTable(
  "fee_plans",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    name: varchar("name").notNull(),
    description: text("description"),
    audience: varchar("audience").notNull(),
    frequency: varchar("frequency").notNull(),
    amount: integer("amount").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("gbp"),
    dueDates: jsonb("due_dates").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    targetType: varchar("target_type").notNull().default("all"),
    targetIds: jsonb("target_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    active: boolean("active").notNull().default(true),
    createdBy: varchar("created_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_fee_plans_club").on(table.clubId),
    check("fee_plans_audience_check", sql`${table.audience} in ('parent', 'coach', 'midweek', 'custom')`),
    check("fee_plans_frequency_check", sql`${table.frequency} in ('once', 'weekly', 'monthly', 'custom')`),
    check("fee_plans_target_type_check", sql`${table.targetType} in ('all', 'teams', 'people')`),
  ],
);

// Fees table - Drizzle definition
export const fees = pgTable("fees", {
  id: varchar("id").primaryKey(),
  clubId: varchar("club_id").notNull(),
  feePlanId: varchar("fee_plan_id").references(() => feePlans.id, { onDelete: "set null" }),
  audience: varchar("audience"),
  name: varchar("name").notNull(),
  description: text("description"),
  amount: integer("amount").notNull(), // In pence (e.g., 2000 = £20.00)
  currency: varchar("currency", { length: 3 }).notNull().default("gbp"),
  dueDate: timestamp("due_date").notNull(),
  category: varchar("category").notNull(), // subscription, kit, tournament, social, other
  isRecurring: boolean("is_recurring").notNull().default(false),
  createdBy: varchar("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Fee assignments table - Links fees to players
export const feeAssignments = pgTable("fee_assignments", {
  id: varchar("id").primaryKey(),
  feeId: varchar("fee_id").notNull(),
  playerId: varchar("player_id").notNull(),
  teamId: varchar("team_id").notNull(),
  status: varchar("status").notNull().default("pending"), // pending, paid, overdue, partial, cancelled
  amountDue: integer("amount_due").notNull(),
  amountPaid: integer("amount_paid").notNull().default(0),
  paidAt: timestamp("paid_at"),
  // Season fee plan tracking (populated when generated from a fee enrollment)
  season: varchar("season"),
  enrollmentId: varchar("enrollment_id"),
  installmentNumber: integer("installment_number"),
  lastReminderSentAt: timestamp("last_reminder_sent_at"),
  reminderCount: integer("reminder_count").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const memberFeeAssignments = pgTable(
  "member_fee_assignments",
  {
    id: varchar("id").primaryKey(),
    feeId: varchar("fee_id").notNull().references(() => fees.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status").notNull().default("pending"),
    amountDue: integer("amount_due").notNull(),
    amountPaid: integer("amount_paid").notNull().default(0),
    paidAt: timestamp("paid_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_member_fee_assignments_user").on(table.userId),
    index("IDX_member_fee_assignments_club").on(table.clubId),
    index("IDX_member_fee_assignments_fee").on(table.feeId),
    check("member_fee_assignment_status_check", sql`${table.status} in ('pending', 'paid', 'overdue', 'partial', 'cancelled')`),
  ],
);

// Fee schedules table - Per-season default fee amounts set by club admins
export const feeSchedules = pgTable("fee_schedules", {
  id: varchar("id").primaryKey(),
  clubId: varchar("club_id").notNull(),
  season: varchar("season").notNull(), // e.g. "2026/27"
  coachFee: integer("coach_fee").notNull().default(6000), // £60.00 - parent who is also a coach
  noMidweekFee: integer("no_midweek_fee").notNull().default(25000), // £250.00 - team without mid-week training
  midweekFee: integer("midweek_fee").notNull().default(35000), // £350.00 - team with mid-week training
  fullPaymentDiscountPercent: integer("full_payment_discount_percent").notNull().default(10),
  installmentCount: integer("installment_count").notNull().default(10), // total "units" spread over the season
  createdBy: varchar("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Fee enrollments table - A player's chosen fee plan for a season
export const feeEnrollments = pgTable("fee_enrollments", {
  id: varchar("id").primaryKey(),
  clubId: varchar("club_id").notNull(),
  season: varchar("season").notNull(),
  playerId: varchar("player_id").notNull(),
  teamId: varchar("team_id").notNull(),
  parentUserId: varchar("parent_user_id").notNull(),
  feeType: varchar("fee_type").notNull(), // coach, no_midweek, midweek
  paymentOption: varchar("payment_option").notNull(), // full, installments
  totalAmount: integer("total_amount").notNull(),
  status: varchar("status").notNull().default("active"), // active, cancelled
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Payments table - Individual payment transactions
export const payments = pgTable("payments", {
  id: varchar("id").primaryKey(),
  feeAssignmentId: varchar("fee_assignment_id"),
  memberFeeAssignmentId: varchar("member_fee_assignment_id").references(() => memberFeeAssignments.id, { onDelete: "set null" }),
  membershipSubscriptionId: varchar("membership_subscription_id"),
  kitOrderId: varchar("kit_order_id"),
  amount: integer("amount").notNull(), // In pence
  provider: varchar("provider").notNull(), // stripe, sumup, manual
  paymentMode: varchar("payment_mode").$type<PaymentMode>().notNull().default("test"),
  providerSessionId: varchar("provider_session_id").notNull(),
  providerPaymentId: varchar("provider_payment_id"),
  stripeAccountId: varchar("stripe_account_id"),
  chargeType: varchar("charge_type"),
  status: varchar("status").notNull().default("pending"), // pending, succeeded, failed, refunded
  paidByUserId: varchar("paid_by_user_id").notNull(),
  receiptUrl: varchar("receipt_url"),
  refundedAmount: integer("refunded_amount").notNull().default(0),
  commissionBps: integer("commission_bps").notNull().default(0),
  platformFeeAmount: integer("platform_fee_amount").notNull().default(0),
  clubNetAmount: integer("club_net_amount").notNull().default(0),
  stripeProcessingFeeAmount: integer("stripe_processing_fee_amount").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  check("payments_assignment_target_check", sql`(
    (${table.feeAssignmentId} is not null)::int
    + (${table.memberFeeAssignmentId} is not null)::int
    + (${table.membershipSubscriptionId} is not null)::int
    + (${table.kitOrderId} is not null)::int
  ) = 1`),
  check("payments_commission_bps_check", sql`${table.commissionBps} >= 0 and ${table.commissionBps} <= 10000`),
  check("payments_mode_check", sql`${table.paymentMode} in ('test', 'live')`),
  check("payments_charge_type_check", sql`${table.chargeType} is null or ${table.chargeType} in ('direct', 'destination')`),
  check("payments_stripe_fee_check", sql`${table.stripeProcessingFeeAmount} >= 0`),
]);

export const mockPaymentMethods = pgTable(
  "mock_payment_methods",
  {
    id: varchar("id").primaryKey(),
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: varchar("type").notNull(),
    label: varchar("label").notNull(),
    lastFour: varchar("last_four", { length: 4 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_mock_payment_methods_user").on(table.userId),
    check("mock_payment_method_type_check", sql`${table.type} in ('card', 'apple_pay', 'google_pay', 'bank_debit')`),
    check("mock_payment_method_last_four_check", sql`${table.lastFour} is null or ${table.lastFour} ~ '^[0-9]{4}$'`),
  ],
);

export const refundRequests = pgTable(
  "refund_requests",
  {
    id: varchar("id").primaryKey(),
    paymentId: varchar("payment_id").notNull().references(() => payments.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    requestedByUserId: varchar("requested_by_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    destinationLabel: varchar("destination_label").notNull(),
    providerRefundId: varchar("provider_refund_id"),
    status: varchar("status").notNull().default("pending"),
    handledByUserId: varchar("handled_by_user_id").references(() => users.id, { onDelete: "set null" }),
    decisionNote: text("decision_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_refund_requests_club").on(table.clubId),
    index("IDX_refund_requests_payment").on(table.paymentId),
    check("refund_requests_status_check", sql`${table.status} in ('pending', 'approved', 'rejected', 'issued')`),
  ],
);

// Insert schemas
export const insertUserSchema = createInsertSchema(users).omit({ createdAt: true });
export const insertClubSchema = createInsertSchema(clubs).omit({ createdAt: true });
export const insertTeamSchema = createInsertSchema(teams).omit({ createdAt: true });
export const insertPlayerSchema = createInsertSchema(players).omit({ createdAt: true });
export const insertPlayerGuardianSchema = createInsertSchema(playerGuardians).omit({ createdAt: true });
export const insertEventSchema = createInsertSchema(events).omit({ createdAt: true });
export const insertPostSchema = createInsertSchema(posts).omit({ createdAt: true });
export const insertMatchResultSchema = createInsertSchema(matchResults).omit({ createdAt: true });
export const insertFeeSchema = createInsertSchema(fees).omit({ createdAt: true });
export const insertFeeAssignmentSchema = createInsertSchema(feeAssignments).omit({ createdAt: true });
export const insertPaymentSchema = createInsertSchema(payments).omit({ createdAt: true });
export const insertFeeScheduleSchema = createInsertSchema(feeSchedules).omit({ createdAt: true, updatedAt: true });
export const insertFeeEnrollmentSchema = createInsertSchema(feeEnrollments).omit({ createdAt: true });
export const insertClubMembershipSchema = createInsertSchema(clubMemberships);
export const insertClubManagerApplicationSchema = createInsertSchema(clubManagerApplications).omit({ createdAt: true });
export const createTrialistRequestSchema = z.object({
  email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
});
export const reviewTrialistRequestSchema = z.object({
  decision: z.enum(["approve", "reject"]),
});
export const insertFeePlanSchema = createInsertSchema(feePlans).omit({ createdAt: true, updatedAt: true });
export const insertMemberFeeAssignmentSchema = createInsertSchema(memberFeeAssignments).omit({ createdAt: true });
export const insertMockPaymentMethodSchema = createInsertSchema(mockPaymentMethods).omit({ createdAt: true });
export const insertRefundRequestSchema = createInsertSchema(refundRequests).omit({ createdAt: true, updatedAt: true });

export const membershipStatusEnum = z.enum(["trialist", "full_member"]);
export type MembershipStatus = z.infer<typeof membershipStatusEnum>;
export const registrationStatusEnum = z.enum(["draft", "in_progress", "ready", "promoted"]);
export type RegistrationStatus = z.infer<typeof registrationStatusEnum>;
export const consentResponseEnum = z.enum(["accepted", "declined"]);
export type ConsentResponseValue = z.infer<typeof consentResponseEnum>;

export const playerRegistrations = pgTable(
  "player_registrations",
  {
    id: varchar("id").primaryKey(),
    playerId: varchar("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
    membershipStatus: varchar("membership_status").$type<MembershipStatus>().notNull().default("trialist"),
    registrationStatus: varchar("registration_status").$type<RegistrationStatus>().notNull().default("draft"),
    draftPayload: jsonb("draft_payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    trialStartedAt: timestamp("trial_started_at").notNull().defaultNow(),
    trialExpiresAt: timestamp("trial_expires_at"),
    promotedBy: varchar("promoted_by").references(() => users.id, { onDelete: "set null" }),
    promotedAt: timestamp("promoted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_player_registrations_player").on(table.playerId),
    index("IDX_player_registrations_club").on(table.clubId),
    index("IDX_player_registrations_team").on(table.teamId),
    check("player_registrations_membership_check", sql`${table.membershipStatus} in ('trialist', 'full_member')`),
    check("player_registrations_status_check", sql`${table.registrationStatus} in ('draft', 'in_progress', 'ready', 'promoted')`),
  ],
);

export const paymentWaivers = pgTable(
  "payment_waivers",
  {
    id: varchar("id").primaryKey(),
    playerId: varchar("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    authorisedBy: varchar("authorised_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_payment_waivers_player").on(table.playerId),
    index("IDX_payment_waivers_club").on(table.clubId),
  ],
);

export const clubPolicies = pgTable(
  "club_policies",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    programme: varchar("programme"),
    title: varchar("title").notNull(),
    required: boolean("required").notNull().default(true),
    currentVersion: integer("current_version").notNull().default(1),
    createdBy: varchar("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_club_policies_club").on(table.clubId),
  ],
);

export const clubPolicyVersions = pgTable(
  "club_policy_versions",
  {
    id: varchar("id").primaryKey(),
    policyId: varchar("policy_id").notNull().references(() => clubPolicies.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    body: text("body").notNull(),
    publishedBy: varchar("published_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    publishedAt: timestamp("published_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_club_policy_versions_policy_version").on(table.policyId, table.version),
  ],
);

export const policyResponses = pgTable(
  "policy_responses",
  {
    id: varchar("id").primaryKey(),
    playerId: varchar("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    policyId: varchar("policy_id").notNull().references(() => clubPolicies.id, { onDelete: "cascade" }),
    policyVersionId: varchar("policy_version_id").notNull().references(() => clubPolicyVersions.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    guardianUserId: varchar("guardian_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    response: varchar("response").$type<ConsentResponseValue>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_policy_responses_player").on(table.playerId),
    index("IDX_policy_responses_policy").on(table.policyId),
    index("IDX_policy_responses_club").on(table.clubId),
    check("policy_responses_response_check", sql`${table.response} in ('accepted', 'declined')`),
  ],
);

export const createClubPolicySchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(20000),
  required: z.boolean(),
  programme: z.string().trim().max(80).optional().nullable(),
});
export const publishClubPolicyVersionSchema = z.object({
  body: z.string().trim().min(1).max(20000),
  required: z.boolean().optional(),
  title: z.string().trim().min(1).max(160).optional(),
});
export const consentResponseRequestSchema = z.object({
  policyId: z.string().min(1),
  response: consentResponseEnum,
});
export const startPlayerRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(200),
  dateOfBirth: z.coerce.date().refine((date) => date <= new Date(), "Date of birth cannot be in the future"),
  teamCode: z.string().trim().min(1).max(40),
});

export const registrationDraftSchema = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  dateOfBirth: z.string().optional(),
  faNumber: z.string().optional(),
  streetAddress1: z.string().optional(),
  streetAddress2: z.string().optional(),
  streetAddress3: z.string().optional(),
  streetAddress4: z.string().optional(),
  townCity: z.string().optional(),
  countyRegion: z.string().optional(),
  postCode: z.string().optional(),
  country: z.string().optional(),
  additionalRequirements: z.string().optional(),
  declaredLearningDisability: z.string().optional(),
  additionalInformation: z.string().optional(),
  doctorName: z.string().optional(),
  doctorPhone: z.string().optional(),
  doctorAddress: z.string().optional(),
  emergencyContacts: z.array(emergencyContactSchema.partial()).optional(),
});
export const paymentWaiverRequestSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export const trialExpirySettingsSchema = z.object({
  trialExpiryDays: z.number().int().positive().nullable(),
});

export const squadNumberStatusEnum = z.enum(["requested", "reserved", "approved", "rejected", "released"]);
export type SquadNumberStatus = z.infer<typeof squadNumberStatusEnum>;

export const squadNumberAllocations = pgTable(
  "squad_number_allocations",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
    playerId: varchar("player_id").references(() => players.id, { onDelete: "cascade" }),
    season: varchar("season").notNull(),
    number: integer("number").notNull(),
    status: varchar("status").$type<SquadNumberStatus>().notNull(),
    requestedBy: varchar("requested_by").references(() => users.id, { onDelete: "set null" }),
    reviewedBy: varchar("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_squad_number_allocations_team_season").on(table.teamId, table.season),
    index("IDX_squad_number_allocations_player").on(table.playerId),
    index("IDX_squad_number_allocations_club").on(table.clubId),
    uniqueIndex("IDX_squad_number_active_number")
      .on(table.teamId, table.season, table.number)
      .where(sql`${table.status} in ('requested', 'reserved', 'approved')`),
    uniqueIndex("IDX_squad_number_active_player")
      .on(table.teamId, table.season, table.playerId)
      .where(sql`${table.playerId} is not null and ${table.status} in ('requested', 'reserved', 'approved')`),
    check("squad_number_allocations_status_check", sql`${table.status} in ('requested', 'reserved', 'approved', 'rejected', 'released')`),
    check("squad_number_allocations_number_check", sql`${table.number} > 0`),
  ],
);

export const squadNumberHistory = pgTable(
  "squad_number_history",
  {
    id: varchar("id").primaryKey(),
    allocationId: varchar("allocation_id").notNull().references(() => squadNumberAllocations.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
    playerId: varchar("player_id").references(() => players.id, { onDelete: "set null" }),
    season: varchar("season").notNull(),
    fromNumber: integer("from_number"),
    toNumber: integer("to_number"),
    fromStatus: varchar("from_status"),
    toStatus: varchar("to_status").notNull(),
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_squad_number_history_allocation").on(table.allocationId),
    index("IDX_squad_number_history_team_season").on(table.teamId, table.season),
  ],
);

export const kitCatalogueItems = pgTable(
  "kit_catalogue_items",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    name: varchar("name").notNull(),
    description: text("description"),
    imageUrl: text("image_url"),
    pricePence: integer("price_pence").notNull(),
    fulfilmentMode: varchar("fulfilment_mode").$type<"stock" | "made_to_order">().notNull(),
    allowInitials: boolean("allow_initials").notNull().default(false),
    allowName: boolean("allow_name").notNull().default(false),
    allowSquadNumber: boolean("allow_squad_number").notNull().default(false),
    status: varchar("status").$type<"active" | "archived">().notNull().default("active"),
    createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_kit_catalogue_items_club_status").on(table.clubId, table.status),
    check("kit_catalogue_items_price_check", sql`${table.pricePence} >= 0`),
    check("kit_catalogue_items_mode_check", sql`${table.fulfilmentMode} in ('stock', 'made_to_order')`),
    check("kit_catalogue_items_status_check", sql`${table.status} in ('active', 'archived')`),
  ],
);

export const kitCatalogueVariants = pgTable(
  "kit_catalogue_variants",
  {
    id: varchar("id").primaryKey(),
    itemId: varchar("item_id").notNull().references(() => kitCatalogueItems.id, { onDelete: "cascade" }),
    sizeLabel: varchar("size_label").notNull(),
    stockQuantity: integer("stock_quantity"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_kit_catalogue_variants_item_size").on(table.itemId, table.sizeLabel),
    check("kit_catalogue_variants_stock_check", sql`${table.stockQuantity} is null or ${table.stockQuantity} >= 0`),
  ],
);

export const kitBaskets = pgTable(
  "kit_baskets",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    parentUserId: varchar("parent_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    playerId: varchar("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_kit_baskets_parent_player").on(table.parentUserId, table.playerId),
  ],
);

export const kitBasketLines = pgTable(
  "kit_basket_lines",
  {
    id: varchar("id").primaryKey(),
    basketId: varchar("basket_id").notNull().references(() => kitBaskets.id, { onDelete: "cascade" }),
    itemId: varchar("item_id").notNull().references(() => kitCatalogueItems.id, { onDelete: "restrict" }),
    variantId: varchar("variant_id").notNull().references(() => kitCatalogueVariants.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    initials: varchar("initials"),
    personalisedName: varchar("personalised_name"),
    squadNumber: integer("squad_number"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_kit_basket_lines_basket").on(table.basketId),
    check("kit_basket_lines_quantity_check", sql`${table.quantity} > 0`),
  ],
);

export const kitOrders = pgTable(
  "kit_orders",
  {
    id: varchar("id").primaryKey(),
    orderRef: varchar("order_ref").notNull(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "restrict" }),
    parentUserId: varchar("parent_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    playerId: varchar("player_id").notNull().references(() => players.id, { onDelete: "restrict" }),
    teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "restrict" }),
    paymentStatus: varchar("payment_status").$type<"pending_payment" | "paid" | "cancelled" | "refunded">().notNull().default("pending_payment"),
    fulfilmentStatus: varchar("fulfilment_status").$type<"none" | "awaiting_fulfilment" | "sent_to_supplier" | "ready_for_collection" | "dispatched" | "completed" | "cancelled">().notNull().default("none"),
    totalPence: integer("total_pence").notNull(),
    amountPaidPence: integer("amount_paid_pence").notNull().default(0),
    idempotencyKey: varchar("idempotency_key").notNull(),
    paidAt: timestamp("paid_at"),
    cancelledAt: timestamp("cancelled_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_kit_orders_club_ref").on(table.clubId, table.orderRef),
    uniqueIndex("IDX_kit_orders_parent_idempotency").on(table.parentUserId, table.idempotencyKey),
    index("IDX_kit_orders_club_status").on(table.clubId, table.paymentStatus, table.fulfilmentStatus),
    index("IDX_kit_orders_parent").on(table.parentUserId, table.createdAt),
    check("kit_orders_total_check", sql`${table.totalPence} >= 0`),
    check("kit_orders_paid_check", sql`${table.amountPaidPence} >= 0`),
    check("kit_orders_payment_status_check", sql`${table.paymentStatus} in ('pending_payment', 'paid', 'cancelled', 'refunded')`),
    check("kit_orders_fulfilment_status_check", sql`${table.fulfilmentStatus} in ('none', 'awaiting_fulfilment', 'sent_to_supplier', 'ready_for_collection', 'dispatched', 'completed', 'cancelled')`),
  ],
);

export const kitOrderLines = pgTable(
  "kit_order_lines",
  {
    id: varchar("id").primaryKey(),
    orderId: varchar("order_id").notNull().references(() => kitOrders.id, { onDelete: "cascade" }),
    itemId: varchar("item_id").references(() => kitCatalogueItems.id, { onDelete: "set null" }),
    variantId: varchar("variant_id").references(() => kitCatalogueVariants.id, { onDelete: "set null" }),
    itemName: varchar("item_name").notNull(),
    itemDescription: text("item_description"),
    sizeLabel: varchar("size_label").notNull(),
    quantity: integer("quantity").notNull(),
    unitPricePence: integer("unit_price_pence").notNull(),
    lineTotalPence: integer("line_total_pence").notNull(),
    fulfilmentMode: varchar("fulfilment_mode").$type<"stock" | "made_to_order">().notNull(),
    initials: varchar("initials"),
    personalisedName: varchar("personalised_name"),
    squadNumber: integer("squad_number"),
    squadAllocationId: varchar("squad_allocation_id").references(() => squadNumberAllocations.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_kit_order_lines_order").on(table.orderId),
    check("kit_order_lines_quantity_check", sql`${table.quantity} > 0`),
    check("kit_order_lines_price_check", sql`${table.unitPricePence} >= 0 and ${table.lineTotalPence} >= 0`),
  ],
);

export const kitOrderStatusHistory = pgTable(
  "kit_order_status_history",
  {
    id: varchar("id").primaryKey(),
    orderId: varchar("order_id").notNull().references(() => kitOrders.id, { onDelete: "cascade" }),
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    fromPaymentStatus: varchar("from_payment_status"),
    toPaymentStatus: varchar("to_payment_status").notNull(),
    fromFulfilmentStatus: varchar("from_fulfilment_status"),
    toFulfilmentStatus: varchar("to_fulfilment_status").notNull(),
    note: varchar("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_kit_order_status_history_order").on(table.orderId, table.createdAt),
  ],
);

export const kitCatalogueItemInputSchema = z.object({
  clubId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(2000).optional().nullable(),
  imageUrl: z.string().trim().max(200000).optional().nullable(),
  pricePence: z.number().int().nonnegative(),
  fulfilmentMode: z.enum(["stock", "made_to_order"]),
  allowInitials: z.boolean().default(false),
  allowName: z.boolean().default(false),
  allowSquadNumber: z.boolean().default(false),
  variants: z.array(z.object({
    sizeLabel: z.string().trim().min(1).max(20),
    stockQuantity: z.number().int().nonnegative().nullable().optional(),
  })).min(1).max(20),
});
export const kitCatalogueItemUpdateSchema = kitCatalogueItemInputSchema.omit({ clubId: true, variants: true }).partial().extend({
  variants: kitCatalogueItemInputSchema.shape.variants.optional(),
});
export const kitBasketLineSchema = z.object({
  playerId: z.string().min(1),
  itemId: z.string().min(1),
  variantId: z.string().min(1),
  quantity: z.number().int().positive().max(20).default(1),
  personalisation: z.object({
    initials: z.string().trim().max(4).optional().nullable(),
    name: z.string().trim().max(24).optional().nullable(),
    squadNumber: z.number().int().positive().optional().nullable(),
  }).optional(),
});
export const kitCheckoutSchema = z.object({
  playerId: z.string().min(1),
  idempotencyKey: z.string().trim().min(8).max(80),
});
export const kitMockPaySchema = z.object({
  outcome: z.enum(["success", "failure"]).default("success"),
});
export const kitFulfilmentUpdateSchema = z.object({
  fulfilmentStatus: z.enum(["sent_to_supplier", "ready_for_collection", "dispatched", "completed", "cancelled"]),
});
export const kitStaffOrderQuerySchema = z.object({
  clubId: z.string().min(1).optional(),
  teamId: z.string().min(1).optional(),
  status: z.string().min(1).optional(),
  playerId: z.string().min(1).optional(),
});

export const squadNumberRequestSchema = z.object({
  number: z.number().int().positive(),
  season: z.string().regex(/^\d{4}\/\d{2}$/).optional(),
});
export const squadNumberReserveSchema = z.object({
  number: z.number().int().positive(),
  playerId: z.string().min(1).optional().nullable(),
  season: z.string().regex(/^\d{4}\/\d{2}$/).optional(),
  notes: z.string().trim().max(500).optional(),
});
export const squadNumberAmendSchema = z.object({
  number: z.number().int().positive(),
});
export const squadNumberAssignSchema = z.object({
  playerId: z.string().min(1),
});
export const squadNumberCarryOverSchema = z.object({
  season: z.string().regex(/^\d{4}\/\d{2}$/).optional(),
});
export const squadNumberRangeSchema = z.object({
  min: z.number().int().positive(),
  max: z.number().int().positive(),
}).refine((value) => value.max >= value.min, {
  message: "Maximum squad number must be at least the minimum",
  path: ["max"],
});

export const membershipBenefitSchema = z.object({
  key: z.string().trim().min(1).max(80).regex(/^[a-z0-9_]+$/, "Benefit keys must use lowercase letters, numbers, or underscores"),
  label: z.string().trim().min(1).max(120),
});
export type MembershipBenefitRecord = z.infer<typeof membershipBenefitSchema>;

export const membershipBillingFrequencyEnum = z.enum(["monthly", "termly", "annual", "one_off"]);
export type MembershipBillingFrequency = z.infer<typeof membershipBillingFrequencyEnum>;
export const membershipPackageStatusEnum = z.enum(["draft", "published", "archived"]);
export type MembershipPackageStatus = z.infer<typeof membershipPackageStatusEnum>;
export const membershipSubscriptionStatusEnum = z.enum(["active", "paused", "cancel_pending", "cancelled"]);
export type MembershipSubscriptionStatus = z.infer<typeof membershipSubscriptionStatusEnum>;

export const membershipPackages = pgTable(
  "membership_packages",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    programme: varchar("programme"),
    status: varchar("status").$type<MembershipPackageStatus>().notNull().default("draft"),
    currentVersion: integer("current_version").notNull().default(1),
    createdBy: varchar("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_membership_packages_club").on(table.clubId),
    index("IDX_membership_packages_club_status").on(table.clubId, table.status),
    check("membership_packages_status_check", sql`${table.status} in ('draft', 'published', 'archived')`),
    check("membership_packages_version_check", sql`${table.currentVersion} > 0`),
  ],
);

export const membershipPackageVersions = pgTable(
  "membership_package_versions",
  {
    id: varchar("id").primaryKey(),
    packageId: varchar("package_id").notNull().references(() => membershipPackages.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: varchar("title").notNull(),
    description: text("description"),
    benefits: jsonb("benefits").$type<MembershipBenefitRecord[]>().notNull().default(sql`'[]'::jsonb`),
    billingFrequency: varchar("billing_frequency").$type<MembershipBillingFrequency>().notNull(),
    recurringPricePence: integer("recurring_price_pence").notNull(),
    initialFeePence: integer("initial_fee_pence").notNull().default(0),
    noticePeriodDays: integer("notice_period_days").notNull().default(30),
    allowPause: boolean("allow_pause").notNull().default(true),
    allowCancel: boolean("allow_cancel").notNull().default(true),
    allowChange: boolean("allow_change").notNull().default(true),
    createdBy: varchar("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_membership_package_versions_package_version").on(table.packageId, table.version),
    check("membership_package_versions_frequency_check", sql`${table.billingFrequency} in ('monthly', 'termly', 'annual', 'one_off')`),
    check("membership_package_versions_price_check", sql`${table.recurringPricePence} > 0`),
    check("membership_package_versions_initial_fee_check", sql`${table.initialFeePence} >= 0`),
    check("membership_package_versions_notice_check", sql`${table.noticePeriodDays} >= 0`),
  ],
);

export const membershipBoltOns = pgTable(
  "membership_bolt_ons",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    packageId: varchar("package_id").references(() => membershipPackages.id, { onDelete: "set null" }),
    status: varchar("status").$type<MembershipPackageStatus>().notNull().default("draft"),
    currentVersion: integer("current_version").notNull().default(1),
    createdBy: varchar("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_membership_bolt_ons_club").on(table.clubId),
    index("IDX_membership_bolt_ons_package").on(table.packageId),
    check("membership_bolt_ons_status_check", sql`${table.status} in ('draft', 'published', 'archived')`),
  ],
);

export const membershipBoltOnVersions = pgTable(
  "membership_bolt_on_versions",
  {
    id: varchar("id").primaryKey(),
    boltOnId: varchar("bolt_on_id").notNull().references(() => membershipBoltOns.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: varchar("title").notNull(),
    description: text("description"),
    entitlementKeys: jsonb("entitlement_keys").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    benefits: jsonb("benefits").$type<MembershipBenefitRecord[]>().notNull().default(sql`'[]'::jsonb`),
    billingFrequency: varchar("billing_frequency").$type<MembershipBillingFrequency>().notNull(),
    pricePence: integer("price_pence").notNull(),
    createdBy: varchar("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_membership_bolt_on_versions_bolt_on_version").on(table.boltOnId, table.version),
    check("membership_bolt_on_versions_frequency_check", sql`${table.billingFrequency} in ('monthly', 'termly', 'annual', 'one_off')`),
    check("membership_bolt_on_versions_price_check", sql`${table.pricePence} > 0`),
  ],
);

export const membershipSubscriptions = pgTable(
  "membership_subscriptions",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    playerId: varchar("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    parentUserId: varchar("parent_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    packageId: varchar("package_id").notNull().references(() => membershipPackages.id, { onDelete: "restrict" }),
    packageVersionId: varchar("package_version_id").notNull().references(() => membershipPackageVersions.id, { onDelete: "restrict" }),
    packageVersion: integer("package_version").notNull(),
    purchasedTitle: varchar("purchased_title").notNull(),
    purchasedDescription: text("purchased_description"),
    purchasedProgramme: varchar("purchased_programme"),
    purchasedBenefits: jsonb("purchased_benefits").$type<MembershipBenefitRecord[]>().notNull().default(sql`'[]'::jsonb`),
    purchasedBillingFrequency: varchar("purchased_billing_frequency").$type<MembershipBillingFrequency>().notNull(),
    purchasedRecurringPricePence: integer("purchased_recurring_price_pence").notNull(),
    purchasedInitialFeePence: integer("purchased_initial_fee_pence").notNull().default(0),
    purchasedNoticePeriodDays: integer("purchased_notice_period_days").notNull().default(30),
    purchasedAllowPause: boolean("purchased_allow_pause").notNull().default(true),
    purchasedAllowCancel: boolean("purchased_allow_cancel").notNull().default(true),
    purchasedAllowChange: boolean("purchased_allow_change").notNull().default(true),
    status: varchar("status").$type<MembershipSubscriptionStatus>().notNull().default("active"),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    pausedAt: timestamp("paused_at"),
    cancelRequestedAt: timestamp("cancel_requested_at"),
    cancelEffectiveAt: timestamp("cancel_effective_at"),
    endedAt: timestamp("ended_at"),
    replacedBySubscriptionId: varchar("replaced_by_subscription_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_membership_subscriptions_player").on(table.playerId),
    index("IDX_membership_subscriptions_club").on(table.clubId),
    index("IDX_membership_subscriptions_parent").on(table.parentUserId),
    uniqueIndex("IDX_membership_subscriptions_current_player")
      .on(table.playerId)
      .where(sql`${table.status} in ('active', 'paused', 'cancel_pending')`),
    check("membership_subscriptions_status_check", sql`${table.status} in ('active', 'paused', 'cancel_pending', 'cancelled')`),
    check("membership_subscriptions_price_check", sql`${table.purchasedRecurringPricePence} > 0`),
  ],
);

export const membershipSubscriptionBoltOns = pgTable(
  "membership_subscription_bolt_ons",
  {
    id: varchar("id").primaryKey(),
    subscriptionId: varchar("subscription_id").notNull().references(() => membershipSubscriptions.id, { onDelete: "cascade" }),
    boltOnId: varchar("bolt_on_id").notNull().references(() => membershipBoltOns.id, { onDelete: "restrict" }),
    boltOnVersionId: varchar("bolt_on_version_id").notNull().references(() => membershipBoltOnVersions.id, { onDelete: "restrict" }),
    purchasedTitle: varchar("purchased_title").notNull(),
    purchasedEntitlementKeys: jsonb("purchased_entitlement_keys").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    purchasedBenefits: jsonb("purchased_benefits").$type<MembershipBenefitRecord[]>().notNull().default(sql`'[]'::jsonb`),
    purchasedPricePence: integer("purchased_price_pence").notNull(),
    purchasedBillingFrequency: varchar("purchased_billing_frequency").$type<MembershipBillingFrequency>().notNull(),
    status: varchar("status").$type<"active" | "cancelled">().notNull().default("active"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_membership_subscription_bolt_ons_subscription").on(table.subscriptionId),
    check("membership_subscription_bolt_ons_status_check", sql`${table.status} in ('active', 'cancelled')`),
  ],
);

export const membershipPaymentScheduleItems = pgTable(
  "membership_payment_schedule_items",
  {
    id: varchar("id").primaryKey(),
    subscriptionId: varchar("subscription_id").notNull().references(() => membershipSubscriptions.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    playerId: varchar("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    kind: varchar("kind").$type<"initial" | "recurring" | "bolt_on">().notNull(),
    description: varchar("description").notNull(),
    amountPence: integer("amount_pence").notNull(),
    amountPaidPence: integer("amount_paid_pence").notNull().default(0),
    dueDate: timestamp("due_date").notNull(),
    status: varchar("status").$type<"pending" | "paid" | "overdue" | "cancelled">().notNull().default("pending"),
    lastFailureAt: timestamp("last_failure_at"),
    lastFailureMessage: varchar("last_failure_message"),
    lastReminderSentAt: timestamp("last_reminder_sent_at"),
    reminderCount: integer("reminder_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_membership_payment_schedule_subscription").on(table.subscriptionId),
    index("IDX_membership_payment_schedule_player").on(table.playerId),
    index("IDX_membership_payment_schedule_club").on(table.clubId),
    check("membership_payment_schedule_kind_check", sql`${table.kind} in ('initial', 'recurring', 'bolt_on')`),
    check("membership_payment_schedule_status_check", sql`${table.status} in ('pending', 'paid', 'overdue', 'cancelled')`),
    check("membership_payment_schedule_amount_check", sql`${table.amountPence} > 0`),
    check("membership_payment_schedule_paid_check", sql`${table.amountPaidPence} >= 0 and ${table.amountPaidPence} <= ${table.amountPence}`),
    check("membership_payment_schedule_reminder_check", sql`${table.reminderCount} >= 0`),
  ],
);

export const membershipPaymentAllocations = pgTable(
  "membership_payment_allocations",
  {
    id: varchar("id").primaryKey(),
    paymentId: varchar("payment_id").notNull().references(() => payments.id, { onDelete: "cascade" }),
    scheduleItemId: varchar("schedule_item_id").notNull().references(() => membershipPaymentScheduleItems.id, { onDelete: "restrict" }),
    amountPence: integer("amount_pence").notNull(),
    appliedAt: timestamp("applied_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_membership_payment_allocations_payment_item").on(table.paymentId, table.scheduleItemId),
    index("IDX_membership_payment_allocations_item").on(table.scheduleItemId),
    check("membership_payment_allocations_amount_check", sql`${table.amountPence} > 0`),
  ],
);

export const membershipSavedPaymentMethods = pgTable(
  "membership_saved_payment_methods",
  {
    id: varchar("id").primaryKey(),
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    mode: varchar("mode").$type<PaymentMode>().notNull(),
    stripeAccountId: varchar("stripe_account_id").notNull(),
    stripeCustomerId: varchar("stripe_customer_id").notNull(),
    stripePaymentMethodId: varchar("stripe_payment_method_id"),
    consentGranted: boolean("consent_granted").notNull().default(false),
    consentedAt: timestamp("consented_at"),
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_membership_saved_payment_methods_user_club_mode").on(table.userId, table.clubId, table.mode),
    check("membership_saved_payment_methods_mode_check", sql`${table.mode} in ('test', 'live')`),
  ],
);

export const createMembershipPackageSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  programme: z.string().trim().max(80).optional().nullable(),
  benefits: z.array(membershipBenefitSchema).max(30).default([]),
  billingFrequency: membershipBillingFrequencyEnum,
  recurringPricePence: z.number().int().positive(),
  initialFeePence: z.number().int().nonnegative().default(0),
  noticePeriodDays: z.number().int().nonnegative().max(365).default(30),
  allowPause: z.boolean().default(true),
  allowCancel: z.boolean().default(true),
  allowChange: z.boolean().default(true),
});
export const updateMembershipPackageSchema = createMembershipPackageSchema;
export const createMembershipBoltOnSchema = z.object({
  packageId: z.string().min(1).optional().nullable(),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  entitlementKeys: z.array(z.string().trim().min(1).max(80).regex(/^[a-z0-9_]+$/)).min(1).max(20),
  benefits: z.array(membershipBenefitSchema).max(20).default([]),
  billingFrequency: membershipBillingFrequencyEnum,
  pricePence: z.number().int().positive(),
});
export const updateMembershipBoltOnSchema = createMembershipBoltOnSchema;
export const membershipSelectionSchema = z.object({
  packageId: z.string().min(1),
  boltOnIds: z.array(z.string().min(1)).max(20).default([]),
});
export const membershipChangeSchema = membershipSelectionSchema;
export const membershipPayFirstSchema = z.object({
  amountPence: z.number().int().positive().optional(),
  saveForLater: z.boolean().default(false),
  consentToFutureCharges: z.boolean().default(false),
});
export const membershipSavedCardSetupSchema = z.object({
  clubId: z.string().min(1),
  consentToFutureCharges: z.literal(true),
});
export const membershipSavedCardConfirmSchema = z.object({
  clubId: z.string().min(1),
  setupIntentId: z.string().min(1),
});
export const membershipCollectDueSchema = z.object({
  clubId: z.string().min(1).optional(),
});
export const membershipEntitlementGatesSchema = z.object({
  gates: z.record(z.string().trim().min(1).max(80), z.string().trim().min(1).max(80).regex(/^[a-z0-9_]+$/)),
});
export const membershipMockPaySchema = z.object({
  outcome: z.enum(["success", "failure"]).default("success"),
  amountPence: z.number().int().positive().optional(),
});

export const adminReportTypeEnum = z.enum(["members", "registrations", "squad_numbers", "fees", "kit_orders"]);
export type AdminReportType = z.infer<typeof adminReportTypeEnum>;
export const adminFieldScopeEnum = z.enum(["general", "finance", "welfare"]);
export type AdminFieldScope = z.infer<typeof adminFieldScopeEnum>;

export const adminDashboardQuerySchema = z.object({
  clubId: z.string().min(1).optional(),
  teamId: z.string().min(1).optional(),
  programme: z.string().trim().min(1).max(80).optional(),
  season: z.string().regex(/^\d{4}\/\d{2}$/).optional(),
});
export type AdminDashboardQuery = z.infer<typeof adminDashboardQuerySchema>;

export const adminExportQuerySchema = adminDashboardQuerySchema.extend({
  report: adminReportTypeEnum,
  fieldScope: adminFieldScopeEnum.optional(),
});
export type AdminExportQuery = z.infer<typeof adminExportQuerySchema>;

export const adminExportAudits = pgTable(
  "admin_export_audits",
  {
    id: varchar("id").primaryKey(),
    actorUserId: varchar("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    reportType: varchar("report_type").$type<AdminReportType>().notNull(),
    fieldScope: varchar("field_scope").$type<AdminFieldScope>().notNull(),
    filters: jsonb("filters").$type<Record<string, string | null>>().notNull().default(sql`'{}'::jsonb`),
    rowCount: integer("row_count").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_admin_export_audits_club").on(table.clubId, table.createdAt),
    index("IDX_admin_export_audits_actor").on(table.actorUserId, table.createdAt),
    check("admin_export_audits_report_check", sql`${table.reportType} in ('members', 'registrations', 'squad_numbers', 'fees', 'kit_orders')`),
    check("admin_export_audits_scope_check", sql`${table.fieldScope} in ('general', 'finance', 'welfare')`),
    check("admin_export_audits_row_count_check", sql`${table.rowCount} >= 0`),
  ],
);

export const clubMessageKindEnum = z.enum([
  "general",
  "urgent",
  "reminder",
  "attendance_request",
  "team_update",
  "match_report",
  "kit_notice",
  "event_notice",
]);
export const POST_LIKE_MESSAGE_KINDS = ["team_update", "match_report", "kit_notice", "event_notice"] as const;
export type ClubMessageKind = z.infer<typeof clubMessageKindEnum>;
export const clubMessageAudienceEnum = z.enum(["club", "teams", "children", "package"]);
export type ClubMessageAudience = z.infer<typeof clubMessageAudienceEnum>;
export const clubMessageStatusEnum = z.enum(["scheduled", "sending", "sent"]);
export type ClubMessageStatus = z.infer<typeof clubMessageStatusEnum>;
export const clubMessageInboxStatusEnum = z.enum(["unread", "read"]);
export type ClubMessageInboxStatus = z.infer<typeof clubMessageInboxStatusEnum>;
export const clubMessageChannelEnum = z.enum(["inbox", "email", "push"]);
export type ClubMessageChannel = z.infer<typeof clubMessageChannelEnum>;
export const clubMessageDeliveryStatusEnum = z.enum(["queued", "sent", "failed", "read"]);
export type ClubMessageDeliveryStatus = z.infer<typeof clubMessageDeliveryStatusEnum>;

export const sendClubMessageSchema = z.object({
  clubId: z.string().min(1).optional(),
  kind: clubMessageKindEnum,
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(8000),
  audienceType: clubMessageAudienceEnum,
  teamIds: z.array(z.string().min(1)).max(50).optional(),
  playerIds: z.array(z.string().min(1)).max(200).optional(),
  packageId: z.string().min(1).optional().nullable(),
  policyId: z.string().min(1).optional().nullable(),
  linkUrl: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
  linkLabel: z.string().trim().max(80).optional().nullable(),
  eventId: z.string().min(1).optional().nullable(),
  scheduledAt: z.coerce.date().optional().nullable(),
  sendEmail: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if (value.audienceType === "teams" && (!value.teamIds || value.teamIds.length === 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Select at least one team", path: ["teamIds"] });
  }
  if (value.audienceType === "children" && (!value.playerIds || value.playerIds.length === 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Select at least one child", path: ["playerIds"] });
  }
  if (value.audienceType === "package" && !value.packageId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Select a membership package", path: ["packageId"] });
  }
  if (value.kind === "reminder" && !value.scheduledAt) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Reminders need a scheduled send time", path: ["scheduledAt"] });
  }
  if (value.kind === "attendance_request" && !value.eventId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Attendance requests must be linked to an event", path: ["eventId"] });
  }
  if (value.linkUrl && value.linkUrl !== "" && !/^https?:\/\//i.test(value.linkUrl)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Links must start with http:// or https://", path: ["linkUrl"] });
  }
});
export type SendClubMessage = z.infer<typeof sendClubMessageSchema>;

export const clubMessages = pgTable(
  "club_messages",
  {
    id: varchar("id").primaryKey(),
    clubId: varchar("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
    senderUserId: varchar("sender_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    senderRole: varchar("sender_role").notNull(),
    kind: varchar("kind").$type<ClubMessageKind>().notNull(),
    title: varchar("title").notNull(),
    body: text("body").notNull(),
    audienceType: varchar("audience_type").$type<ClubMessageAudience>().notNull(),
    audienceTeamIds: jsonb("audience_team_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    audiencePlayerIds: jsonb("audience_player_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    audiencePackageId: varchar("audience_package_id"),
    policyId: varchar("policy_id").references(() => clubPolicies.id, { onDelete: "set null" }),
    linkUrl: varchar("link_url"),
    linkLabel: varchar("link_label"),
    eventId: varchar("event_id").references(() => events.id, { onDelete: "set null" }),
    scheduledAt: timestamp("scheduled_at"),
    status: varchar("status").$type<ClubMessageStatus>().notNull().default("sending"),
    sentAt: timestamp("sent_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    sendEmail: boolean("send_email").notNull().default(true),
    legacyPostId: varchar("legacy_post_id"),
  },
  (table) => [
    index("IDX_club_messages_club").on(table.clubId, table.createdAt),
    index("IDX_club_messages_sender").on(table.senderUserId, table.createdAt),
    index("IDX_club_messages_scheduled").on(table.status, table.scheduledAt),
    uniqueIndex("IDX_club_messages_legacy_post").on(table.legacyPostId),
    check("club_messages_kind_check", sql`${table.kind} in ('general', 'urgent', 'reminder', 'attendance_request', 'team_update', 'match_report', 'kit_notice', 'event_notice')`),
    check("club_messages_audience_check", sql`${table.audienceType} in ('club', 'teams', 'children', 'package')`),
    check("club_messages_status_check", sql`${table.status} in ('scheduled', 'sending', 'sent')`),
  ],
);

export const clubMessageRecipients = pgTable(
  "club_message_recipients",
  {
    id: varchar("id").primaryKey(),
    messageId: varchar("message_id").notNull().references(() => clubMessages.id, { onDelete: "cascade" }),
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    playerIds: jsonb("player_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    inboxStatus: varchar("inbox_status").$type<ClubMessageInboxStatus>().notNull().default("unread"),
    readAt: timestamp("read_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_club_message_recipients_message_user").on(table.messageId, table.userId),
    index("IDX_club_message_recipients_user").on(table.userId, table.inboxStatus),
    check("club_message_recipients_inbox_check", sql`${table.inboxStatus} in ('unread', 'read')`),
  ],
);

export const clubMessageDeliveries = pgTable(
  "club_message_deliveries",
  {
    id: varchar("id").primaryKey(),
    messageId: varchar("message_id").notNull().references(() => clubMessages.id, { onDelete: "cascade" }),
    recipientUserId: varchar("recipient_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    channel: varchar("channel").$type<ClubMessageChannel>().notNull(),
    status: varchar("status").$type<ClubMessageDeliveryStatus>().notNull().default("queued"),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastError: varchar("last_error"),
    providerMessageId: varchar("provider_message_id"),
    queuedAt: timestamp("queued_at").notNull().defaultNow(),
    sentAt: timestamp("sent_at"),
    readAt: timestamp("read_at"),
  },
  (table) => [
    uniqueIndex("IDX_club_message_deliveries_unique").on(table.messageId, table.recipientUserId, table.channel),
    index("IDX_club_message_deliveries_status").on(table.status, table.channel),
    check("club_message_deliveries_channel_check", sql`${table.channel} in ('inbox', 'email', 'push')`),
    check("club_message_deliveries_status_check", sql`${table.status} in ('queued', 'sent', 'failed', 'read')`),
    check("club_message_deliveries_attempt_check", sql`${table.attemptCount} >= 0`),
  ],
);

export const clubMessageAudits = pgTable(
  "club_message_audits",
  {
    id: varchar("id").primaryKey(),
    messageId: varchar("message_id").notNull().references(() => clubMessages.id, { onDelete: "cascade" }),
    actorUserId: varchar("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    action: varchar("action").notNull(),
    audienceSummary: jsonb("audience_summary").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("IDX_club_message_audits_message").on(table.messageId, table.createdAt),
    index("IDX_club_message_audits_actor").on(table.actorUserId, table.createdAt),
    check("club_message_audits_action_check", sql`${table.action} in ('created', 'scheduled', 'sent')`),
  ],
);

export const devicePushPlatformEnum = z.enum(["ios", "android", "web"]);
export type DevicePushPlatform = z.infer<typeof devicePushPlatformEnum>;

export const registerPushTokenSchema = z.object({
  deviceId: z.string().trim().min(1).max(120),
  expoPushToken: z.string().trim().min(1).max(200),
  platform: devicePushPlatformEnum,
});
export type RegisterPushToken = z.infer<typeof registerPushTokenSchema>;

export const unregisterPushTokenSchema = z.object({
  deviceId: z.string().trim().min(1).max(120),
});
export type UnregisterPushToken = z.infer<typeof unregisterPushTokenSchema>;

export const notificationPreferencesSchema = z.object({
  muteGeneral: z.boolean(),
});
export type NotificationPreferencesInput = z.infer<typeof notificationPreferencesSchema>;

export const eventAvailabilityUpdateSchema = z.object({
  playerId: z.string().min(1),
  availability: z.enum(["available", "unavailable", "pending"]),
});
export type EventAvailabilityUpdate = z.infer<typeof eventAvailabilityUpdateSchema>;

export const eventAttendanceUpdateSchema = z.object({
  playerId: z.string().min(1),
  attendance: z.enum(["attended", "absent"]),
});
export type EventAttendanceUpdate = z.infer<typeof eventAttendanceUpdateSchema>;

export const devicePushTokens = pgTable(
  "device_push_tokens",
  {
    id: varchar("id").primaryKey(),
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    deviceId: varchar("device_id").notNull(),
    expoPushToken: varchar("expo_push_token").notNull(),
    platform: varchar("platform").$type<DevicePushPlatform>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("IDX_device_push_tokens_user_device").on(table.userId, table.deviceId),
    uniqueIndex("IDX_device_push_tokens_token").on(table.expoPushToken),
    index("IDX_device_push_tokens_user").on(table.userId),
    check("device_push_tokens_platform_check", sql`${table.platform} in ('ios', 'android', 'web')`),
  ],
);

export const userNotificationPreferences = pgTable("user_notification_preferences", {
  userId: varchar("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  muteGeneral: boolean("mute_general").notNull().default(false),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const pushTickets = pgTable(
  "push_tickets",
  {
    id: varchar("id").primaryKey(),
    deliveryId: varchar("delivery_id").notNull().references(() => clubMessageDeliveries.id, { onDelete: "cascade" }),
    expoPushToken: varchar("expo_push_token").notNull(),
    ticketId: varchar("ticket_id"),
    status: varchar("status").notNull().default("pending"),
    lastError: varchar("last_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    checkedAt: timestamp("checked_at"),
  },
  (table) => [
    index("IDX_push_tickets_status").on(table.status, table.createdAt),
    index("IDX_push_tickets_delivery").on(table.deliveryId),
    check("push_tickets_status_check", sql`${table.status} in ('pending', 'ok', 'error')`),
  ],
);

// Type exports for Replit Auth
export type User = typeof users.$inferSelect & {
  clubMemberships?: Array<{ clubId: string; clubName: string; roles: ClubRole[] }>;
};
export type UpsertUser = typeof users.$inferInsert;
export type RoleSelection = z.infer<typeof roleSelectionSchema>;
export type Club = z.infer<typeof clubSchema>;
export type ClubAssociation = z.infer<typeof clubAssociationSchema>;
export type Team = z.infer<typeof teamSchema>;
export type CreateTeam = z.infer<typeof createTeamSchema>;
export type TeamAssociation = z.infer<typeof teamAssociationSchema>;
export type Player = typeof players.$inferSelect & { isTrialist?: boolean; membershipStatus?: MembershipStatus };
export type PlayerGuardian = typeof playerGuardians.$inferSelect;
export type TrialistRequest = typeof trialistRequests.$inferSelect;
export type AddPlayer = z.infer<typeof addPlayerSchema>;
export type Event = z.infer<typeof eventSchema>;
export type CreateEvent = z.infer<typeof createEventSchema>;
// Legacy types for backward compatibility
export type Fixture = Event;
export type CreateFixture = CreateEvent;
export type Post = z.infer<typeof postSchema>;
export type CreatePost = z.infer<typeof createPostSchema>;
export type MatchResult = typeof matchResults.$inferSelect;

// Fee types
export type Fee = typeof fees.$inferSelect;
export type CreateFee = z.infer<typeof createFeeSchema>;
export type FeeAssignment = typeof feeAssignments.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type FeeSchedule = typeof feeSchedules.$inferSelect;
export type FeeEnrollment = typeof feeEnrollments.$inferSelect;
export type ClubMembership = typeof clubMemberships.$inferSelect;
export type ClubManagerApplication = typeof clubManagerApplications.$inferSelect;
export type FeePlan = typeof feePlans.$inferSelect;
export type MemberFeeAssignment = typeof memberFeeAssignments.$inferSelect;
export type MockPaymentMethod = typeof mockPaymentMethods.$inferSelect;
export type RefundRequest = typeof refundRequests.$inferSelect;
export type PlayerRegistration = typeof playerRegistrations.$inferSelect;
export type PaymentWaiver = typeof paymentWaivers.$inferSelect;
export type ClubPolicy = typeof clubPolicies.$inferSelect;
export type ClubPolicyVersion = typeof clubPolicyVersions.$inferSelect;
export type PolicyResponse = typeof policyResponses.$inferSelect;
export type SquadNumberAllocation = typeof squadNumberAllocations.$inferSelect;
export type SquadNumberHistory = typeof squadNumberHistory.$inferSelect;
export type MembershipPackage = typeof membershipPackages.$inferSelect;
export type MembershipPackageVersion = typeof membershipPackageVersions.$inferSelect;
export type MembershipBoltOn = typeof membershipBoltOns.$inferSelect;
export type MembershipBoltOnVersion = typeof membershipBoltOnVersions.$inferSelect;
export type MembershipSubscription = typeof membershipSubscriptions.$inferSelect;
export type MembershipSubscriptionBoltOn = typeof membershipSubscriptionBoltOns.$inferSelect;
export type MembershipPaymentScheduleItem = typeof membershipPaymentScheduleItems.$inferSelect;
export type MembershipPaymentAllocation = typeof membershipPaymentAllocations.$inferSelect;
export type MembershipSavedPaymentMethod = typeof membershipSavedPaymentMethods.$inferSelect;
export type AdminExportAudit = typeof adminExportAudits.$inferSelect;
export type ClubMessage = typeof clubMessages.$inferSelect;
export type ClubMessageRecipient = typeof clubMessageRecipients.$inferSelect;
export type ClubMessageDelivery = typeof clubMessageDeliveries.$inferSelect;
export type ClubMessageAudit = typeof clubMessageAudits.$inferSelect;
export type DevicePushToken = typeof devicePushTokens.$inferSelect;
export type UserNotificationPreference = typeof userNotificationPreferences.$inferSelect;
export type PushTicket = typeof pushTickets.$inferSelect;
export type StaffRoleAudit = typeof staffRoleAudits.$inferSelect;
export type KitCatalogueItem = typeof kitCatalogueItems.$inferSelect;
export type KitCatalogueVariant = typeof kitCatalogueVariants.$inferSelect;
export type KitBasket = typeof kitBaskets.$inferSelect;
export type KitBasketLine = typeof kitBasketLines.$inferSelect;
export type KitOrder = typeof kitOrders.$inferSelect;
export type KitOrderLine = typeof kitOrderLines.$inferSelect;
export type KitOrderStatusHistory = typeof kitOrderStatusHistory.$inferSelect;

// Insert types
export type InsertUser = z.infer<typeof insertUserSchema>;
export type InsertClub = z.infer<typeof insertClubSchema>;
export type InsertTeam = z.infer<typeof insertTeamSchema>;
export type InsertPlayer = z.infer<typeof insertPlayerSchema>;
export type InsertPlayerGuardian = z.infer<typeof insertPlayerGuardianSchema>;
export type InsertEvent = z.infer<typeof insertEventSchema>;
// Legacy type for backward compatibility
export type InsertFixture = InsertEvent;
export type InsertPost = z.infer<typeof insertPostSchema>;
export type InsertMatchResult = z.infer<typeof insertMatchResultSchema>;
export type InsertFee = z.infer<typeof insertFeeSchema>;
export type InsertFeeAssignment = z.infer<typeof insertFeeAssignmentSchema>;
export type InsertPayment = z.infer<typeof insertPaymentSchema>;
export type InsertFeeSchedule = z.infer<typeof insertFeeScheduleSchema>;
export type InsertFeeEnrollment = z.infer<typeof insertFeeEnrollmentSchema>;
export type InsertClubMembership = z.infer<typeof insertClubMembershipSchema>;
export type InsertClubManagerApplication = z.infer<typeof insertClubManagerApplicationSchema>;
export type InsertFeePlan = z.infer<typeof insertFeePlanSchema>;
export type InsertMemberFeeAssignment = z.infer<typeof insertMemberFeeAssignmentSchema>;
export type InsertMockPaymentMethod = z.infer<typeof insertMockPaymentMethodSchema>;
export type InsertRefundRequest = z.infer<typeof insertRefundRequestSchema>;
export type CreateFeePlan = z.infer<typeof createFeePlanSchema>;
