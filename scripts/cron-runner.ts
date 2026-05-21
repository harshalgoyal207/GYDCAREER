import dotenv from "dotenv";
import path from "path";
import cron from "node-cron";
import connectToDatabase from "../src/lib/mongodb";
import Job from "../src/models/Job";
import { getInitialJobs } from "../src/lib/seedData";
import { runJobCheckerSweep } from "../src/services/checker";

// Load environment variables from root .env.local
dotenv.config({ path: path.join(__dirname, "../.env.local") });

async function executeSweep() {
  const startTime = new Date();
  console.log(`\n==================================================`);
  console.log(`[STANDALONE CRON] Starting Job Status Check Sweep`);
  console.log(`Started At: ${startTime.toISOString()}`);
  console.log(`==================================================`);

  try {
    // 1. Establish database connection
    await connectToDatabase();

    if (global.useLocalFallback) {
      console.log("[STANDALONE CRON] Running in OFFLINE mode using LocalDb (jobs-db.json) fallback.");
    } else {
      console.log("[STANDALONE CRON] Connected to MongoDB.");

      // Check if database needs seeding
      const count = await Job.countDocuments();
      if (count === 0) {
        console.log("[STANDALONE CRON] Database is empty. Seeding initial jobs from data.jsx...");
        const initialJobs = getInitialJobs();
        if (initialJobs.length > 0) {
          const jobsToInsert = initialJobs.map(job => ({
            ...job,
            status: "active",
            active: true
          }));
          await Job.insertMany(jobsToInsert);
          console.log(`[STANDALONE CRON] Seeded ${initialJobs.length} jobs.`);
        } else {
          console.warn("[STANDALONE CRON] No initial jobs found to seed.");
        }
      }
    }

    // 2. Execute sweep with batching
    const result = await runJobCheckerSweep(3);

    const endTime = new Date();
    const duration = Math.round((endTime.getTime() - startTime.getTime()) / 1000);

    console.log(`==================================================`);
    console.log(`[STANDALONE CRON] Sweep Completed Successfully!`);
    console.log(`Finished At: ${endTime.toISOString()}`);
    console.log(`Duration: ${duration} seconds`);
    console.log(`Jobs Checked: ${result.totalChecked}`);
    console.log(`Closed Jobs Flagged: ${result.closedCount}`);
    console.log(`Failed Checks: ${result.failedCount}`);
    console.log(`==================================================\n`);
  } catch (error: any) {
    console.error(`\n[STANDALONE CRON] ❌ Sweep Failed with Critical Error:`, error.message || error);
    console.log(`==================================================\n`);
  }
}

// Check if run immediately flag is set (e.g. node cron-runner.ts --now)
const runNow = process.argv.includes("--now");

if (runNow) {
  executeSweep();
} else {
  console.log("[STANDALONE CRON] Initialized background schedule: runs every 6 hours (0 */6 * * *).");
  console.log("[STANDALONE CRON] To run the status checker immediately, run with: npx tsx scripts/cron-runner.ts --now");
  
  // Schedule to run every 6 hours: 0 */6 * * *
  cron.schedule("0 */6 * * *", () => {
    executeSweep();
  });
}
