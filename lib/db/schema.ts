import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const teams = pgTable("teams", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  teamId: text("team_id").notNull(),
  role: text("role", { enum: ["manager", "operator"] }).notNull().default("operator"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    teamId: text("team_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mcp_tokens_hash_unique").on(t.tokenHash)],
);

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_session_idx").on(t.sessionId)],
);

export const products = pgTable("products", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull().default(""),
});

export const productOffers = pgTable(
  "product_offers",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull(),
    merchant: text("merchant").notNull(),
    priceMinor: integer("price_minor").notNull(),
    shippingMinor: integer("shipping_minor").notNull().default(0),
    inStock: boolean("in_stock").notNull().default(true),
  },
  (t) => [index("offers_product_idx").on(t.productId)],
);

export const reviews = pgTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull(),
    author: text("author").notNull(),
    rating: integer("rating").notNull(),
    body: text("body").notNull(),
  },
  (t) => [index("reviews_product_idx").on(t.productId)],
);

export const carts = pgTable(
  "carts",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id").notNull(),
    status: text("status", { enum: ["open", "checked_out"] }).notNull().default("open"),
    couponCode: text("coupon_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("carts_team_idx").on(t.teamId),
    uniqueIndex("carts_open_team_unique").on(t.teamId).where(sql`status = 'open'`),
  ],
);

export const cartItems = pgTable("cart_items", {
  id: text("id").primaryKey(),
  cartId: text("cart_id").notNull(),
  offerId: text("offer_id").notNull(),
  qty: integer("qty").notNull(),
  unitPriceMinor: integer("unit_price_minor").notNull(),
});

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id").notNull(),
    userId: text("user_id").notNull(),
    pendingActionId: text("pending_action_id").notNull(),
    status: text("status", { enum: ["paid"] }).notNull().default("paid"),
    subtotalMinor: integer("subtotal_minor").notNull(),
    shippingMinor: integer("shipping_minor").notNull(),
    discountMinor: integer("discount_minor").notNull(),
    totalMinor: integer("total_minor").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("orders_pending_action_unique").on(t.pendingActionId),
    index("orders_team_idx").on(t.teamId),
  ],
);

export const orderItems = pgTable("order_items", {
  id: text("id").primaryKey(),
  orderId: text("order_id").notNull(),
  offerId: text("offer_id").notNull(),
  name: text("name").notNull(),
  merchant: text("merchant").notNull(),
  qty: integer("qty").notNull(),
  unitPriceMinor: integer("unit_price_minor").notNull(),
});

export const pendingActions = pgTable(
  "pending_actions",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id").notNull(),
    userId: text("user_id").notNull(),
    type: text("type", { enum: ["checkout"] }).notNull(),
    payloadJson: jsonb("payload_json").notNull(),
    payloadHash: text("payload_hash").notNull(),
    status: text("status", {
      enum: ["pending", "approved", "rejected", "expired", "executed"],
    })
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("pending_actions_team_idx").on(t.teamId, t.status)],
);

export const policyRules = pgTable(
  "policy_rules",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id").notNull(),
    key: text("key").notNull(),
    valueJson: jsonb("value_json").notNull(),
  },
  (t) => [uniqueIndex("policy_team_key_unique").on(t.teamId, t.key)],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: serial("id").primaryKey(),
    teamId: text("team_id").notNull(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    outcome: text("outcome", { enum: ["allowed", "blocked", "proposed"] }).notNull(),
    reason: text("reason"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_team_idx").on(t.teamId)],
);

export const runs = pgTable("runs", {
  id: text("id").primaryKey(),
  teamId: text("team_id").notNull(),
  goal: text("goal").notNull().default(""),
  status: text("status", { enum: ["running", "done", "cancelled", "error"] })
    .notNull()
    .default("running"),
  // Stream events seen for the run, not model turns.
  turns: integer("turns").notNull().default(0),
  tokensIn: integer("tokens_in").notNull().default(0),
  tokensOut: integer("tokens_out").notNull().default(0),
  latencyMs: integer("latency_ms").notNull().default(0),
  cancelReason: text("cancel_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const traces = pgTable(
  "traces",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id").notNull(),
    parentId: integer("parent_id"),
    type: text("type", {
      enum: ["llm", "tool", "code", "policy", "approval"],
    }).notNull(),
    name: text("name").notNull(),
    inputSummary: text("input_summary"),
    outputSummary: text("output_summary"),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    status: text("status", { enum: ["ok", "error", "blocked"] }).notNull().default("ok"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("traces_run_idx").on(t.runId)],
);
