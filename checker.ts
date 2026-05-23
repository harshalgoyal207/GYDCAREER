import puppeteer from "puppeteer-core";
import chromium from "@sparticuz/chromium";
import fs from "fs";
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

// Helper to determine the best local Chrome/Edge path on Windows, or use Sparticuz Chromium in cloud
async function getExecutablePath(): Promise<string> {
  if (process.platform === "win32") {
    const paths = [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
    ];
    for (const p of paths) {
      if (fs.existsSync(p)) {
        return p;
      }
    }
  }
  // Fallback / Production Cloud environment
  return await chromium.executablePath();
}

export interface CheckResult {
  jobId: string;
  url: string;
  status: "active" | "closed" | "failed";
  reason?: string;
  statusCode?: number;
  finalUrl?: string;
}

/**
 * Checks a single job URL using Puppeteer.
 */
export async function checkJobStatus(job: IJob, browser: any): Promise<CheckResult> {
  const page = await browser.newPage();
  
  // Set custom user agent to prevent bot blocking
  await page.setUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
  );
  
  // Set a standard viewport
  await page.setViewport({ width: 1280, height: 800 });

  try {
    console.log(`[CHECKER] Visiting Job: "${job.title}" at ${job.company} (${job.applyUrl})`);
    
    // Navigate with a generous timeout
    const response = await page.goto(job.applyUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000 // 30 second timeout
    });

    if (!response) {
      return {
        jobId: job.id,
        url: job.applyUrl,
        status: "closed",
        reason: "No response received (network or DNS error)"
      };
    }

    const statusCode = response.status();
    const finalUrl = page.url();

    // 1. Detect HTTP errors (404, 410, etc.)
    if (statusCode >= 400) {
      return {
        jobId: job.id,
        url: job.applyUrl,
        status: "closed",
        statusCode,
        reason: `HTTP Error ${statusCode}`,
        finalUrl
      };
    }

    // 2. Detect Redirection to generic pages (e.g. redirected to /careers, /jobs, or homepage)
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

    // Wait 1.5 seconds for any final dynamic rendering (AJAX loads, etc.)
    await new Promise((resolve) => setTimeout(resolve, 1500));

    // Extract visible page text
    const pageText: string = await page.evaluate(() => {
      // Get visible text content from body, stripping script/style tags
      const body = document.body;
      if (!body) return "";
      
      const clone = body.cloneNode(true) as HTMLElement;
      const scripts = clone.querySelectorAll("script, style, iframe, noscript, nav, footer");
      scripts.forEach(s => s.remove());
      
      return clone.innerText || clone.textContent || "";
    });

    const normalizedText = pageText.toLowerCase().replace(/\s+/g, " ");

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
    console.error(`[CHECKER] Error checking job ${job.id}:`, error.message);
    
    const errMsg = (error.message || "").toLowerCase();
    
    // If it's a domain/network error, treat the site as dead and the job as closed
    if (errMsg.includes('net::err_name_not_resolved') || 
        errMsg.includes('net::err_connection_refused') || 
        errMsg.includes('net::err_connection_timed_out') || 
        errMsg.includes('net::err_aborted') ||
        errMsg.includes('dns_probe_finished_nxdomain') ||
        errMsg.includes('timeout')) {
      return {
        jobId: job.id,
        url: job.applyUrl,
        status: "closed",
        reason: `Site unreachable or timeout: ${error.message}`
      };
    }

    return {
      jobId: job.id,
      url: job.applyUrl,
      status: "failed",
      reason: error.message || "Unknown error during Puppeteer sweep"
    };
  } finally {
    // Make sure we close the page to free up resources
    await page.close().catch(() => {});
  }
}

/**
 * Runs a sweep over all active jobs in MongoDB.
 * Checks them in parallel batches for memory optimization.
 */
export async function runJobCheckerSweep(concurrencyLimit: number = 3): Promise<{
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

  console.log(`[CHECKER] Starting sweep of ${activeJobs.length} active jobs...`);

  if (activeJobs.length === 0) {
    return { totalChecked: 0, closedCount: 0, failedCount: 0, results: [] };
  }

  const executablePath = await getExecutablePath();
  const launchArgs = process.platform === "win32" 
    ? [] 
    : chromium.args;

  const browser = await puppeteer.launch({
    args: [...launchArgs, "--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    executablePath,
    headless: true
  });

  const results: CheckResult[] = [];
  let closedCount = 0;
  let failedCount = 0;

  try {
    // Process jobs in batches for concurrency control and memory protection
    for (let i = 0; i < activeJobs.length; i += concurrencyLimit) {
      const batch = activeJobs.slice(i, i + concurrencyLimit);
      console.log(`[CHECKER] Processing batch ${Math.floor(i / concurrencyLimit) + 1} of ${Math.ceil(activeJobs.length / concurrencyLimit)}...`);
      
      const batchPromises = batch.map(async (job: any) => {
        // Retry logic: try checking up to 2 times if failure occurs due to timeout or network glitch
        let check = await checkJobStatus(job, browser);
        if (check.status === "failed") {
          console.log(`[CHECKER] Retrying job ${job.id} once due to failed status...`);
          await new Promise((resolve) => setTimeout(resolve, 3000)); // wait 3s before retry
          check = await checkJobStatus(job, browser);
        }
        return { job, check };
      });

      const batchResults = await Promise.all(batchPromises);

      // Update database status for each job in the batch
      for (const { job, check } of batchResults) {
        results.push(check);
        
        if (check.status === "closed") {
          closedCount++;
          console.log(`[CHECKER] ❌ Job "${job.title}" at ${job.company} detected as CLOSED. Reason: ${check.reason}`);
          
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
        } else if (check.status === "active") {
          // Update last checked timestamp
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
        } else {
          failedCount++;
          console.warn(`[CHECKER] ⚠️ Job "${job.title}" check failed. Reason: ${check.reason}`);
        }
      }
    }
  } finally {
    // Always clean up browser to prevent headless chrome process leaks!
    await browser.close().catch(() => {});
    console.log("[CHECKER] Browser instance closed safely.");
  }

  // Automatically purge closed jobs if any were detected in this sweep
  if (closedCount > 0) {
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
