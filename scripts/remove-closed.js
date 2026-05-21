const fs = require("fs");
const path = require("path");

async function removeClosedJobs() {
  console.log("🧹 Starting Closed Jobs Cleanup Utility...\n");

  const dbPath = path.join(__dirname, "..", "jobs-db.json");
  const publicDbPath = path.join(__dirname, "..", "public", "jobs-db.json");

  // 1. Process Local Fallback Database
  if (fs.existsSync(dbPath)) {
    try {
      console.log(`[LocalDB] Reading local database: ${dbPath}`);
      const rawData = fs.readFileSync(dbPath, "utf-8");
      const jobs = JSON.parse(rawData);
      const initialCount = jobs.length;
      
      const filteredJobs = jobs.filter(j => j.status !== "closed" && j.active !== false);
      const removedCount = initialCount - filteredJobs.length;
      
      if (removedCount > 0) {
        fs.writeFileSync(dbPath, JSON.stringify(filteredJobs, null, 2));
        console.log(`[LocalDB] ✅ Successfully removed ${removedCount} closed/inactive jobs from jobs-db.json!`);
        
        // Also sync to public folder
        try {
          fs.writeFileSync(publicDbPath, JSON.stringify(filteredJobs, null, 2));
          console.log(`[LocalDB] ✅ Synced updated database to public/jobs-db.json.`);
        } catch (e) {
          console.warn("[LocalDB] Could not sync to public directory (skipped).");
        }
      } else {
        console.log("[LocalDB] ✨ No closed/inactive jobs detected in local JSON database.");
      }
    } catch (err) {
      console.error("[LocalDB] Error processing local JSON file:", err.message);
    }
  } else {
    console.log("[LocalDB] Local database file (jobs-db.json) not found.");
  }

  // 2. Process MongoDB if configured
  const mongoUri = process.env.MONGODB_URI;
  if (mongoUri) {
    try {
      console.log("\n[MongoDB] MONGODB_URI detected. Connecting to database...");
      const mongoose = require("mongoose");
      await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
      console.log("[MongoDB] Connected successfully.");

      // Since the model is named "Job", let's define or access it
      const jobSchema = new mongoose.Schema({}, { strict: false });
      const Job = mongoose.models.Job || mongoose.model("Job", jobSchema, "jobs");

      const result = await Job.deleteMany({ $or: [{ status: "closed" }, { active: false }] });
      console.log(`[MongoDB] ✅ Successfully deleted ${result.deletedCount} closed/inactive jobs from MongoDB collection!`);
      
      await mongoose.disconnect();
    } catch (err) {
      console.log(`[MongoDB] Could not complete MongoDB cleanup: ${err.message}`);
    }
  } else {
    console.log("\n[MongoDB] MONGODB_URI environment variable not configured. Skipping MongoDB check.");
  }

  console.log("\n✨ Cleanup finished successfully!");
}

removeClosedJobs().catch(err => {
  console.error("Fatal cleanup error:", err);
});
