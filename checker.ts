import connectToDatabase from "@/lib/mongodb";
import Job, { IJob } from "@/models/Job";
import { LocalDb } from "@/lib/localDb";

// Closed job keywords to check on page text
const CLOSED_KEYWORDS = [
  "job closed",
  "position filled",
  "expired",
  "applications closed",
  "no longer accepting applications",
  "this job is unavailable",
  "role archived",
  "this vacancy is closed",
  "no longer available",
  "job posting has expired",
  "this job has expired",
  "position has been filled",
  "no longer active",
  "applications are now closed"
];

export interface CheckResult {
  jobId: string;
  url: string;
  status: "active" | "closed" | "failed";
  reason?: string;
  statusCode?: number;
  finalUrl?: string;
}

/**
 * Checks a single job URL using native fetch (Fast and Efficient)
 */
export async function checkJobStatus(job: IJob): Promise<CheckResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000); // 15 second timeout

  try {
    console.log(`[CHECKER] Fetching Job: "${job.title}" at ${job.company} (${job.applyUrl})`);
    
    const response = await fetch(job.applyUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        "Connection": "keep-alive",
        "Upgrade-Insecure-Requests": "1"
      },
      redirect: 'follow'
    });

    clearTimeout(timeoutId);

    const statusCode = response.status;
    const finalUrl = response.url;

    // 1. Detect HTTP errors (404, 410, etc.)
    if (statusCode >= 400) {
      if (statusCode === 404 || statusCode === 410) {
        return {
          jobId: job.id,
          url: job.applyUrl,
          status: "closed",
          statusCode,
          reason: `HTTP Error ${statusCode} (Not Found / Gone)`,
          finalUrl
        };
      }
      // If it's 403 Forbidden or 500, we don't assume closed, but failed to check
      return {
        jobId: job.id,
        url: job.applyUrl,
        status: "failed",
        statusCode,
        reason: `HTTP Error ${statusCode}`,
        finalUrl
      };
    }

    // 2. Detect Redirection to generic pages (e.g. redirected to /careers, /jobs, or homepage)
    try {
      const originalUrlObj = new URL(job.applyUrl);
      const finalUrlObj = new URL(finalUrl);

      // If redirected to home page or general listings page
      if (
        originalUrlObj.pathname.length > 5 && // Original URL had a specific path
        (finalUrlObj.pathname === "/" || 
         finalUrlObj.pathname === "/careers" || 
         finalUrlObj.pathname === "/jobs" ||
         finalUrlObj.pathname.endsWith("/expired")) &&
        originalUrlObj.pathname !== finalUrlObj.pathname
      ) {
        return {
          jobId: job.id,
          url: job.applyUrl,
          status: "closed",
          statusCode,
          reason: `Redirected from specific role to generic portal: ${finalUrl}`,
          finalUrl
        };
      }
    } catch (e) {
      // Ignore URL parsing errors
    }

    // Extract text from HTML
    const html = await response.text();
    // Very basic HTML to text: remove scripts and styles, then strip tags
    const text = html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');

    const normalizedText = text.toLowerCase().replace(/\s+/g, " ");

    // 3. Search text for closed job keywords
    for (const keyword of CLOSED_KEYWORDS) {
      if (normalizedText.includes(keyword)) {
        return {
          jobId: job.id,
          url: job.applyUrl,
          status: "closed",
          statusCode,
          reason: `Closed keyword detected: "${keyword}"`,
          finalUrl
        };
      }
    }

    // If all checks pass, job is active
    return {
      jobId: job.id,
      url: job.applyUrl,
      status: "active",
      statusCode,
      finalUrl
    };

  } catch (error: any) {
    clearTimeout(timeoutId);
    console.error(`[CHECKER] Error checking job ${job.id}:`, error.message);
    
    // If we can't reach the site, return failed (instead of closed) so we don't falsely purge jobs during network outages
    return {
      jobId: job.id,
      url: job.applyUrl,
      status: "failed",
      reason: `Site unreachable or error: ${error.message}`
    };
  }
}

/**
 * Runs a sweep over all active jobs in MongoDB.
 * Checks them in parallel batches using fast native fetch.
 */
export async function runJobCheckerSweep(concurrencyLimit: number = 20, dryRun: boolean = false): Promise<{
  totalChecked: number;
  closedCount: number;
  failedCount: number;
  results: CheckResult[];
}> {
  await connectToDatabase();

  // Fetch only active, verified jobs to check
  const activeJobs = global.useLocalFallback 
    ? await LocalDb.find({ status: "active" })
    : await Job.find({ status: "active" });

  console.log(`[CHECKER] Starting fast sweep of ${activeJobs.length} active jobs... (dryRun=${dryRun}, concurrency=${concurrencyLimit})`);

  if (activeJobs.length === 0) {
    return { totalChecked: 0, closedCount: 0, failedCount: 0, results: [] };
  }

  const results: CheckResult[] = [];
  let closedCount = 0;
  let failedCount = 0;

  // Process jobs in batches for concurrency control
  for (let i = 0; i < activeJobs.length; i += concurrencyLimit) {
    const batch = activeJobs.slice(i, i + concurrencyLimit);
    console.log(`[CHECKER] Processing batch ${Math.floor(i / concurrencyLimit) + 1} of ${Math.ceil(activeJobs.length / concurrencyLimit)}...`);
    
    const batchPromises = batch.map(async (job: any) => {
      // Retry logic: try checking up to 2 times if failure occurs due to timeout or network glitch
      let check = await checkJobStatus(job);
      if (check.status === "failed") {
        console.log(`[CHECKER] Retrying job ${job.id} once due to failed status...`);
        await new Promise((resolve) => setTimeout(resolve, 2000)); // wait 2s before retry
        check = await checkJobStatus(job);
      }
      // Include full job object in the returned result for frontend display
      return { job, check: { ...check, jobTitle: job.title, jobCompany: job.company } };
    });

    const batchResults = await Promise.all(batchPromises);

    // Update database status for each job in the batch
    for (const { job, check } of batchResults) {
      results.push(check);
      
      if (check.status === "closed") {
        closedCount++;
        console.log(`[CHECKER] ❌ Job "${job.title}" at ${job.company} detected as CLOSED. Reason: ${check.reason}`);
        
        if (!dryRun) {
          if (global.useLocalFallback) {
            await LocalDb.updateOne(
              { id: job.id },
              {
                $set: {
                  status: "closed",
                  active: false,
                  lastCheckedAt: new Date(),
                  detectionReason: check.reason
                }
              }
            );
          } else {
            await Job.updateOne(
              { id: job.id },
              {
                $set: {
                  status: "closed",
                  active: false, // hide from default queries
                  lastCheckedAt: new Date(),
                  detectionReason: check.reason
                }
              }
            );
          }
        }
      } else if (check.status === "active") {
        // Update last checked timestamp
        if (!dryRun) {
          if (global.useLocalFallback) {
            await LocalDb.updateOne(
              { id: job.id },
              {
                $set: {
                  lastCheckedAt: new Date(),
                  detectionReason: "Verified active"
                }
              }
            );
          } else {
            await Job.updateOne(
              { id: job.id },
              {
                $set: {
                  lastCheckedAt: new Date(),
                  detectionReason: "Verified active"
                }
              }
            );
          }
        }
      } else {
        failedCount++;
        console.warn(`[CHECKER] ⚠️ Job "${job.title}" check failed. Reason: ${check.reason}`);
      }
    }
  }

  // Automatically purge closed jobs if any were detected in this sweep
  if (closedCount > 0 && !dryRun) {
    console.log(`[CHECKER] Automatically purging ${closedCount} closed jobs from database...`);
    try {
      if (global.useLocalFallback) {
        const allJobs = await LocalDb.find({});
        const activeJobs = allJobs.filter(j => j.status !== "closed" && j.active !== false);
        await LocalDb.insertMany(activeJobs);
        console.log(`[CHECKER] Automatically deleted closed jobs from local database.`);
      } else {
        const result = await Job.deleteMany({ $or: [{ status: "closed" }, { active: false }] });
        console.log(`[CHECKER] Automatically deleted ${result.deletedCount} closed/inactive jobs from MongoDB.`);
      }
    } catch (err: any) {
      console.error("[CHECKER] Automatic purging of closed jobs failed:", err.message);
    }
  }

  console.log(`[CHECKER] Sweep complete. Total checked: ${activeJobs.length}. Closed: ${closedCount}. Failed: ${failedCount}.`);
  return {
    totalChecked: activeJobs.length,
    closedCount,
    failedCount,
    results
  };
}
