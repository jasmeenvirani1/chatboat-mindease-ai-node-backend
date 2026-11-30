const SubscriptionPlans = require("../models/SubscriptionPlansModel");
const logger = require("../helper/logger");
const { parsePlanPrice, resolveDuration } = require("../helper/planPricing");
const { isManagedPlan, regionIsManaged } = require("./regionPricingController");

const MANAGED_MESSAGE = "This plan is generated from Region pricing. Edit it there.";

const TIERS = ["pro", "global", ""];
// "pro_plus" exists on older China plans; it may stay but cannot be newly chosen.

/**
 * Checks the fields that drive money movement before they are saved, so a bad
 * admin entry ("$19", an unreadable cadence, a made-up currency) is refused
 * here instead of failing at a customer's checkout. Returns an error message,
 * or null when the plan is sound.
 */
function validatePlanFields(plan) {
  if (plan.price !== undefined && parsePlanPrice(plan.price) === null) {
    return 'Price must be a plain number, for example "7.99" (no currency symbol).';
  }
  if (plan.billingCadence !== undefined && !resolveDuration(plan.billingCadence)) {
    return 'Billing cadence must read like "per month" or "per year".';
  }
  if (plan.tier !== undefined && !TIERS.includes(plan.tier)) {
    return 'Tier must be "pro", "global" or empty.';
  }
  if (plan.currency !== undefined && !/^[a-z]{3}$/.test(plan.currency)) {
    return "Currency must be a 3-letter ISO code, for example USD or INR.";
  }
  return null;
}

/** Trim and lowercase the identifying fields so "India " and "india" are one region. */
function normalizeKeyFields(fields) {
  const out = { ...fields };
  if (out.region !== undefined) out.region = String(out.region).trim().toLowerCase();
  if (out.tier !== undefined) out.tier = String(out.tier).trim().toLowerCase();
  if (out.currency !== undefined) out.currency = String(out.currency).trim().toLowerCase();
  if (out.billingCadence !== undefined) out.billingCadence = String(out.billingCadence).trim();
  return out;
}

/** True when another plan already sells this tier in this region, currency and cadence. */
async function isDuplicateTierPlan(plan, excludeId) {
  if (!plan.tier) return false;
  const found = await SubscriptionPlans.findOne({
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    tier: plan.tier,
    region: plan.region || "",
    currency: plan.currency || "usd",
    billingCadence: new RegExp(`^${String(plan.billingCadence || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
  }).lean();
  return !!found;
}

const SubscriptionPlansController = {
  // 1) CREATE
  createPlan: async (req, res) => {
    try {
      const {
        planName,
        name,
        price,
        billingCadence,
        cadence,
        tier,
        currency,
        region,
        highlight,
        features,
        isPopular,
        popular,
        isActive,
        active,
      } = req.body;

      const normalizedPlanName = planName ?? name;
      const normalizedCadence = billingCadence ?? cadence;
      const normalizedIsPopular = isPopular ?? popular;
      const normalizedIsActive = isActive ?? active;

      const hasAnyField =
        normalizedPlanName !== undefined ||
        price !== undefined ||
        normalizedCadence !== undefined ||
        tier !== undefined ||
        highlight !== undefined ||
        features !== undefined ||
        normalizedIsPopular !== undefined ||
        normalizedIsActive !== undefined;

      if (!hasAnyField) {
        return res.status(400).json({
          success: false,
          message: "No plan data provided",
        });
      }

      const fields = normalizeKeyFields({
        price,
        billingCadence: normalizedCadence,
        tier,
        currency,
        region,
      });
      const invalid = validatePlanFields(fields);
      if (invalid) {
        return res.status(400).json({ success: false, message: invalid });
      }
      if ((fields.tier === "pro" || fields.tier === "global" || fields.tier === "") && fields.region !== undefined && fields.tier !== undefined && (await regionIsManaged(fields.region))) {
        return res.status(409).json({ success: false, message: "This region is priced in Region pricing. Add or edit its plans there." });
      }
      if (await isDuplicateTierPlan(fields)) {
        return res.status(409).json({
          success: false,
          message: "A plan for this tier, region, currency and cadence already exists. Edit it instead.",
        });
      }

      const plan = await SubscriptionPlans.create({
        planName: normalizedPlanName,
        price,
        billingCadence: fields.billingCadence,
        ...(fields.tier !== undefined && { tier: fields.tier }),
        ...(fields.currency !== undefined && { currency: fields.currency }),
        ...(fields.region !== undefined && { region: fields.region }),
        highlight,
        features: Array.isArray(features) ? features : features ? [features] : [],
        isPopular: normalizedIsPopular,
        isActive: normalizedIsActive,
      });

      logger.log(`✅ Subscription plan created: ${plan._id}`);
      return res.status(201).json({
        success: true,
        message: "Subscription plan created successfully",
        data: plan,
      });
    } catch (error) {
      logger.error("❌ Create subscription plan error", error);
      return res.status(500).json({
        success: false,
        message: "Failed to create subscription plan",
      });
    }
  },

  // 2) LIST
  getAllPlans: async (req, res) => {
    try {
      const plans = await SubscriptionPlans.find().sort({ createdAt: -1 });

      return res.status(200).json({
        success: true,
        total: plans.length,
        data: plans,
      });
    } catch (error) {
      logger.error("❌ Get subscription plans error", error);
      return res.status(500).json({
        success: false,
        message: "Failed to fetch subscription plans",
      });
    }
  },

  // 3) GET BY ID (Edit)
  getPlanById: async (req, res) => {
    try {
      const plan = await SubscriptionPlans.findById(req.params.id);

      if (!plan) {
        return res.status(404).json({
          success: false,
          message: "Subscription plan not found",
        });
      }

      return res.status(200).json({
        success: true,
        data: plan,
      });
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "Invalid subscription plan id",
      });
    }
  },

  // 4) UPDATE BY ID
  updatePlanById: async (req, res) => {
    try {
      const allowed = [
        "planName",
        "name",
        "price",
        "billingCadence",
        "cadence",
        "highlight",
        "features",
        "isPopular",
        "popular",
        "isActive",
        "active",
        "region",
        "tier",
        "currency",
      ];
      const updates = {};

      for (const key of allowed) {
        if (req.body[key] !== undefined) updates[key] = req.body[key];
      }

      if (updates.name !== undefined) {
        updates.planName = updates.name;
        delete updates.name;
      }
      if (updates.cadence !== undefined) {
        updates.billingCadence = updates.cadence;
        delete updates.cadence;
      }
      if (updates.popular !== undefined) {
        updates.isPopular = updates.popular;
        delete updates.popular;
      }
      if (updates.active !== undefined) {
        updates.isActive = updates.active;
        delete updates.active;
      }
      if (updates.features !== undefined) {
        updates.features = Array.isArray(updates.features)
          ? updates.features
          : [updates.features];
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({
          success: false,
          message: "No valid fields to update",
        });
      }

      Object.assign(updates, normalizeKeyFields(updates));

      const existing = await SubscriptionPlans.findById(req.params.id).lean();
      if (existing?.managedBy) {
        return res.status(409).json({ success: false, message: MANAGED_MESSAGE });
      }
      // Saving a plan that already carries an older tier value ("pro_plus")
      // without changing it must not be refused.
      if (existing && updates.tier !== undefined && updates.tier === (existing.tier || "")) {
        delete updates.tier;
      }
      const invalid = validatePlanFields(updates);
      if (invalid) {
        return res.status(400).json({ success: false, message: invalid });
      }

      // Check the plan as it will look after the edit, so changing only the
      // region cannot collide with a plan that already exists there.
      if (existing && (await isDuplicateTierPlan({ ...existing, ...updates }, existing._id))) {
        return res.status(409).json({
          success: false,
          message: "Another plan already sells this tier in this region, currency and cadence.",
        });
      }

      const plan = await SubscriptionPlans.findByIdAndUpdate(
        req.params.id,
        { $set: updates },
        { new: true, runValidators: true },
      );

      if (!plan) {
        return res.status(404).json({
          success: false,
          message: "Subscription plan not found",
        });
      }

      logger.log(`✅ Subscription plan updated: ${plan._id}`);
      return res.status(200).json({
        success: true,
        message: "Subscription plan updated successfully",
        data: plan,
      });
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "Failed to update subscription plan",
      });
    }
  },

  // 5) DELETE BY ID
  deletePlanById: async (req, res) => {
    try {
      if (await isManagedPlan(req.params.id)) {
        return res.status(409).json({ success: false, message: MANAGED_MESSAGE });
      }
      const plan = await SubscriptionPlans.findByIdAndDelete(req.params.id);

      if (!plan) {
        return res.status(404).json({
          success: false,
          message: "Subscription plan not found",
        });
      }

      logger.log(`✅ Subscription plan deleted: ${plan._id}`);
      return res.status(200).json({
        success: true,
        message: "Subscription plan deleted successfully",
      });
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "Invalid subscription plan id",
      });
    }
  },
};

module.exports = SubscriptionPlansController;
