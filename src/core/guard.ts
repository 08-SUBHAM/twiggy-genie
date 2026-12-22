import {
  CoreError,
  type DietType,
  type DishRecord,
  type EffectiveConstraints,
} from "./types";

export const DIET_STRICTNESS: Record<DietType, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  tree_nut: ["tree_nut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  treenut: ["tree_nut"],
  treenuts: ["tree_nut"],
  almond: ["tree_nut"],
  almonds: ["tree_nut"],
  cashew: ["tree_nut"],
  cashews: ["tree_nut"],
  walnut: ["tree_nut"],
  walnuts: ["tree_nut"],
  pistachio: ["tree_nut"],
  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  cheese: ["dairy"],
  butter: ["dairy"],
  paneer: ["dairy"],
  gluten: ["gluten"],
  wheat: ["gluten"],
  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  egg: ["egg"],
  eggs: ["egg"],
  shellfish: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
  fish: ["fish"],
  seafood: ["shellfish", "fish"],
};

export function expandAllergen(raw: string): string[] {
  const clean = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!clean) return [];
  const mapped = ALLERGEN_SYNONYMS[clean];
  if (mapped) return mapped;
  return [clean.replace(/\s+/g, "_")];
}

export function normalizeAllergenList(list: string[]): string[] {
  const out = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string") continue;
    for (const expanded of expandAllergen(item)) {
      out.add(expanded);
    }
  }
  return Array.from(out).sort();
}

/**
 * Tightens a base diet with a requested diet. Throws if the requested diet is looser.
 */
export function tightenDiet(
  baseDiet: DietType,
  extraDiet?: DietType | null
): DietType {
  if (!extraDiet) return baseDiet;
  if (DIET_STRICTNESS[extraDiet] < DIET_STRICTNESS[baseDiet]) {
    throw new CoreError(
      "CONSTRAINT_LOOSENING",
      `Cannot loosen dietary restriction from "${baseDiet}" to "${extraDiet}".`,
      400,
      { baseDiet, extraDiet }
    );
  }
  return extraDiet;
}

export function computeEffectiveConstraints(
  profile: { diet: DietType; allergens: string[] },
  extra?: { diet?: DietType | null; allergens?: string[] }
): EffectiveConstraints {
  const diet = tightenDiet(profile.diet, extra?.diet);
  const allergens = normalizeAllergenList([
    ...(profile.allergens ?? []),
    ...(extra?.allergens ?? []),
  ]);
  return { diet, allergens };
}

export interface DishCheckResult {
  allowed: boolean;
  reasons: string[];
}

/**
 * Single source of truth for dish safety across search, menu, cart, preview, and order placement.
 * Fails closed on missing, null, or malformed allergen data.
 */
export function checkDish(
  dish: Pick<DishRecord, "name" | "vegType" | "jainFriendly" | "allergens">,
  constraints: EffectiveConstraints
): DishCheckResult {
  const reasons: string[] = [];

  // Fail closed if allergen metadata is missing or malformed
  if (!Array.isArray(dish.allergens)) {
    return {
      allowed: false,
      reasons: ["Missing or invalid allergen data (fail-closed)."],
    };
  }

  for (const entry of dish.allergens) {
    if (typeof entry !== "string" || entry.trim().length === 0) {
      return {
        allowed: false,
        reasons: ["Malformed allergen entry in dish metadata (fail-closed)."],
      };
    }
  }

  const dishAllergens = new Set(normalizeAllergenList(dish.allergens));
  const blockedAllergens = normalizeAllergenList(constraints.allergens ?? []);

  // Diet enforcement
  switch (constraints.diet) {
    case "jain":
      if (dish.vegType !== "veg" || !dish.jainFriendly) {
        reasons.push("Not Jain-friendly.");
      }
      break;
    case "veg":
      if (dish.vegType !== "veg") {
        reasons.push(`Violates vegetarian diet (dish is ${dish.vegType}).`);
      }
      break;
    case "eggetarian":
      if (dish.vegType !== "veg" && dish.vegType !== "egg") {
        reasons.push(`Violates eggetarian diet (dish is ${dish.vegType}).`);
      }
      break;
    case "nonveg":
      break;
  }

  // Allergen enforcement
  for (const allergen of blockedAllergens) {
    if (dishAllergens.has(allergen)) {
      reasons.push(`Contains restricted allergen: ${allergen}.`);
      continue;
    }

    // Egg allergy must also reject veg_type='egg' even if allergen tag were missing
    if (allergen === "egg" && dish.vegType === "egg") {
      reasons.push("Contains egg (veg_type is egg).");
      continue;
    }

    // Dataset gap guard: Fish Fry has allergens=[] with no 'fish' tag
    if (allergen === "fish" && /\bfish\b/i.test(dish.name)) {
      reasons.push("Dish name indicates fish (dataset lacks fish allergen tag).");
    }
  }

  return {
    allowed: reasons.length === 0,
    reasons,
  };
}
