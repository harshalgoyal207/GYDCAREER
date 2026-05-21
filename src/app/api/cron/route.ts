import { NextRequest, NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import mongoose from "mongoose";
import { runJobCheckerSweep } from "@/services/checker";

// Define a simple Schema for Lock and Runs tracking directly inside route to keep it self-contained
const CheckerLogSchema = new mongoose.Schema({
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date },
  status: { type: String, enum: ["running", "completed", "failed"], default: "running" },
  totalChecked: { type: Number, default: 0 },
  closedCount: { type: Number, default: 0 },
  failedCount: { type: Number, default: 0 },
  error: { type: String }
});

const CheckerLog = mongoose.models.CheckerLog || mongoose.model("CheckerLog", CheckerLogSchema);

export async function GET(req: NextRequest) {
  try {
    await connectToDatabase();

    // 1. Authorization Check (for Vercel Cron or custom triggers)
    const authHeader = req.headers.get("authorization");
    const { searchParams } = new URL(req.url);
    const secretParam = searchParams.get("secret");

    const expectedSecret = process.env.CRON_SECRET || "gyd_cron_secure_bypass_key";
    
    // In production, enforce secret validation
    if (process.env.NODE_ENV === "production" && process.env.CRON_SECRET) {
      const isAuthorized = 
        authHeader === `Bearer ${expectedSecret}` || 
        secretParam === expectedSecret;

      if (!isAuthorized) {
        return NextResponse.json(
          { success: false, error: "Unauthorized cron trigger request" },
          { status: 401 }
        );
      }
    }

    if (global.useLocalFallback) {
      console.log("[CRON] MongoDB is offline. Executing job checker sweep on local JSON database...");
      const sweepResult = await runJobCheckerSweep(3);
      return NextResponse.json({
        success: true,
        message: "Job checking sweep completed successfully (using local JSON database).",
        stats: {
          totalChecked: sweepResult.totalChecked,
          closedJobsDetected: sweepResult.closedCount,
          failedChecks: sweepResult.failedCount
        }
      });
    }

    // 2. Lock & Concurrency check: Prevent duplicate checks
    // Find if there is an active sweep running in the last 30 minutes
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
    const activeLock = await CheckerLog.findOne({
      status: "running",
      startedAt: { $gte: thirtyMinutesAgo }
    });

    if (activeLock) {
      console.warn("[CRON] A job checking sweep is already running. Aborting duplicate request.");
      return NextResponse.json({
        success: false,
        message: "Another sweep is currently running. Please wait until it completes.",
        startedAt: activeLock.startedAt
      }, { status: 409 });
    }

    // Create a new running log entry as a lock
    const currentRun = new CheckerLog({
      startedAt: new Date(),
      status: "running"
    });
    await currentRun.save();

    console.log(`[CRON] Lock acquired. Starting sweep at: ${currentRun.startedAt}`);

    // 3. Execute the Puppeteer Sweep in the background
    // We wrap it to make sure we always update the lock status even on unexpected errors
    let sweepResult;
    try {
      // Run with standard concurrency limit of 3 for smooth CPU usage
      sweepResult = await runJobCheckerSweep(3);
      
      // Update lock to completed
      currentRun.status = "completed";
      currentRun.completedAt = new Date();
      currentRun.totalChecked = sweepResult.totalChecked;
      currentRun.closedCount = sweepResult.closedCount;
      currentRun.failedCount = sweepResult.failedCount;
      await currentRun.save();

      console.log(`[CRON] Lock released successfully. Sweep completed.`);
    } catch (sweepError: any) {
      console.error("[CRON] Fatal error during sweep execution:", sweepError);
      
      currentRun.status = "failed";
      currentRun.completedAt = new Date();
      currentRun.error = sweepError.message || "Unknown sweep error";
      await currentRun.save();
      
      throw sweepError;
    }

    return NextResponse.json({
      success: true,
      message: "Job checking sweep completed successfully.",
      stats: {
        totalChecked: sweepResult.totalChecked,
        closedJobsDetected: sweepResult.closedCount,
        failedChecks: sweepResult.failedCount
      },
      durationSeconds: Math.round((Date.now() - currentRun.startedAt.getTime()) / 1000)
    });

  } catch (error: any) {
    console.error("API GET Cron Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
