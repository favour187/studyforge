/** Shared request validation schemas. */
import { z } from "zod";

export const EXAM_TRACKS = [
  "JAMB",
  "WAEC",
  "NECO",
  "NABTEB",
  "IJMB",
  "JUPEB",
  "POST_UTME",
  "OTHER",
] as const;

/** The one password rule every entry point obeys. */
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password is too long")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

export const registerSchema = z.object({
  email: z
    .string()
    .trim()
    .min(5, "Enter a valid email address")
    .max(254, "Email is too long")
    .email("Enter a valid email address")
    .transform((v) => v.toLowerCase()),
  password: passwordSchema,
  displayName: z
    .string()
    .trim()
    .min(2, "Tell us what to call you")
    .max(60, "Name is too long")
    .transform((v) => v.replace(/\s+/g, " ")),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter your email")
    .transform((v) => v.toLowerCase()),
  password: z.string().min(1, "Enter your password"),
});

export const onboardingSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
  examTrack: z.enum(EXAM_TRACKS),
  /** Examination UUIDs the student is preparing for — one or many. */
  examIds: z.array(z.string().uuid()).min(1).max(8).optional(),
  academicLevel: z.string().trim().max(60).optional().nullable(),
  subjects: z.array(z.string().uuid()).max(12),
  goals: z.array(z.string().trim().min(1).max(160)).max(5).default([]),
  timezone: z.string().trim().max(60).default("Africa/Lagos"),
});

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
  bio: z.string().trim().max(400).optional().nullable(),
  academicLevel: z.string().trim().max(60).nullable().optional(),
  examTrack: z.enum(EXAM_TRACKS).nullable().optional(),
  /** One or many examinations — replaces the single-track-only setting. */
  examIds: z.array(z.string().uuid()).min(1).max(8).optional(),
  goals: z.array(z.string().trim().min(1).max(160)).max(5).optional(),
  timezone: z.string().trim().max(60).optional(),
  /** Daily study digest email (in-app notification always on). */
  emailNotify: z.boolean().optional(),
  avatarUrl: z.string().url().max(500).nullable().optional(),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: passwordSchema,
});

/** AI practice set generation — grounded, rate-limited, labelled AI. */
export const practiceGenerateSchema = z.object({
  examId: z.string().uuid(),
  subjectId: z.string().uuid(),
  /** Optional year to style the questions on (null = most recent). */
  year: z.number().int().min(1988).max(2100).nullable().optional(),
  count: z.number().int().min(3).max(60).default(8),
});

export const practiceAnswerSchema = z.object({
  questionId: z.string().uuid(),
  label: z.string().regex(/^[A-E]$/),
});

/** Step 1 of the reset flow: which account should we mail a link to? */
export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter your email")
    .max(254, "Email is too long")
    .email("Enter a valid email address")
    .transform((v) => v.toLowerCase()),
});

/** Step 2: the emailed token plus the new password. */
export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, "This reset link is not valid").max(200),
  password: passwordSchema,
});

export const roomCreateSchema = z.object({
  name: z.string().trim().min(3, "Room name is too short").max(80),
  description: z.string().trim().max(300).optional(),
  visibility: z.enum(["private", "public"]).default("private"),
  examId: z.string().uuid().optional().nullable(),
  subjectId: z.string().uuid().optional().nullable(),
  maxParticipants: z.number().int().min(2).max(50).default(8),
});

export const roomJoinSchema = z.object({
  code: z.string().trim().min(4).max(12).optional(),
  roomId: z.string().uuid().optional(),
});

export const messageSchema = z.object({
  body: z.string().trim().min(1, "Message cannot be empty").max(2000),
  kind: z.enum(["text", "question_share", "answer"]).default("text"),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export const attemptStartSchema = z.object({
  examId: z.string().uuid(),
  mode: z.enum(["cbt", "practice", "custom", "mock"]).default("cbt"),
  subjectIds: z.array(z.string().uuid()).max(10).default([]),
  questionCount: z.number().int().min(5).max(200).optional(),
  shuffle: z.boolean().default(true),
});

export const attemptAnswerSchema = z.object({
  questionId: z.string().uuid(),
  optionId: z.string().uuid().nullable(),
  timeSpentMs: z.number().int().min(0).max(600_000).default(0),
});

export const planCreateSchema = z.object({
  title: z.string().trim().min(3).max(100),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const taskCreateSchema = z.object({
  planId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(140),
  kind: z.enum(["read", "practice", "revise", "mock"]).default("practice"),
  scheduledFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduledTime: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .nullable()
    .optional(),
  minutes: z.number().int().min(5).max(480).default(30),
  subjectId: z.string().uuid().nullable().optional(),
  topicId: z.string().uuid().nullable().optional(),
  examId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(500).optional(),
});

export const communityCreateSchema = z.object({
  name: z.string().trim().min(3).max(60),
  description: z.string().trim().max(400).optional(),
  kind: z.enum(["general", "exam", "subject"]).default("general"),
  examId: z.string().uuid().nullable().optional(),
  subjectId: z.string().uuid().nullable().optional(),
});

export const postCreateSchema = z.object({
  communityId: z.string().uuid(),
  kind: z.enum(["discussion", "question", "resource"]).default("discussion"),
  title: z.string().trim().min(4).max(160),
  body: z.string().trim().min(4).max(8000),
  resourceUrl: z.string().url().max(500).optional().or(z.literal("")),
});

export const commentCreateSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});

export const reportCreateSchema = z.object({
  targetType: z.enum(["post", "comment", "message", "room", "user"]),
  targetId: z.string().uuid(),
  reason: z.string().trim().min(3).max(400),
  details: z.string().trim().max(1000).optional(),
});

export const tutorMessageSchema = z.object({
  conversationId: z.string().uuid().optional().nullable(),
  message: z.string().trim().min(1).max(4000),
  contextType: z.enum(["tutor", "room", "question", "review"]).default("tutor"),
  contextId: z.string().uuid().optional().nullable(),
  subjectId: z.string().uuid().optional().nullable(),
  /** Optional question the student is asking about (enables step-by-step scaffolding) */
  questionId: z.string().uuid().optional().nullable(),
  level: z.string().trim().max(60).optional().nullable(),
});

export const coachPlanSchema = z.object({
  /** Optional focus the student wants the rebuilt plan to honour. */
  goal: z.string().trim().max(300).optional().nullable(),
});

/** Web-push device registration (values come from the browser's PushSubscription). */
export const pushSubscribeSchema = z.object({
  endpoint: z.string().regex(/^https:\/\//).max(600),
  p256dh: z.string().regex(/^[A-Za-z0-9_-]{43,130}$/),
  auth: z.string().regex(/^[A-Za-z0-9_-]{16,60}$/),
});

export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().regex(/^https:\/\//).max(600),
});

export const notificationReadSchema = z.object({
  ids: z.array(z.string().uuid()).max(100).optional(),
  all: z.boolean().default(false),
});
