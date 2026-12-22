import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as dotenv from "dotenv";
import { sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { dishes, restaurants } from "../src/db/schema";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function resolveDatasetDir(): Promise<string> {
  const configured = process.env.DATASET_DIR
    ? path.resolve(process.cwd(), process.env.DATASET_DIR)
    : path.resolve(process.cwd(), "Dataset/extracted/twiggy_genie_v1");

  if (
    fs.existsSync(path.join(configured, "restaurants.json")) &&
    fs.existsSync(path.join(configured, "dishes.json"))
  ) {
    return configured;
  }

  const datasetUrl =
    process.env.DATASET_URL ||
    "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip";

  const targetParent = path.resolve(process.cwd(), "Dataset/extracted");
  fs.mkdirSync(targetParent, { recursive: true });
  const zipPath = path.resolve(process.cwd(), "Dataset/twiggy_genie_v1.zip");

  if (!fs.existsSync(zipPath)) {
    console.log(`Downloading dataset from ${datasetUrl}...`);
    const res = await fetch(datasetUrl);
    if (!res.ok) {
      throw new Error(`Failed to fetch dataset: ${res.status} ${res.statusText}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(zipPath, buf);
  }

  if (process.platform === "win32") {
    execFileSync("powershell", [
      "-NoProfile",
      "-Command",
      `Expand-Archive -Path '${zipPath}' -DestinationPath '${targetParent}' -Force`,
    ]);
  } else {
    execFileSync("unzip", ["-o", zipPath, "-d", targetParent]);
  }

  const extracted = path.join(targetParent, "twiggy_genie_v1");
  if (!fs.existsSync(path.join(extracted, "restaurants.json"))) {
    throw new Error(`Dataset files not found in ${extracted}`);
  }
  return extracted;
}

async function main() {
  const dataDir = await resolveDatasetDir();
  const rawRestaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")
  );
  const rawDishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")
  );

  const db = getDb();

  console.log(`Seeding ${rawRestaurants.length} restaurants...`);
  await db
    .insert(restaurants)
    .values(
      rawRestaurants.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      }))
    )
    .onConflictDoUpdate({
      target: restaurants.id,
      set: {
        name: sql`excluded.name`,
        city: sql`excluded.city`,
        cuisine: sql`excluded.cuisine`,
        description: sql`excluded.description`,
        lat: sql`excluded.lat`,
        lng: sql`excluded.lng`,
        rating: sql`excluded.rating`,
        openHours: sql`excluded.open_hours`,
        isOpen: sql`excluded.is_open`,
        priceBand: sql`excluded.price_band`,
      },
    });

  console.log(`Seeding ${rawDishes.length} dishes in batches...`);
  const batchSize = 250;
  for (let i = 0; i < rawDishes.length; i += batchSize) {
    const batch = rawDishes.slice(i, i + batchSize);
    await db
      .insert(dishes)
      .values(
        batch.map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        }))
      )
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
  }

  console.log("Seed complete.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
